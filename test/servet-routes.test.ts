import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { accountKey } from "../src/servet/domain.js";
import { UserFacingError, type ServetStore, type SnapshotInput } from "../src/servet/store.js";
import type { TokenVerifier } from "../src/servet/auth.js";

const verify: TokenVerifier = async (t) => (t === "good" ? { userId: "u1" } : t === "other" ? { userId: "u2" } : null);
const auth = { Authorization: "Bearer good", "content-type": "application/json" };

const known = { bank: "QNB", owner: "personal" as const, kind: "Vadesiz", currency: "TRY" as const };

function fakeStore(over: Partial<ServetStore> = {}) {
  const snapshots = new Map<string, number>(); // `${accountId}|${month}` → amount
  const store = {
    listAccounts: vi.fn(async () => [{ id: "a1", key: accountKey(known), lastAmount: 100 }]),
    readFile: vi.fn(async (path: string) => ({ name: path.split("/").pop()!, mime: "application/pdf", data: new Uint8Array([1]) })),
    deleteFile: vi.fn(async () => {}),
    upsertSnapshots: vi.fn(async (_u: string, month: string, rows: SnapshotInput[]) => {
      for (const r of rows) snapshots.set(`${r.accountId ?? accountKey(r)}|${month}`, r.amount);
      return rows.length;
    }),
    overview: vi.fn(async () => ({ balances: [], previous: [] })),
    ...over,
  };
  return { store: store as ServetStore & typeof store, snapshots };
}

const claudeRows = (rows: unknown[]) =>
  vi.fn(async () => new Response(JSON.stringify({ content: [{ type: "tool_use", input: { rows } }] }), { status: 200 }));
const goodRow = { ...known, amount: 150, confidence: 0.95 };

const build = (store: ServetStore) =>
  createApp("", { serveFiles: false, servet: { verify, allowedUserId: "u1", store, anthropicKey: "k" } });
const post = (app: ReturnType<typeof build>, url: string, body: unknown, headers = auth) =>
  app.request(url, { method: "POST", headers, body: JSON.stringify(body) });

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/servet/parse", () => {
  it("returns matched rows for a known account and deletes the file", async () => {
    vi.stubGlobal("fetch", claudeRows([goodRow]));
    const { store } = fakeStore();
    const res = await post(build(store), "/api/servet/parse", { path: "u1/may.pdf" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.file).toBe("may.pdf");
    expect(body.rows).toHaveLength(1);
    expect(body.rows[0]).toMatchObject({ accountId: "a1", prevAmount: 100, amount: 150 });
    expect(store.listAccounts).toHaveBeenCalledWith("u1");
    expect(store.deleteFile).toHaveBeenCalledWith("u1/may.pdf");
  });

  it("a bad file gives {error} and the file is still deleted", async () => {
    vi.stubGlobal("fetch", claudeRows([]));
    const { store } = fakeStore();
    const res = await post(build(store), "/api/servet/parse", { path: "u1/photo.png" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ file: "photo.png", error: "Bu dosyada banka bakiyesi bulunamadı." });
    expect(store.deleteFile).toHaveBeenCalledWith("u1/photo.png");
  });

  it.each(["../x", "u2/a.pdf", "/u1/a.pdf", "u1//x", "u1/../u2/a.pdf", "u1\\a.pdf", "u1/a\u0000.pdf", "u1/", "u1/a/", "u1/ ", "u1/ /a.pdf", "u1/a/\t/b", `u1/${"a".repeat(300)}`, "u1"])(
    "rejects path %j with 400 and touches nothing",
    async (path) => {
      const { store } = fakeStore();
      const res = await post(build(store), "/api/servet/parse", { path });
      expect(res.status).toBe(400);
      expect(store.readFile).not.toHaveBeenCalled();
      expect(store.deleteFile).not.toHaveBeenCalled();
    },
  );

  it("rejects a non-string path", async () => {
    const { store } = fakeStore();
    expect((await post(build(store), "/api/servet/parse", { path: 5 })).status).toBe(400);
    expect(store.deleteFile).not.toHaveBeenCalled();
  });

  it("readFile throwing gives a generic error, deletes, and does not log the api key", async () => {
    const { store } = fakeStore({ readFile: vi.fn(async () => { throw new Error("storage down"); }) });
    const res = await post(build(store), "/api/servet/parse", { path: "u1/a.pdf" });
    expect(await res.json()).toEqual({ file: "a.pdf", error: "Dosya okunamadı." });
    expect(store.deleteFile).toHaveBeenCalledWith("u1/a.pdf");
    expect(JSON.stringify((console.error as any).mock.calls)).not.toContain('"k"');
  });

  it("a slow Claude call times out into {error} and the file is still deleted", async () => {
    vi.stubGlobal("fetch", vi.fn((_u: string, init: RequestInit) =>
      new Promise((_res, rej) => init.signal!.addEventListener("abort", () => rej(init.signal!.reason))),
    ));
    vi.stubEnv("SERVET_PARSE_TIMEOUT_MS", "20");
    const { store } = fakeStore();
    const res = await post(build(store), "/api/servet/parse", { path: "u1/slow.pdf" });
    expect(await res.json()).toEqual({ file: "slow.pdf", error: "Dosya okunamadı." });
    expect(store.deleteFile).toHaveBeenCalledWith("u1/slow.pdf");
    vi.unstubAllEnvs();
  });

  it("passes the too-large message through and still deletes", async () => {
    const { store } = fakeStore({ readFile: vi.fn(async () => { throw new UserFacingError("Dosya çok büyük (en fazla 10 MB)."); }) });
    const res = await post(build(store), "/api/servet/parse", { path: "u1/big.pdf" });
    expect(await res.json()).toEqual({ file: "big.pdf", error: "Dosya çok büyük (en fazla 10 MB)." });
    expect(store.deleteFile).toHaveBeenCalledWith("u1/big.pdf");
  });

  it("deleteFile throwing does not change the response", async () => {
    vi.stubGlobal("fetch", claudeRows([goodRow]));
    const { store } = fakeStore({ deleteFile: vi.fn(async () => { throw new Error("nope"); }) });
    const res = await post(build(store), "/api/servet/parse", { path: "u1/may.pdf" });
    expect(res.status).toBe(200);
    expect((await res.json()).rows).toHaveLength(1);
    expect(console.error).toHaveBeenCalled();
  });

  it("one failing file does not affect the next request", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ content: [{ type: "tool_use", input: { rows: [] } }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ content: [{ type: "tool_use", input: { rows: [goodRow] } }] }), { status: 200 }));
    vi.stubGlobal("fetch", f);
    const { store } = fakeStore();
    const app = build(store);
    const first = await (await post(app, "/api/servet/parse", { path: "u1/bad.png" })).json();
    const second = await (await post(app, "/api/servet/parse", { path: "u1/ok.pdf" })).json();
    expect(first.error).toBeTruthy();
    expect(second.rows).toHaveLength(1);
  });
});

describe("snapshots", () => {
  const row = { accountId: "a1", ...known, amount: 10, confidence: 0.9 };
  it("owner null → 400 naming the row, no store call", async () => {
    const { store } = fakeStore();
    const res = await post(build(store), "/api/servet/snapshots", { month: "2026-03", rows: [row, { ...row, owner: null }] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("2");
    expect(store.upsertSnapshots).not.toHaveBeenCalled();
  });
  it("same month twice keeps one snapshot per (account, month)", async () => {
    const { store, snapshots } = fakeStore();
    const app = build(store);
    await post(app, "/api/servet/snapshots", { month: "2026-03", rows: [row, { ...row, accountId: null, kind: "Vadeli" }] });
    const res = await post(app, "/api/servet/snapshots", { month: "2026-03", rows: [{ ...row, amount: 20 }, { ...row, accountId: null, kind: "Vadeli" }] });
    expect(await res.json()).toEqual({ saved: 2 });
    expect(store.upsertSnapshots).toHaveBeenCalledWith("u1", "2026-03", expect.any(Array));
    expect(snapshots.size).toBe(2);
    expect(snapshots.get("a1|2026-03")).toBe(20);
  });
  it("accepts a negative amount unchanged", async () => {
    const { store } = fakeStore();
    const res = await post(build(store), "/api/servet/snapshots", { month: "2026-03", rows: [{ ...row, amount: -1234.5 }] });
    expect(res.status).toBe(200);
    expect(store.upsertSnapshots.mock.calls[0]![2][0]!.amount).toBe(-1234.5);
  });
  it("defaults a bad confidence to 0.5", async () => {
    const { store } = fakeStore();
    await post(build(store), "/api/servet/snapshots", { month: "2026-03", rows: [{ ...row, confidence: 7 }] });
    expect(store.upsertSnapshots.mock.calls[0]![2][0]!.confidence).toBe(0.5);
  });
  it.each(["2026-13", "2026-00", "2026-3", "x", "", 5])("rejects month %j", async (month) => {
    const { store } = fakeStore();
    expect((await post(build(store), "/api/servet/snapshots", { month, rows: [row] })).status).toBe(400);
    expect(store.upsertSnapshots).not.toHaveBeenCalled();
  });
  it("rejects 501 rows, empty rows, bad currency and non-finite amount", async () => {
    const { store } = fakeStore();
    const app = build(store);
    const bad = [
      Array(501).fill(row),
      [],
      [{ ...row, currency: "GBP" }],
      [{ ...row, amount: "10" }],
      [{ ...row, amount: null }],
    ];
    for (const rows of bad) expect((await post(app, "/api/servet/snapshots", { month: "2026-03", rows })).status).toBe(400);
    expect(store.upsertSnapshots).not.toHaveBeenCalled();
  });
  it("a store failure is a 502 without details", async () => {
    const { store } = fakeStore({ upsertSnapshots: vi.fn(async () => { throw new Error("secret detail"); }) });
    const res = await post(build(store), "/api/servet/snapshots", { month: "2026-03", rows: [row] });
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain("secret");
  });
});

describe("GET /api/servet/overview", () => {
  const get = (app: ReturnType<typeof build>, q = "") => app.request(`/api/servet/overview${q}`, { headers: auth });
  it("rejects an invalid month", async () => {
    const { store } = fakeStore();
    expect((await get(build(store), "?month=2026-13")).status).toBe(400);
    expect(store.overview).not.toHaveBeenCalled();
  });
  it("defaults to the current UTC month and returns {balances, previous}", async () => {
    const { store } = fakeStore();
    const res = await get(build(store));
    expect(await res.json()).toEqual({ balances: [], previous: [] });
    expect(store.overview).toHaveBeenCalledWith("u1", new Date().toISOString().slice(0, 7));
  });
  it("passes the month through", async () => {
    const { store } = fakeStore();
    await get(build(store), "?month=2025-12");
    expect(store.overview).toHaveBeenCalledWith("u1", "2025-12");
  });
});

describe("access", () => {
  it("requires auth on all three data routes", async () => {
    const { store } = fakeStore();
    const app = build(store);
    for (const [m, u] of [["POST", "/api/servet/parse"], ["GET", "/api/servet/overview"], ["POST", "/api/servet/snapshots"]] as const) {
      expect((await app.request(u, { method: m })).status).toBe(401);
    }
    expect(store.readFile).not.toHaveBeenCalled();
  });
  it("data routes do not exist without store/anthropicKey", async () => {
    const { store } = fakeStore();
    const noKey = createApp("", { serveFiles: false, servet: { verify, allowedUserId: "u1", store } });
    const noStore = createApp("", { serveFiles: false, servet: { verify, allowedUserId: "u1", anthropicKey: "k" } });
    for (const app of [noKey, noStore]) {
      expect((await app.request("/api/servet/overview", { headers: auth })).status).toBe(404);
      expect((await post(app, "/api/servet/parse", { path: "u1/a" })).status).toBe(404);
      expect((await post(app, "/api/servet/snapshots", {})).status).toBe(404);
    }
  });
});
