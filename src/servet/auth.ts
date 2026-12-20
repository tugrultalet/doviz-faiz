import type { MiddlewareHandler } from "hono";
import { supabaseStore } from "./store.js";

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
      const res = await fetch(`${url}/auth/v1/user`, {
        headers: { Authorization: `Bearer ${token}`, apikey: anonKey },
        signal: AbortSignal.timeout(5000),
      });
      if (res.status !== 200) return null;
      const body = (await res.json()) as { id?: unknown };
      return typeof body.id === "string" && body.id ? { userId: body.id } : null;
    } catch {
      return null;
    }
  };
}

/** Servet routes exist only when all three base variables are set; data routes also need the service key and Claude key. */
export function servetFromEnv(get: (name: string) => string | undefined) {
  const url = get("SUPABASE_URL");
  const anonKey = get("SUPABASE_ANON_KEY");
  const allowedUserId = get("SERVET_USER_ID");
  if (!url || !anonKey || !allowedUserId) {
    const missing = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SERVET_USER_ID"].filter((n) => !get(n));
    if (missing.length < 3) console.error(`Servet kapalı: eksik ortam değişkenleri: ${missing.join(", ")}`);
    return undefined;
  }
  const base = url.replace(/\/+$/, "");
  const serviceKey = get("SUPABASE_SERVICE_ROLE_KEY");
  const anthropicKey = get("ANTHROPIC_API_KEY");
  const missing = [serviceKey ? "" : "SUPABASE_SERVICE_ROLE_KEY", anthropicKey ? "" : "ANTHROPIC_API_KEY"].filter(Boolean);
  if (missing.length) console.error(`Servet veri uçları kapalı: eksik ortam değişkenleri: ${missing.join(", ")}`);
  return {
    verify: supabaseVerifier(base, anonKey),
    allowedUserId,
    store: serviceKey ? supabaseStore(base, serviceKey) : undefined,
    anthropicKey: anthropicKey || undefined,
  };
}
