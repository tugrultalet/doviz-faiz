import { afterEach, describe, expect, it, vi } from "vitest";
import { NotAStatementError, parseStatement, TruncatedOutputError, validateRows } from "../src/servet/parse.js";

const KEY = "sk-ant-secret-123";
const png = new Uint8Array([137, 80, 78, 71]);
const pdf = new Uint8Array([37, 80, 68, 70]);

function stub(rows: unknown, status = 200, body?: unknown) {
  const f = vi.fn(async () =>
    new Response(
      JSON.stringify(
        body ?? { content: [{ type: "tool_use", name: "report_balances", input: { rows } }] },
      ),
      { status, headers: { "content-type": "application/json" } },
    ),
  );
  vi.stubGlobal("fetch", f);
  return f;
}
const row = (o: Record<string, unknown> = {}) => ({
  bank: "QNB", owner: "company", kind: "Vadesiz", currency: "TRY", amount: 100, confidence: 0.9, ...o,
});
const file = { name: "a.png", mime: "image/png", data: png };

afterEach(() => vi.unstubAllGlobals());

describe("validateRows", () => {
  it("normalizes owner: only exact values kept", () => {
    const r = validateRows([row({ owner: null }), row({ owner: "someone" }), row({ owner: "personal" })]);
    expect(r.map((x) => x.owner)).toEqual([null, null, "personal"]);
  });
  it("parses Turkish and English amounts", () => {
    const r = validateRows([row({ amount: "1.234.567,50" }), row({ amount: "1,234,567.50" }), row({ amount: "(720.000,00)" })]);
    expect(r.map((x) => x.amount)).toEqual([1234567.5, 1234567.5, -720000]);
  });
  it("handles other string forms", () => {
    const a = (s: string) => validateRows([row({ amount: s })])[0]?.amount;
    expect(a("1234.5")).toBe(1234.5);
    expect(a("1234,5")).toBe(1234.5);
    expect(a("1.234")).toBe(1234);
    expect(a("1.2345")).toBe(1.2345);
    expect(a("₺1.234,00 TL")).toBe(1234);
    expect(a("$ 1,234.00")).toBe(1234);
    expect(a("-1.500,25")).toBe(-1500.25);
    expect(a("1.500,25-")).toBe(-1500.25);
    expect(a("12 EUR")).toBe(12);
    expect(a("")).toBeUndefined();
    expect(a("abc")).toBeUndefined();
  });
  it("reads thousands/decimal separators symmetrically", () => {
    const a = (s: string) => validateRows([row({ amount: s })])[0]?.amount;
    const cases: [string, number][] = [
      ["1,234", 1234], ["1,000", 1000], ["100,000", 100000], ["1.234", 1234],
      ["12.345.678", 12345678], ["12,345,678", 12345678], ["1.234,5", 1234.5], ["1,234.5", 1234.5],
      ["0,5", 0.5], ["0.5", 0.5], ["0,123", 0.123], ["0.123", 0.123], ["1234,567", 1234.567],
      ["1,23", 1.23], ["1.5", 1.5], ["1234", 1234], ["(1,234.00)", -1234],
    ];
    for (const [i, o] of cases) expect(a(i), i).toBe(o);
  });
  it("rejects malformed grouping", () => {
    const a = (s: string) => validateRows([row({ amount: s })])[0]?.amount;
    for (const i of ["1.23.45", "1,2,3", "1,234,5", "1.234.5", "1.23,45", "12,34.56", "1.234,567,8"])
      expect(a(i), i).toBeUndefined();
  });
  it("keeps negative numbers", () => {
    expect(validateRows([row({ amount: -720000 })])[0].amount).toBe(-720000);
  });
  it("clamps confidence", () => {
    const r = validateRows([row({ confidence: 1.7 }), row({ confidence: -2 }), row({ confidence: undefined }), row({ confidence: NaN })]);
    expect(r.map((x) => x.confidence)).toEqual([1, 0, 0.5, 0.5]);
  });
  it("drops invalid rows", () => {
    const r = validateRows([
      null, "x", row({ bank: "" }), row({ kind: 3 }), row({ currency: "JPY" }),
      row({ amount: Infinity }), row({ amount: null }), row(),
    ]);
    expect(r).toHaveLength(1);
    expect(validateRows("nope")).toEqual([]);
  });
});

describe("parseStatement", () => {
  it("returns rows and sends headers/body", async () => {
    const f = stub([row()]);
    const r = await parseStatement(file, KEY);
    expect(r).toHaveLength(1);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    const h = init.headers as Record<string, string>;
    expect(h["x-api-key"]).toBe(KEY);
    expect(h["anthropic-version"]).toBe("2023-06-01");
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe("claude-sonnet-5-5");
    expect(body.tool_choice).toEqual({ type: "tool", name: "report_balances" });
  });
  it("sends image block for png", async () => {
    const f = stub([row()]);
    await parseStatement(file, KEY);
    const body = JSON.parse((f.mock.calls[0] as any)[1].body);
    const blk = body.messages[0].content.find((c: any) => c.type === "image");
    expect(blk.source).toEqual({ type: "base64", media_type: "image/png", data: Buffer.from(png).toString("base64") });
  });
  it("sends document block for pdf", async () => {
    const f = stub([row()]);
    await parseStatement({ name: "a.pdf", mime: "application/pdf", data: pdf }, KEY);
    const body = JSON.parse((f.mock.calls[0] as any)[1].body);
    const blk = body.messages[0].content.find((c: any) => c.type === "document");
    expect(blk.source).toEqual({ type: "base64", media_type: "application/pdf", data: Buffer.from(pdf).toString("base64") });
  });
  it("unsupported mime throws without fetch", async () => {
    const f = stub([row()]);
    await expect(parseStatement({ name: "a.txt", mime: "text/plain", data: png }, KEY)).rejects.toBeInstanceOf(NotAStatementError);
    expect(f).not.toHaveBeenCalled();
  });
  it("empty rows / no tool_use / all invalid → NotAStatementError", async () => {
    stub([]);
    await expect(parseStatement(file, KEY)).rejects.toThrow("Bu dosyada banka bakiyesi bulunamadı.");
    stub(null, 200, { content: [{ type: "text", text: "hi" }] });
    await expect(parseStatement(file, KEY)).rejects.toBeInstanceOf(NotAStatementError);
    stub([row({ currency: "JPY" })]);
    await expect(parseStatement(file, KEY)).rejects.toBeInstanceOf(NotAStatementError);
  });
  it("stop_reason max_tokens → user-facing error, never partial rows", async () => {
    stub(null, 200, { stop_reason: "max_tokens", content: [{ type: "tool_use", name: "report_balances", input: { rows: [row()] } }] });
    const e = await parseStatement(file, KEY).catch((x) => x);
    expect(e).toBeInstanceOf(TruncatedOutputError);
    expect(e).toBeInstanceOf(NotAStatementError);
    expect(e.message).toBe("Dosya çok uzun, okuma yarım kaldı. Daha az sayfayla tekrar dene.");
  });
  it("aborts a slow Claude call via timeout as a normal Error", async () => {
    vi.stubGlobal("fetch", vi.fn((_u: string, init: RequestInit) =>
      new Promise((_res, rej) => init.signal!.addEventListener("abort", () => rej(init.signal!.reason))),
    ));
    const e = await parseStatement(file, KEY, { timeoutMs: 20 }).catch((x) => x);
    expect(e).toBeInstanceOf(Error);
    expect(e.message).toBe("Claude API zaman aşımı");
    expect(e.message).not.toContain(KEY);
  });
  it("sends an abort signal by default", async () => {
    const f = stub([row()]);
    await parseStatement(file, KEY);
    expect((f.mock.calls[0] as any)[1].signal).toBeInstanceOf(AbortSignal);
  });
  it("non-2xx → Error without key", async () => {
    stub(null, 401, { error: { message: "invalid x-api-key" } });
    const e = await parseStatement(file, KEY).catch((x) => x);
    expect(e).toBeInstanceOf(Error);
    expect(e).not.toBeInstanceOf(NotAStatementError);
    expect(e.message).toContain("Claude API 401");
    expect(e.message).toContain("invalid x-api-key");
    expect(e.message).not.toContain(KEY);
  });
  it("non-JSON error body still works", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("boom", { status: 502 })));
    await expect(parseStatement(file, KEY)).rejects.toThrow("Claude API 502");
  });
});
