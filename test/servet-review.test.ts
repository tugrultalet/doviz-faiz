import { describe, expect, it } from "vitest";
import type { MatchedRow } from "../src/servet/match.js";
import { parseAmount } from "../src/servet/parse.js";
import {
  canConfirm,
  diffLabel,
  formatAmount,
  groupByOwner,
  initReview,
  isValidMonth,
  mergeReview,
  parseEditedAmount,
  toSnapshotInputs,
  type ReviewRow,
} from "../servet/src/features/banks/reviewModel.js";

const mrow = (o: Partial<MatchedRow> = {}): MatchedRow => ({
  bank: "QNB",
  owner: "personal",
  kind: "Vadesiz",
  currency: "TRY",
  amount: 1000,
  confidence: 0.9,
  key: "qnb|personal|vadesiz|TRY",
  accountId: "acc-1",
  prevAmount: 900,
  conflict: false,
  sourceFiles: [],
  ...o,
});

const review = (rows: Partial<MatchedRow>[]): ReviewRow[] =>
  initReview(rows.map((r, i) => mrow({ key: `k${i}`, ...r })));

describe("parseAmount export", () => {
  it("is still exported from parse.js", () => {
    expect(parseAmount("1.234.567,50")).toBe(1234567.5);
  });
});

describe("groupByOwner", () => {
  it("puts null-owner rows in unassigned and keeps order", () => {
    const rs = review([{ bank: "A" }, { owner: null, bank: "B" }, { owner: "company", bank: "C" }, { bank: "D" }, { owner: null, bank: "E" }]);
    const g = groupByOwner(rs);
    expect(g.unassigned.map((r) => r.bank)).toEqual(["B", "E"]);
    expect(g.personal.map((r) => r.bank)).toEqual(["A", "D"]);
    expect(g.company.map((r) => r.bank)).toEqual(["C"]);
  });
  it("uses the chosen owner", () => {
    const rs = review([{ owner: null }]);
    rs[0].ownerChoice = "company";
    expect(groupByOwner(rs).company).toHaveLength(1);
    expect(groupByOwner(rs).unassigned).toHaveLength(0);
  });
});

describe("parseEditedAmount", () => {
  it("parses tr/en/paren and rejects junk", () => {
    expect(parseEditedAmount("1.234.567,50")).toBe(1234567.5);
    expect(parseEditedAmount("1,234,567.50")).toBe(1234567.5);
    expect(parseEditedAmount("(1.234,56)")).toBe(-1234.56);
    expect(parseEditedAmount("abc")).toBeNull();
    expect(parseEditedAmount("")).toBeNull();
  });
});

describe("canConfirm", () => {
  it("ok for complete rows", () => {
    expect(canConfirm(review([{}]))).toEqual({ ok: true });
  });
  it("not ok without included rows", () => {
    const rs = review([{}]);
    rs[0].excluded = true;
    expect(canConfirm(rs).ok).toBe(false);
    expect(canConfirm([]).ok).toBe(false);
  });
  it("not ok when an included row has no owner", () => {
    const r = canConfirm(review([{}, { owner: null }]));
    expect(r).toEqual({ ok: false, reason: "Sahibi seçilmemiş hesap var." });
  });
  it("excluded unassigned row does not block", () => {
    const rs = review([{}, { owner: null }]);
    rs[1].excluded = true;
    expect(canConfirm(rs).ok).toBe(true);
  });
  it("not ok with invalid amount text", () => {
    const rs = review([{}]);
    rs[0].amountText = "abc";
    expect(canConfirm(rs)).toEqual({ ok: false, reason: "Geçersiz tutar var." });
  });
  it("invalid text on an excluded row is ignored", () => {
    const rs = review([{}, {}]);
    rs[1].amountText = "";
    rs[1].excluded = true;
    expect(canConfirm(rs).ok).toBe(true);
  });
});

describe("toSnapshotInputs", () => {
  it("drops excluded rows", () => {
    const rs = review([{ bank: "A" }, { bank: "B" }]);
    rs[0].excluded = true;
    expect(toSnapshotInputs(rs).map((r) => r.bank)).toEqual(["B"]);
  });
  it("keeps the negative sign from edited text", () => {
    const rs = review([{ amount: -500, kind: "Kredi kartı" }]);
    rs[0].amountText = "-720.000,00";
    const [o] = toSnapshotInputs(rs);
    expect(o.amount).toBe(-720000);
  });
  it("keeps an untouched negative amount and its confidence", () => {
    const [o] = toSnapshotInputs(review([{ amount: -8420.75, confidence: 0.7 }]));
    expect(o.amount).toBe(-8420.75);
    expect(o.confidence).toBe(0.7);
  });
  it("keeps full precision of untouched amounts (no 2-decimal rounding)", () => {
    const [o] = toSnapshotInputs(review([{ amount: 12.345, currency: "GOLD_GRAM" }]));
    expect(o.amount).toBe(12.345);
  });
  it("edited amount gets confidence 1", () => {
    const rs = review([{ amount: 1000, confidence: 0.6 }]);
    rs[0].amountText = "1.250";
    const [o] = toSnapshotInputs(rs);
    expect(o.amount).toBe(1250);
    expect(o.confidence).toBe(1);
  });
  it("keeps accountId for matched rows", () => {
    const [o] = toSnapshotInputs(review([{ accountId: "acc-9" }]));
    expect(o.accountId).toBe("acc-9");
    expect(o.owner).toBe("personal");
  });
  it("a row with a chosen owner has accountId null", () => {
    const rs = review([{ owner: null, accountId: null }]);
    rs[0].ownerChoice = "company";
    const [o] = toSnapshotInputs(rs);
    expect(o.accountId).toBeNull();
    expect(o.owner).toBe("company");
  });
  it("never emits a null owner", () => {
    expect(() => toSnapshotInputs(review([{ owner: null }]))).toThrow();
    const rs = review([{}, { owner: null }]);
    rs[1].ownerChoice = "personal";
    for (const o of toSnapshotInputs(rs)) expect(["personal", "company"]).toContain(o.owner);
  });
});

describe("formatAmount", () => {
  it("formats per currency", () => {
    expect(formatAmount(1234567, "TRY")).toBe("₺1.234.567");
    expect(formatAmount(15250.5, "USD")).toBe("$15.250,5");
    expect(formatAmount(118566.25, "EUR")).toBe("€118.566,25");
    expect(formatAmount(12.5, "GOLD_GRAM")).toBe("12,5 g");
  });
  it("negative has a leading minus, max two decimals", () => {
    expect(formatAmount(-8420.756, "TRY")).toBe("-₺8.420,76");
    expect(formatAmount(-12, "GOLD_GRAM")).toBe("-12 g");
  });
});

describe("diffLabel", () => {
  const dl = (o: Partial<MatchedRow>) => diffLabel(review([o])[0]);
  it("new account", () => {
    expect(dl({ prevAmount: null })).toEqual({ text: "yeni", tone: "new" });
  });
  it("up / down / flat", () => {
    expect(dl({ amount: 1500, prevAmount: 1000 })).toEqual({ text: "+₺500", tone: "up" });
    expect(dl({ amount: 700, prevAmount: 1000 })).toEqual({ text: "-₺300", tone: "down" });
    expect(dl({ amount: 1000, prevAmount: 1000 })).toEqual({ text: "—", tone: "flat" });
  });
  it("follows an edited amount", () => {
    const r = review([{ amount: 1000, prevAmount: 1000 }])[0];
    r.amountText = "1.200";
    expect(diffLabel(r)).toEqual({ text: "+₺200", tone: "up" });
  });
});

describe("fix round 1", () => {
  it("blocks two included rows that become the same account", () => {
    const rs = review([{ bank: "Papara", kind: "Cüzdan", owner: null, accountId: null }, { bank: "papara", kind: "Cüzdan", owner: "personal" }]);
    rs[0].ownerChoice = "personal";
    const c = canConfirm(rs);
    expect(c.ok).toBe(false);
    expect(c.reason).toContain("Aynı hesap iki satırda var");
    rs[0].ownerChoice = "company";
    expect(canConfirm(rs).ok).toBe(true);
  });
  it("excluding one of the pair unblocks", () => {
    const rs = review([{ bank: "P", owner: null, accountId: null }, { bank: "P", owner: "personal" }]);
    rs[0].ownerChoice = "personal";
    expect(canConfirm(rs).ok).toBe(false);
    rs[0].excluded = true;
    expect(canConfirm(rs).ok).toBe(true);
  });
  it("retyping the original text counts as untouched", () => {
    const rs = review([{ amount: 1000.5, confidence: 0.6 }]);
    const orig = rs[0].amountText;
    rs[0].amountText = "2.000";
    rs[0].amountText = orig;
    const [o] = toSnapshotInputs(rs);
    expect(o.amount).toBe(1000.5);
    expect(o.confidence).toBe(0.6);
  });
  it("initial text round-trips through parseEditedAmount", () => {
    for (const v of [1234.5, 1234567.5, 0.5, -720000, 12345, -8420.75]) {
      expect(parseEditedAmount(review([{ amount: v }])[0].amountText)).toBe(v);
    }
  });
  it("owner chosen then reverted to null blocks", () => {
    const rs = review([{ owner: null, accountId: null }]);
    rs[0].ownerChoice = "company";
    expect(canConfirm(rs).ok).toBe(true);
    rs[0].ownerChoice = null;
    expect(canConfirm(rs)).toEqual({ ok: false, reason: "Sahibi seçilmemiş hesap var." });
  });
  it("mergeReview keeps edits/exclude/owner, adopts new text for untouched, drops and adds keys", () => {
    const prev = review([
      { key: "a", amount: 100 },
      { key: "b", amount: 200 },
      { key: "c", owner: null, accountId: null },
      { key: "gone", amount: 1 },
    ]);
    prev[0].amountText = "150";
    prev[1].excluded = true;
    prev[2].ownerChoice = "company";
    const next = [
      mrow({ key: "a", amount: 999 }),
      mrow({ key: "b", amount: 300 }),
      mrow({ key: "c", owner: null, accountId: null }),
      mrow({ key: "new", amount: 5 }),
    ];
    const out = mergeReview(prev, next);
    expect(out.map((r) => r.id)).toEqual(["a", "b", "c", "new"]);
    expect(out[0].amountText).toBe("150");
    expect(out[0].initialText).toBe("999");
    expect(out[1].excluded).toBe(true);
    expect(out[1].amountText).toBe("300");
    expect(out[2].ownerChoice).toBe("company");
    expect(out[3].amountText).toBe("5");
  });
  it("isValidMonth", () => {
    expect(isValidMonth("2026-12")).toBe(true);
    expect(isValidMonth("")).toBe(false);
    expect(isValidMonth("2026-13")).toBe(false);
    expect(isValidMonth("26-01")).toBe(false);
  });
});

describe("owner override on a row that came with an owner", () => {
  const setOwner = (rs: ReviewRow[], i: number, o: "personal" | "company"): ReviewRow[] =>
    rs.map((r, j) => (j === i ? { ...r, ownerChoice: o } : r));

  it("moving a matched row to the other owner sends accountId null and moves the group", () => {
    const rs = setOwner(review([{ accountId: "acc-7" }]), 0, "company");
    const g = groupByOwner(rs);
    expect(g.personal).toHaveLength(0);
    expect(g.company).toHaveLength(1);
    const [o] = toSnapshotInputs(rs);
    expect(o.accountId).toBeNull();
    expect(o.owner).toBe("company");
    expect(diffLabel(rs[0])).toEqual({ text: "yeni", tone: "new" });
  });

  it("changing back restores the accountId and the group", () => {
    let rs = setOwner(review([{ accountId: "acc-7" }]), 0, "company");
    rs = setOwner(rs, 0, "personal");
    expect(groupByOwner(rs).personal).toHaveLength(1);
    expect(toSnapshotInputs(rs)[0].accountId).toBe("acc-7");
    expect(diffLabel(rs[0]).tone).not.toBe("new");
  });

  it("duplicate-account blocking uses the overridden owner", () => {
    const base = review([{ owner: "personal", accountId: "a" }, { owner: "company", accountId: "b" }]);
    expect(canConfirm(base).ok).toBe(true);
    const clash = setOwner(base, 1, "personal");
    expect(canConfirm(clash).ok).toBe(false);
    expect(canConfirm(clash).reason).toMatch(/Aynı hesap/);
  });

  it("an excluded row is ignored by the duplicate check", () => {
    const base = review([{ owner: "personal", accountId: "a" }, { owner: "company", accountId: "b" }]);
    const clash = setOwner(base, 1, "personal");
    clash[1] = { ...clash[1], excluded: true };
    expect(canConfirm(clash).ok).toBe(true);
    expect(toSnapshotInputs(clash)).toHaveLength(1);
  });
});
