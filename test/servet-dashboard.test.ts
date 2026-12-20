import { describe, expect, it } from "vitest";
import type { Balance, Rates } from "../src/servet/domain.js";
import {
  buildRates,
  buildSections,
  convert,
  formatChange,
  formatExcluded,
  formatMoney,
  formatShare,
} from "../servet/src/features/banks/dashboardModel.js";

const R: Rates = { USD: 40, EUR: 50, GOLD_GRAM: 4000 };
const b = (bank: string, owner: Balance["owner"], currency: Balance["currency"], amount: number, kind = "Vadesiz"): Balance => ({
  bank,
  owner,
  kind,
  currency,
  amount,
});

// Hand-computed with USD 40, EUR 50, gram gold 4000 TL:
// personal = 1.000.000 + 10.000$*40 + 2.000€*50 - 50.000 (credit card) + 100g*4000 = 1.850.000
// company  = 5.000$*40 + 300.000 = 500.000;  all = 2.350.000
const cur: Balance[] = [
  b("QNB", "personal", "TRY", 1_000_000),
  b("QNB", "personal", "USD", 10_000),
  b("Garanti", "personal", "EUR", 2_000),
  b("Garanti", "personal", "TRY", -50_000, "Kredi kartı"),
  b("Akbank", "personal", "GOLD_GRAM", 100),
  b("Akbank", "company", "USD", 5_000),
  b("İş Bankası", "company", "TRY", 300_000),
];
const byId = (s: ReturnType<typeof buildSections>, id: string) => s.find((x) => x.id === id)!;

describe("buildSections", () => {
  const s = buildSections(cur, [], R);

  it("matches the hand calculation and personal + company = all", () => {
    expect(byId(s, "personal").tryTotal).toBe(1_850_000);
    expect(byId(s, "company").tryTotal).toBe(500_000);
    expect(byId(s, "all").tryTotal).toBe(2_350_000);
    expect(byId(s, "personal").tryTotal + byId(s, "company").tryTotal).toBe(byId(s, "all").tryTotal);
  });

  it("splits by currency with native amounts and shares of TL equivalent", () => {
    const p = byId(s, "personal");
    expect(p.segments.map((x) => [x.currency, x.native, x.tryValue])).toEqual([
      ["TRY", 950_000, 950_000],
      ["USD", 10_000, 400_000],
      ["EUR", 2_000, 100_000],
      ["GOLD_GRAM", 100, 400_000],
    ]);
    expect(p.segments.reduce((a, x) => a + x.share, 0)).toBeCloseTo(1);
    expect(p.segments[0].share).toBeCloseTo(950_000 / 1_850_000);
  });

  it("groups by bank (net, largest magnitude first) and shares sum to 1", () => {
    const p = byId(s, "personal");
    expect(p.banks.map((x) => [x.bank, x.tryValue])).toEqual([
      ["QNB", 1_400_000],
      ["Akbank", 400_000],
      ["Garanti", 50_000],
    ]);
    expect(p.banks.reduce((a, x) => a + x.share, 0)).toBeCloseTo(1);
  });

  it("keeps negatives negative; bars use magnitude", () => {
    const x = buildSections([b("Garanti", "personal", "TRY", -50_000, "Kredi kartı"), b("QNB", "personal", "TRY", 150_000)], [], R);
    const p = byId(x, "personal");
    expect(p.tryTotal).toBe(100_000);
    const g = p.banks.find((k) => k.bank === "Garanti")!;
    expect(g.tryValue).toBe(-50_000);
    expect(g.share).toBeCloseTo(0.25);
    const only = buildSections([b("Garanti", "personal", "TRY", -50_000)], [], R);
    expect(byId(only, "all").tryTotal).toBe(-50_000);
    expect(formatMoney(-50_000, "TRY")).toBe("-₺50.000");
  });

  it("marks a section without balances as empty", () => {
    const x = buildSections([b("QNB", "personal", "TRY", 10)], [], R);
    expect(byId(x, "company").empty).toBe(true);
    expect(byId(x, "company").segments).toEqual([]);
    expect(byId(x, "personal").empty).toBe(false);
  });

  it("empty month gives all-empty sections", () => {
    expect(buildSections([], [], R).every((x) => x.empty)).toBe(true);
  });
});

describe("change vs previous month (like-for-like on accounts in both months)", () => {
  // previous: QNB TRY 900.000, QNB USD 10.000$ (=400.000 at the current rate); no company, nothing else.
  // matched personal accounts: QNB TRY (1.000.000 - 900.000 = +100.000), QNB USD (400.000 - 400.000 = 0)
  //   => diff +100.000 on a base of 900.000 + 400.000 = 1.300.000 => +7,6923 %.
  // new personal accounts: Garanti EUR 100.000, Garanti card -50.000, Akbank gold 400.000 => 3 accounts, 450.000 TL.
  // new company accounts: Akbank USD 200.000 + İş TRY 300.000 => 2 accounts, 500.000 TL (company has no previous: "ilk kayıt").
  // Genel: same matched accounts => +100.000 (+7,69 %); excluded new = 450.000 + 500.000 = 950.000 over 5 accounts.
  const prev: Balance[] = [b("QNB", "personal", "TRY", 900_000), b("QNB", "personal", "USD", 10_000)];
  const s = buildSections(cur, prev, R);
  const pct = (100_000 / 1_300_000) * 100;

  it("compares only accounts present in both months, at the same rates", () => {
    expect(byId(s, "personal").change).toEqual({
      kind: "diff",
      tryDiff: 100_000,
      pct,
      excluded: { newCount: 3, newTry: 450_000, closedCount: 0, closedTry: 0 },
    });
  });

  it("a new company in the current month does not inflate Genel toplam", () => {
    expect(byId(s, "company").change).toEqual({ kind: "first" });
    expect(byId(s, "all").change).toEqual({
      kind: "diff",
      tryDiff: 100_000,
      pct,
      excluded: { newCount: 5, newTry: 950_000, closedCount: 0, closedTry: 0 },
    });
  });

  it("says first record when there are no previous balances at all", () => {
    expect(byId(buildSections(cur, [], R), "all").change).toEqual({ kind: "first" });
  });

  it("excludes a closed account and reports it", () => {
    const p = [b("A", "personal", "TRY", 100), b("B", "personal", "TRY", 400)];
    const c = [b("A", "personal", "TRY", 150)];
    expect(byId(buildSections(c, p, R), "personal").change).toEqual({
      kind: "diff",
      tryDiff: 50,
      pct: 50,
      excluded: { newCount: 0, newTry: 0, closedCount: 1, closedTry: 400 },
    });
  });

  it("excludes a new account inside an existing section and reports it", () => {
    const p = [b("A", "company", "TRY", 100)];
    const c = [b("A", "company", "TRY", 110), b("B", "company", "USD", 10)];
    expect(byId(buildSections(c, p, R), "company").change).toEqual({
      kind: "diff",
      tryDiff: 10,
      pct: 10,
      excluded: { newCount: 1, newTry: 400, closedCount: 0, closedTry: 0 },
    });
  });

  it("reports no common account when previous has data but nothing matches", () => {
    const x = buildSections([b("B", "personal", "TRY", 100)], [b("A", "personal", "TRY", 50)], R);
    expect(byId(x, "personal").change).toEqual({
      kind: "none",
      excluded: { newCount: 1, newTry: 100, closedCount: 1, closedTry: 50 },
    });
  });

  it("Şahıs change + Şirket change = Genel change", () => {
    const p = [
      b("A", "personal", "TRY", 100),
      b("B", "personal", "USD", 10),
      b("C", "company", "EUR", 20),
      b("D", "company", "TRY", 70),
      b("Closed", "company", "TRY", 5),
    ];
    const c = [
      b("A", "personal", "TRY", 160),
      b("B", "personal", "USD", 12),
      b("C", "company", "EUR", 18),
      b("D", "company", "TRY", 70),
      b("New", "personal", "TRY", 999),
    ];
    const x = buildSections(c, p, R);
    const d = (id: string) => {
      const ch = byId(x, id).change;
      if (ch.kind !== "diff") throw new Error("expected diff");
      return ch.tryDiff;
    };
    // personal: +60 + 2$*40 = 140; company: -2€*50 + 0 = -100; all: 40
    expect(d("personal")).toBe(140);
    expect(d("company")).toBe(-100);
    expect(d("all")).toBe(40);
    expect(d("personal") + d("company")).toBe(d("all"));
  });

  it("a pure FX move does not change anything when the balances are identical", () => {
    const same = buildSections(cur, cur, R);
    expect(byId(same, "all").change).toMatchObject({ kind: "diff", tryDiff: 0, pct: 0 });
  });

  it("uses |previous| for the percentage and omits it when the matched previous total is 0", () => {
    const neg = buildSections([b("A", "personal", "TRY", -50)], [b("A", "personal", "TRY", -100)], R);
    expect(byId(neg, "personal").change).toMatchObject({ kind: "diff", tryDiff: 50, pct: 50 });
    const zero = buildSections([b("A", "personal", "TRY", 50)], [b("A", "personal", "TRY", 0)], R);
    expect(byId(zero, "personal").change).toMatchObject({ kind: "diff", tryDiff: 50, pct: null });
  });
});

describe("formatExcluded", () => {
  it("lists only the parts that apply", () => {
    expect(formatExcluded({ newCount: 1, newTry: 500_000, closedCount: 1, closedTry: 120_000 }, "TRY", 40)).toBe(
      "+1 yeni hesap (₺500.000), 1 kapanan hesap (₺120.000) değişime dahil değil",
    );
    expect(formatExcluded({ newCount: 0, newTry: 0, closedCount: 2, closedTry: 4_000 }, "USD", 40)).toBe(
      "2 kapanan hesap ($100) değişime dahil değil",
    );
    expect(formatExcluded({ newCount: 0, newTry: 0, closedCount: 0, closedTry: 0 }, "TRY", 40)).toBeNull();
  });
});

describe("buildRates", () => {
  const fx = {
    usd: [{ date: "2025-12-18", value: 41 }, { date: "2025-12-19", value: 41.23 }],
    eur: [{ date: "2025-12-19", value: 48.5 }],
  };
  it("takes the last usd/eur point and the last non-null gram gold", () => {
    const g = { points: [{ date: "2025-10", tlGram: 5000 }, { date: "2025-11", tlGram: 5200 }, { date: "2025-12", tlGram: null }] };
    const r = buildRates(fx, g)!;
    expect(r.rates).toEqual({ USD: 41.23, EUR: 48.5, GOLD_GRAM: 5200 });
    expect(r.usdDate).toBe("2025-12-19");
    expect(r.goldKnown).toBe(true);
    expect(r.goldDate).toBe("2025-11");
  });
  it("treats missing gold as unknown with rate 0, never invented", () => {
    const r = buildRates(fx, null)!;
    expect(r.goldKnown).toBe(false);
    expect(r.rates.GOLD_GRAM).toBe(0);
    const s = buildSections([b("A", "personal", "GOLD_GRAM", 10), b("A", "personal", "TRY", 100)], [], r.rates);
    expect(byId(s, "all").tryTotal).toBe(100);
  });
  it("returns null when fx has no usable point", () => {
    expect(buildRates({ usd: [], eur: fx.eur }, null)).toBeNull();
    expect(buildRates({ usd: [{ date: "d", value: 0 }], eur: fx.eur }, null)).toBeNull();
  });
});

const NONE = { newCount: 0, newTry: 0, closedCount: 0, closedTry: 0 };
describe("display helpers", () => {
  it("converts TL to USD by dividing by the USD rate", () => {
    expect(convert(4_000, "USD", 40)).toBe(100);
    expect(convert(4_000, "TRY", 40)).toBe(4_000);
  });
  it("formats in tr-TR", () => {
    expect(formatMoney(1_234_567.8, "TRY")).toBe("₺1.234.568");
    expect(formatMoney(-12.4, "USD")).toBe("-$12");
    expect(formatMoney(-0.2, "TRY")).toBe("₺0");
    expect(formatShare(0.5136)).toBe("%51,4");
  });
  it("formats change with sign and optional percent", () => {
    expect(formatChange({ kind: "diff", tryDiff: 12_000, pct: 3.24, excluded: NONE }, "TRY", 40)).toBe("+₺12.000 (+3,2%)");
    expect(formatChange({ kind: "diff", tryDiff: -400, pct: -1, excluded: NONE }, "USD", 40)).toBe("-$10 (-1,0%)");
    expect(formatChange({ kind: "diff", tryDiff: 0, pct: 0, excluded: NONE }, "TRY", 40)).toBe("₺0 (0,0%)");
    expect(formatChange({ kind: "diff", tryDiff: 5, pct: null, excluded: NONE }, "TRY", 40)).toBe("+₺5");
  });
});
