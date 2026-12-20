import { afterEach, describe, expect, it, vi } from "vitest";
import { supabaseStore } from "../src/servet/store.js";

const KEY = "service-secret-key";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const store = () => supabaseStore("https://x.supabase.co/", KEY);

function stub(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const f = vi.fn(async (url: string, init: RequestInit = {}) => handler(url, init));
  vi.stubGlobal("fetch", f);
  return f;
}
afterEach(() => vi.unstubAllGlobals());

describe("supabaseStore", () => {
  it("sends the service key and filters every PostgREST read by user_id", async () => {
    const f = stub((url) => json(url.includes("/accounts") ? [{ id: "a1", key: "k1" }] : []));
    await store().listAccounts("u1");
    await store().overview("u1", "2026-03");
    expect(f.mock.calls.length).toBeGreaterThan(2);
    for (const [url, init] of f.mock.calls) {
      expect(url).toContain("https://x.supabase.co/rest/v1/");
      expect(url).toContain("user_id=eq.u1");
      expect(init.headers).toMatchObject({ apikey: KEY, Authorization: `Bearer ${KEY}` });
      expect(init.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it("lastAmount is the amount of the latest snapshot", async () => {
    stub((url) =>
      json(url.includes("/accounts") ? [{ id: "a1", key: "k1" }, { id: "a2", key: "k2" }] : [{ account_id: "a1", amount: "50" }, { account_id: "a1", amount: "10" }]),
    );
    expect(await store().listAccounts("u1")).toEqual([
      { id: "a1", key: "k1", lastAmount: 50 },
      { id: "a2", key: "k2", lastAmount: null },
    ]);
  });

  it("overview converts the month to the first day and uses the latest earlier month as previous", async () => {
    const acc = { bank: "QNB", owner: "personal", kind: "Vadesiz", currency: "TRY" };
    const f = stub((url) => {
      if (url.includes("limit=1")) return json([{ month: "2026-01-01" }]);
      if (url.includes("month=eq.2026-03-01")) return json([{ account_id: "a1", month: "2026-03-01", amount: "-5.5", confidence: "0.9", accounts: acc }]);
      if (url.includes("month=eq.2026-01-01")) return json([{ account_id: "a1", month: "2026-01-01", amount: 7, confidence: 1, accounts: acc }]);
      return json([]);
    });
    const r = await store().overview("u1", "2026-03");
    expect(r.balances).toEqual([{ ...acc, amount: -5.5, accountId: "a1", confidence: 0.9 }]);
    expect(r.previous).toEqual([{ ...acc, amount: 7 }]);
    expect(f.mock.calls.some(([u]) => u.includes("month=lt.2026-03-01"))).toBe(true);
  });

  it("previous is empty when there is no earlier month", async () => {
    stub(() => json([]));
    expect((await store().overview("u1", "2026-03")).previous).toEqual([]);
  });

  it("upsertSnapshots creates accounts then snapshots with the documented URLs and Prefer headers", async () => {
    const f = stub((url) => {
      if (url.includes("on_conflict=user_id,key")) return json([{ id: "new1", key: "qnb|personal|vadesiz|TRY" }]);
      if (url.includes("on_conflict=account_id,month")) return new Response(null, { status: 201 });
      return json([{ id: "old1" }]);
    });
    const row = { bank: "QNB", owner: "personal" as const, kind: "Vadesiz", currency: "TRY" as const, amount: -3, confidence: 0.8 };
    const n = await store().upsertSnapshots("u1", "2026-03", [{ ...row, accountId: null }, { ...row, kind: "Vadeli", accountId: "old1" }]);
    expect(n).toBe(2);
    const acc = f.mock.calls.find(([u]) => u.includes("on_conflict=user_id,key"))!;
    expect(acc[0]).toBe("https://x.supabase.co/rest/v1/accounts?on_conflict=user_id,key");
    expect(acc[1].method).toBe("POST");
    expect(acc[1].headers).toMatchObject({ Prefer: "resolution=merge-duplicates,return=representation" });
    const snap = f.mock.calls.find(([u]) => u.includes("on_conflict=account_id,month"))!;
    expect(snap[0]).toBe("https://x.supabase.co/rest/v1/balance_snapshots?on_conflict=account_id,month");
    expect(snap[1].headers).toMatchObject({ Prefer: "resolution=merge-duplicates,return=minimal" });
    expect(JSON.parse(snap[1].body as string)).toEqual([
      { user_id: "u1", account_id: "new1", month: "2026-03-01", amount: -3, confidence: 0.8 },
      { user_id: "u1", account_id: "old1", month: "2026-03-01", amount: -3, confidence: 0.8 },
    ]);
  });

  it("refuses an account id that is not the user's", async () => {
    stub(() => json([{ id: "mine" }]));
    const row = { bank: "A", owner: "personal" as const, kind: "k", currency: "TRY" as const, amount: 1, confidence: 1 };
    await expect(store().upsertSnapshots("u1", "2026-03", [{ ...row, accountId: "theirs" }])).rejects.toThrow();
  });

  it("reads and deletes storage objects", async () => {
    const f = stub((_u, init) =>
      init.method === "DELETE" ? new Response("{}", { status: 200 }) : new Response(new Uint8Array([1, 2]), { headers: { "content-type": "application/pdf; charset=x" } }),
    );
    const file = await store().readFile("u1/may.pdf");
    expect(file).toEqual({ name: "may.pdf", mime: "application/pdf", data: new Uint8Array([1, 2]) });
    await store().deleteFile("u1/may.pdf");
    expect(f.mock.calls[0][0]).toBe("https://x.supabase.co/storage/v1/object/statements/u1/may.pdf");
    expect(f.mock.calls[1][0]).toBe("https://x.supabase.co/storage/v1/object/statements/u1/may.pdf");
    expect(f.mock.calls[1][1].method).toBe("DELETE");
    expect(f.mock.calls[1][1].headers).toMatchObject({ apikey: KEY, Authorization: `Bearer ${KEY}` });
  });

  it("storage read and delete carry an abort signal", async () => {
    const f = stub(() => new Response(new Uint8Array([1]), { headers: { "content-type": "application/pdf" } }));
    await store().readFile("u1/a.pdf");
    await store().deleteFile("u1/a.pdf");
    for (const [, init] of f.mock.calls) expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("rejects a file over 10 MB by content-length before buffering", async () => {
    const res = new Response("x", { headers: { "content-type": "application/pdf", "content-length": String(10 * 1024 * 1024 + 1) } });
    const buf = vi.spyOn(res, "arrayBuffer");
    stub(() => res);
    await expect(store().readFile("u1/a.pdf")).rejects.toThrow("Dosya çok büyük (en fazla 10 MB).");
    expect(buf).not.toHaveBeenCalled();
  });

  it("rejects a file over 10 MB by actual length", async () => {
    stub(() => new Response(new Uint8Array(10 * 1024 * 1024 + 1), { headers: { "content-type": "application/pdf" } }));
    await expect(store().readFile("u1/a.pdf")).rejects.toThrow("Dosya çok büyük (en fazla 10 MB).");
  });

  it("accepts exactly 10 MB", async () => {
    stub(() => new Response(new Uint8Array(10 * 1024 * 1024), { headers: { "content-type": "application/pdf" } }));
    expect((await store().readFile("u1/a.pdf")).data.byteLength).toBe(10 * 1024 * 1024);
  });

  it("non-2xx throws an Error without the service key", async () => {
    stub(() => json({ message: `bad key ${KEY}` }, 500));
    const s = store();
    for (const p of [s.listAccounts("u1"), s.readFile("u1/a"), s.deleteFile("u1/a"), s.overview("u1", "2026-03")]) {
      const err = await p.then(() => null, (e: Error) => e);
      expect(err).toBeInstanceOf(Error);
      expect(String(err!.message) + String(err!.stack)).not.toContain(KEY);
    }
  });
});
