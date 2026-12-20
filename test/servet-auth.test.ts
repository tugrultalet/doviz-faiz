import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { servetFromEnv, supabaseVerifier, type TokenVerifier } from "../src/servet/auth.js";

const verify: TokenVerifier = async (token) => (token === "good" ? { userId: "u1" } : token === "other" ? { userId: "u2" } : null);
const app = createApp(undefined, { serveFiles: false, servet: { verify, allowedUserId: "u1" } });
const ping = (token?: string) =>
  app.request("/api/servet/ping", { headers: token ? { Authorization: `Bearer ${token}` } : {} });

describe("servet auth middleware", () => {
  it("rejects a request without a token", async () => {
    expect((await ping()).status).toBe(401);
  });
  it("rejects an invalid token", async () => {
    expect((await ping("bad")).status).toBe(401);
  });
  it("rejects a valid token of another user", async () => {
    expect((await ping("other")).status).toBe(403);
  });
  it("lets the allowed user in", async () => {
    const res = await ping("good");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
  it("marks every servet answer private, no-store (200, 401 and 403)", async () => {
    for (const [token, status] of [["good", 200], [undefined, 401], ["other", 403]] as const) {
      const res = await ping(token);
      expect(res.status).toBe(status);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
    }
  });
  it("has no servet routes when not configured", async () => {
    const closed = createApp(undefined, { serveFiles: false });
    expect((await closed.request("/api/servet/ping", { headers: { Authorization: "Bearer good" } })).status).toBe(404);
  });
});

describe("supabaseVerifier", () => {
  const stub = (impl: () => Promise<Response>) => {
    const f = vi.fn(impl);
    vi.stubGlobal("fetch", f);
    return f;
  };
  it("sends both headers and returns the user id on 200", async () => {
    const f = stub(async () => new Response(JSON.stringify({ id: "u1" }), { status: 200 }));
    expect(await supabaseVerifier("https://x.supabase.co", "anon")("tok")).toEqual({ userId: "u1" });
    expect(f.mock.calls[0][0]).toBe("https://x.supabase.co/auth/v1/user");
    expect(f.mock.calls[0][1]).toMatchObject({ headers: { Authorization: "Bearer tok", apikey: "anon" } });
    vi.unstubAllGlobals();
  });
  it("passes an abort signal so a hung Supabase cannot hang requests", async () => {
    const f = stub(async () => new Response("{}", { status: 401 }));
    await supabaseVerifier("https://x.supabase.co", "anon")("tok");
    expect(f.mock.calls[0][1]).toHaveProperty("signal");
    vi.unstubAllGlobals();
  });
  it("returns null on 401", async () => {
    stub(async () => new Response("{}", { status: 401 }));
    expect(await supabaseVerifier("https://x.supabase.co", "anon")("tok")).toBeNull();
    vi.unstubAllGlobals();
  });
  it("returns null when fetch throws", async () => {
    stub(async () => {
      throw new Error("down");
    });
    expect(await supabaseVerifier("https://x.supabase.co", "anon")("tok")).toBeNull();
    vi.unstubAllGlobals();
  });
});

describe("servetFromEnv", () => {
  const all: Record<string, string> = { SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "a", SERVET_USER_ID: "u1" };
  it("is undefined unless all three are set, and names only the missing variables", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const k of Object.keys(all)) {
      err.mockClear();
      const { [k]: _omit, ...rest } = all;
      expect(servetFromEnv((n) => rest[n])).toBeUndefined();
      const line = String(err.mock.calls[0]?.[0]);
      expect(line).toContain(k);
      expect(line).not.toContain("x.supabase.co");
    }
    err.mockClear();
    expect(servetFromEnv(() => undefined)).toBeUndefined();
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
  });
  it("adds store and anthropicKey only when their variables are set; warns with names only", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const bare = servetFromEnv((n) => all[n]);
    expect(bare?.store).toBeUndefined();
    expect(bare?.anthropicKey).toBeUndefined();
    expect(String(err.mock.calls[0]?.[0])).toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(String(err.mock.calls[0]?.[0])).toContain("ANTHROPIC_API_KEY");
    err.mockClear();
    const full = servetFromEnv((n) => ({ ...all, SUPABASE_SERVICE_ROLE_KEY: "svc", ANTHROPIC_API_KEY: "ant" })[n]);
    expect(full?.store).toBeDefined();
    expect(full?.anthropicKey).toBe("ant");
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
  });
  it("returns verifier and user id when set", () => {
    const s = servetFromEnv((n) => all[n]);
    expect(s?.allowedUserId).toBe("u1");
    expect(typeof s?.verify).toBe("function");
  });
});
