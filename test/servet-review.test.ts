import { describe, expect, it } from "vitest";
import type { MatchedRow } from "../src/servet/match.js";
import { parseAmount } from "../src/servet/parse.js";
import {
  canConfirm,
  diffLabel,
  formatAmount,
  groupByOwner,
  initReview,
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
    expect(parseAmount("24.108.437,50")).toBe(24108437.5);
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
    expect(parseEditedAmount("24.108.437,50")).toBe(24108437.5);
    expect(parseEditedAmount("24,108,437.50")).toBe(24108437.5);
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
    expect(formatAmount(24108437, "TRY")).toBe("₺24.108.437");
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
