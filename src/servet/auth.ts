import type { MiddlewareHandler } from "hono";

export type TokenVerifier = (token: string) => Promise<{ userId: string } | null>;

declare module "hono" {
  interface ContextVariableMap {
    userId: string;
  }
}

/** Single-user guard: 401 without a valid bearer token, 403 for any user other than the allowed one. */
export function requireUser(verify: TokenVerifier, allowedUserId: string): MiddlewareHandler {
  return async (c, next) => {
    const match = /^Bearer (.+)$/i.exec(c.req.header("Authorization") ?? "");
    const user = match ? await verify(match[1]) : null;
    if (!user) return c.json({ error: "Giriş gerekli." }, 401);
    if (user.userId !== allowedUserId) return c.json({ error: "Bu kullanıcıya izin yok." }, 403);
    c.set("userId", user.userId);
    await next();
  };
}

/** Asks Supabase who owns the token; any failure counts as "not logged in". */
export function supabaseVerifier(url: string, anonKey: string): TokenVerifier {
  return async (token) => {
    try {
      const res = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: anonKey } });
      if (res.status !== 200) return null;
      const body = (await res.json()) as { id?: unknown };
      return typeof body.id === "string" && body.id ? { userId: body.id } : null;
    } catch {
      return null;
    }
  };
}

/** Servet routes exist only when all three variables are set. */
export function servetFromEnv(get: (name: string) => string | undefined) {
  const url = get("SUPABASE_URL");
  const anonKey = get("SUPABASE_ANON_KEY");
  const allowedUserId = get("SERVET_USER_ID");
  if (!url || !anonKey || !allowedUserId) return undefined;
  return { verify: supabaseVerifier(url.replace(/\/+$/, ""), anonKey), allowedUserId };
}
