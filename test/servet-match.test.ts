import { describe, expect, it } from "vitest";
import { accountKey } from "../src/servet/domain.js";
import type { ParsedRow } from "../src/servet/parse.js";
import { matchRows } from "../src/servet/match.js";

const row = (o: Partial<ParsedRow> = {}): ParsedRow => ({
  bank: "QNB",
  owner: "personal",
  kind: "Vadesiz",
  currency: "TRY",
  amount: 100,
  confidence: 0.9,
  ...o,
});

describe("matchRows", () => {
  it("collapses same key across files; higher confidence wins; sourceFiles in order", () => {
    const out = matchRows(
      [
        { name: "a.pdf", rows: [row({ amount: 100, confidence: 0.6 })] },
        { name: "b.png", rows: [row({ amount: 100, confidence: 0.95 })] },
      ],
      [],
    );
    expect(out).toHaveLength(1);
    expect(out[0].confidence).toBe(0.95);
    expect(out[0].sourceFiles).toEqual(["a.pdf", "b.png"]);
    expect(out[0].conflict).toBe(false);
  });

  it("higher-confidence amount wins and conflict flagged when amounts differ", () => {
    const out = matchRows(
      [
        { name: "a", rows: [row({ amount: 100, confidence: 0.6 })] },
        { name: "b", rows: [row({ amount: 250, confidence: 0.9 })] },
      ],
      [],
    );
    expect(out[0].amount).toBe(250);
    expect(out[0].conflict).toBe(true);
  });

  it("no conflict when amounts differ within 0.005", () => {
    const out = matchRows(
      [
        { name: "a", rows: [row({ amount: 100 })] },
        { name: "b", rows: [row({ amount: 100.004 })] },
      ],
      [],
    );
    expect(out[0].conflict).toBe(false);
  });

  it("ties keep the first seen", () => {
    const out = matchRows(
      [
        { name: "a", rows: [row({ amount: 1, confidence: 0.8 })] },
        { name: "b", rows: [row({ amount: 2, confidence: 0.8 })] },
      ],
      [],
    );
    expect(out[0].amount).toBe(1);
  });

  it("same row twice in one file collapses", () => {
    const out = matchRows([{ name: "a", rows: [row({ amount: 1 }), row({ amount: 5 })] }], []);
    expect(out).toHaveLength(1);
    expect(out[0].sourceFiles).toEqual(["a"]);
    expect(out[0].conflict).toBe(true);
  });

  it("known account gets accountId and prevAmount; new gets null/null", () => {
    const key = accountKey(row());
    const out = matchRows(
      [{ name: "a", rows: [row(), row({ bank: "Garanti" })] }],
      [{ id: "acc1", key, lastAmount: 42 }],
    );
    expect(out[0]).toMatchObject({ key, accountId: "acc1", prevAmount: 42 });
    expect(out[1]).toMatchObject({ accountId: null, prevAmount: null });
  });

  it("null owner: key has unknown, owner stays null, never adopts personal/company account", () => {
    const personal = accountKey(row({ owner: "personal" }));
    const company = accountKey(row({ owner: "company" }));
    const out = matchRows(
      [{ name: "a", rows: [row({ owner: null })] }],
      [
        { id: "p", key: personal, lastAmount: 1 },
        { id: "c", key: company, lastAmount: 2 },
      ],
    );
    expect(out[0].key).toContain("|unknown|");
    expect(out[0].owner).toBeNull();
    expect(out[0].accountId).toBeNull();
    expect(out[0].prevAmount).toBeNull();
  });

  it("owner, currency and kind are part of the key (not merged)", () => {
    const a = row();
    for (const b of [row({ owner: "company" }), row({ currency: "USD" }), row({ kind: "Vadeli" })]) {
      expect(accountKey(a)).not.toBe(accountKey(b as never));
      expect(matchRows([{ name: "f", rows: [a, b] }], [])).toHaveLength(2);
    }
  });

  it("keeps negative amounts and does not merge with a different kind", () => {
    const out = matchRows(
      [{ name: "f", rows: [row({ kind: "Kredi Kartı", amount: -500 }), row({ amount: 500 })] }],
      [],
    );
    expect(out).toHaveLength(2);
    expect(out[0].amount).toBe(-500);
  });

  it("preserves first-seen order and does not mutate inputs", () => {
    const files = [{ name: "a", rows: [row({ bank: "B" }), row({ bank: "A" })] }];
    const snap = JSON.stringify(files);
    const out = matchRows(files, []);
    expect(out.map((r) => r.bank)).toEqual(["B", "A"]);
    expect(JSON.stringify(files)).toBe(snap);
  });

  it("empty input → []", () => {
    expect(matchRows([], [])).toEqual([]);
  });

  it("keeps a conflict that arrives on an already-matched row through a second pass", () => {
    const first = matchRows([{ name: "a.pdf", rows: [row({ amount: 1000 }), row({ amount: 1500 })] }], []);
    expect(first[0].conflict).toBe(true);
    const second = matchRows([{ name: "a.pdf", rows: first }], []);
    expect(second[0].conflict).toBe(true);
    const merged = matchRows([{ name: "a.pdf", rows: first }, { name: "b.png", rows: [row({ amount: 1000 })] }], []);
    expect(merged[0].conflict).toBe(true);
  });

  it("does not invent a conflict for clean rows on a second pass", () => {
    const first = matchRows([{ name: "a.pdf", rows: [row({ amount: 1000 })] }], []);
    const second = matchRows([{ name: "a.pdf", rows: first }, { name: "b.png", rows: [row({ amount: 1000 })] }], []);
    expect(second[0].conflict).toBe(false);
  });
});
