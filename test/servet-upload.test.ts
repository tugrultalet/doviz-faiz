import { describe, expect, it, vi } from "vitest";
import type { MatchedRow } from "../src/servet/match.js";
import { runUploads, type ParseResponse, type UploadDeps } from "../servet/src/features/banks/runUploads.js";

const mrow = (o: Partial<MatchedRow> = {}): MatchedRow => ({
  bank: "QNB",
  owner: "personal",
  kind: "Vadesiz",
  currency: "TRY",
  amount: 100,
  confidence: 0.9,
  key: "qnb|personal|vadesiz|TRY",
  accountId: null,
  prevAmount: null,
  conflict: false,
  sourceFiles: [],
  ...o,
});

const file = (name: string, type = "application/pdf", size = 1000) => ({ name, type, size });

function deps(over: Partial<UploadDeps> = {}) {
  const d = {
    upload: vi.fn(async (f: { name: string }) => `u1/${f.name}`),
    parse: vi.fn(async (p: string): Promise<ParseResponse> => ({ file: p, rows: [mrow()] })),
    remove: vi.fn(async () => {}),
    ...over,
  };
  return d as typeof d & UploadDeps;
}

describe("runUploads", () => {
  it("removes the file after a successful parse", async () => {
    const d = deps();
    const r = await runUploads([file("a.pdf")], d);
    expect(d.remove).toHaveBeenCalledWith("u1/a.pdf");
    expect(r.perFile[0].name).toBe("a.pdf");
    expect(r.perFile[0].error).toBeUndefined();
    expect(r.merged).toHaveLength(1);
  });

  it("removes the file after an {error} response", async () => {
    const d = deps({ parse: vi.fn(async (p: string) => ({ file: p, error: "Bu dosyada banka bakiyesi bulunamadı." })) });
    const r = await runUploads([file("a.pdf")], d);
    expect(d.remove).toHaveBeenCalledTimes(1);
    expect(r.perFile[0].error).toBe("Bu dosyada banka bakiyesi bulunamadı.");
    expect(r.merged).toEqual([]);
  });

  it("removes the file after parse rejects (killed function)", async () => {
    const d = deps({ parse: vi.fn(async () => { throw new Error("502"); }) });
    const r = await runUploads([file("a.pdf")], d);
    expect(d.remove).toHaveBeenCalledWith("u1/a.pdf");
    expect(r.perFile[0].error).toBeTruthy();
  });

  it("does not call remove when upload fails", async () => {
    const d = deps({ upload: vi.fn(async () => { throw new Error("yükleme olmadı"); }) });
    const r = await runUploads([file("a.pdf")], d);
    expect(d.remove).not.toHaveBeenCalled();
    expect(d.parse).not.toHaveBeenCalled();
    expect(r.perFile[0].error).toContain("yükleme olmadı");
  });

  it("a failing remove does not change the result", async () => {
    const d = deps({ remove: vi.fn(async () => { throw new Error("nope"); }) });
    const r = await runUploads([file("a.pdf")], d);
    expect(r.perFile[0].error).toBeUndefined();
    expect(r.merged).toHaveLength(1);
  });

  it("rejects oversize and wrong-type files without uploading", async () => {
    const d = deps();
    const r = await runUploads(
      [file("big.pdf", "application/pdf", 10 * 1024 * 1024 + 1), file("x.txt", "text/plain"), file("ok.png", "image/png")],
      d,
    );
    expect(r.perFile[0].error).toBe("Dosya çok büyük (en fazla 10 MB).");
    expect(r.perFile[1].error).toBe("Desteklenmeyen dosya türü.");
    expect(r.perFile[2].error).toBeUndefined();
    expect(d.upload).toHaveBeenCalledTimes(1);
  });

  it("never runs more than 3 files at once and reaches 3", async () => {
    let inflight = 0;
    let max = 0;
    const gates: (() => void)[] = [];
    const d = deps({
      upload: vi.fn(async (f: { name: string }) => {
        inflight++;
        max = Math.max(max, inflight);
        await new Promise<void>((res) => gates.push(res));
        inflight--;
        return `u1/${f.name}`;
      }),
    });
    const files = Array.from({ length: 7 }, (_, i) => file(`f${i}.pdf`));
    const p = runUploads(files, d);
    let released = 0;
    while (released < 7) {
      await new Promise((r) => setTimeout(r, 0));
      while (gates.length) {
        gates.shift()!();
        released++;
      }
    }
    await p;
    expect(max).toBe(3);
  });

  it("one failing file does not affect the others", async () => {
    const d = deps({
      parse: vi.fn(async (p: string) => {
        if (p.endsWith("bad.pdf")) throw new Error("boom");
        return { file: p, rows: [mrow()] };
      }),
    });
    const r = await runUploads([file("a.pdf"), file("bad.pdf"), file("c.pdf")], d);
    expect(r.perFile.map((f) => !!f.error)).toEqual([false, true, false]);
  });

  it("keeps input order regardless of completion order and reports status", async () => {
    const d = deps({
      upload: vi.fn(async (f: { name: string }) => {
        if (f.name === "slow.pdf") await new Promise((r) => setTimeout(r, 30));
        return `u1/${f.name}`;
      }),
    });
    const events: string[] = [];
    const r = await runUploads([file("slow.pdf"), file("fast.pdf")], d, {
      onStatus: (i, s) => events.push(`${i}:${s}`),
    });
    expect(r.perFile.map((f) => f.name)).toEqual(["slow.pdf", "fast.pdf"]);
    expect(events).toContain("0:uploading");
    expect(events).toContain("0:reading");
    expect(events).toContain("0:done");
    expect(events.indexOf("1:done")).toBeLessThan(events.indexOf("0:done"));
  });

  it("dedupes across files: higher confidence wins, conflict flagged, both sources", async () => {
    const d = deps({
      parse: vi.fn(async (p: string) => ({
        file: p,
        rows: [p.endsWith("a.pdf") ? mrow({ amount: 500, confidence: 0.9 }) : mrow({ amount: 480, confidence: 0.6 })],
      })),
    });
    const r = await runUploads([file("a.pdf"), file("b.png", "image/png")], d);
    expect(r.merged).toHaveLength(1);
    expect(r.merged[0]).toMatchObject({ amount: 500, conflict: true, sourceFiles: ["a.pdf", "b.png"] });
  });

  it("keeps accountId when only one file has the server match", async () => {
    const d = deps({
      parse: vi.fn(async (p: string) => ({
        file: p,
        rows: [p.endsWith("a.pdf") ? mrow({ accountId: "acc1", prevAmount: 90 }) : mrow({ confidence: 0.95 })],
      })),
    });
    const r = await runUploads([file("a.pdf"), file("b.png", "image/png")], d);
    expect(r.merged).toHaveLength(1);
    expect(r.merged[0]).toMatchObject({ accountId: "acc1", prevAmount: 90, confidence: 0.95 });
  });

  it("keeps negative amounts", async () => {
    const d = deps({ parse: vi.fn(async (p: string) => ({ file: p, rows: [mrow({ amount: -2500.5 })] })) });
    const r = await runUploads([file("a.pdf")], d);
    expect(r.merged[0].amount).toBe(-2500.5);
  });

  it("a 200 response with neither rows nor error fails only that file, and remove still runs", async () => {
    for (const bad of [{ file: "a" }, { file: "a", rows: "x" }]) {
      const d = deps({
        parse: vi.fn(async (p: string) => (p.endsWith("a.pdf") ? (bad as unknown as ParseResponse) : { file: p, rows: [mrow()] })),
      });
      const r = await runUploads([file("a.pdf"), file("b.pdf")], d);
      expect(r.perFile[0].error).toBe("Beklenmeyen sunucu yanıtı.");
      expect(r.perFile[1].error).toBeUndefined();
      expect(r.merged).toHaveLength(1);
      expect(d.remove).toHaveBeenCalledWith("u1/a.pdf");
    }
  });

  it("a throwing onStatus never rejects the run", async () => {
    const d = deps();
    const r = await runUploads([file("a.pdf"), file("x.txt", "text/plain")], d, {
      onStatus: () => {
        throw new Error("ui broke");
      },
    });
    expect(r.perFile[0].error).toBeUndefined();
    expect(r.perFile[1].error).toBe("Desteklenmeyen dosya türü.");
    expect(r.merged).toHaveLength(1);
    expect(d.remove).toHaveBeenCalledWith("u1/a.pdf");
  });

  it("calls remove after parse", async () => {
    const order: string[] = [];
    const d = deps({
      parse: vi.fn(async (p: string) => {
        order.push("parse");
        return { file: p, rows: [mrow()] };
      }),
      remove: vi.fn(async () => {
        order.push("remove");
      }),
    });
    await runUploads([file("a.pdf")], d);
    expect(order).toEqual(["parse", "remove"]);
  });
});
