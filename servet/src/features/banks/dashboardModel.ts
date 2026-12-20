// Pure dashboard logic (no React, no browser globals) so it can be tested from the root vitest.
import { totals, type Balance, type Currency, type Owner, type Rates } from "@domain";
import { formatAmount } from "./reviewModel";

export type OverviewBalance = Balance & { accountId: string; confidence: number };
export type Overview = { balances: OverviewBalance[]; previous: Balance[] };

type Point = { date: string; value: number };
export type FxResponse = { usd: Point[]; eur: Point[] };
export type GoldResponse = { points: { date: string; tlGram: number | null }[] } | null;

export type RatesInfo = {
  rates: Rates;
  usdDate: string;
  eurDate: string;
  goldDate: string | null;
  /** false: no gram-gold rate; gold counts as 0 TL (never an invented rate). */
  goldKnown: boolean;
};

/** Last usd/eur point of /api/fx and the last non-null monthly tlGram of /api/gold. Null when fx has no usable point. */
export function buildRates(fx: FxResponse, gold: GoldResponse): RatesInfo | null {
  const usd = fx.usd?.at(-1);
  const eur = fx.eur?.at(-1);
  if (!usd || !eur || !(usd.value > 0) || !(eur.value > 0)) return null;
  const g = [...(gold?.points ?? [])].reverse().find((p) => p.tlGram !== null && p.tlGram > 0);
  return {
    rates: { USD: usd.value, EUR: eur.value, GOLD_GRAM: g?.tlGram ?? 0 },
    usdDate: usd.date,
    eurDate: eur.date,
    goldDate: g?.date ?? null,
    goldKnown: !!g,
  };
}

export const CURRENCIES: Currency[] = ["TRY", "USD", "EUR", "GOLD_GRAM"];
export type SectionId = "personal" | "company" | "all";
const TITLES: Record<SectionId, string> = { personal: "Şahıs", company: "Şirket", all: "Genel toplam" };

export type Segment = { currency: Currency; native: number; tryValue: number; share: number };
export type BankBar = { bank: string; tryValue: number; share: number };
/** first: no earlier month to compare; diff: TL change (same rates for both months) and % of |previous|. */
export type Change = { kind: "first" } | { kind: "diff"; tryDiff: number; pct: number | null };
export type SectionView = {
  id: SectionId;
  title: string;
  /** No balances at all: render "Kayıt yok", not zeros. */
  empty: boolean;
  tryTotal: number;
  change: Change;
  segments: Segment[];
  banks: BankBar[];
};

const ownerOf = (id: SectionId, b: Balance) => id === "all" || b.owner === (id as Owner);
const rateOf = (c: Currency, r: Rates) => (c === "TRY" ? 1 : r[c]);

function section(id: SectionId, cur: Balance[], prev: Balance[], r: Rates): SectionView {
  const mine = cur.filter((b) => ownerOf(id, b));
  const before = prev.filter((b) => ownerOf(id, b));
  const t = totals(mine, r).all;
  const tryOf = (b: Balance) => b.amount * rateOf(b.currency, r);

  const absSum = (xs: number[]) => xs.reduce((s, x) => s + Math.abs(x), 0);
  const segs = CURRENCIES.map((currency) => ({
    currency,
    native: t.byCurrency[currency],
    tryValue: t.byCurrency[currency] * rateOf(currency, r),
  }));
  const segTotal = absSum(segs.map((s) => s.tryValue));
  const segments = segs
    .filter((s) => s.native !== 0)
    .map((s) => ({ ...s, share: segTotal ? Math.abs(s.tryValue) / segTotal : 0 }));

  const perBank = new Map<string, number>();
  for (const b of mine) perBank.set(b.bank, (perBank.get(b.bank) ?? 0) + tryOf(b));
  const bankTotal = absSum([...perBank.values()]);
  const banks = [...perBank]
    .map(([bank, tryValue]) => ({ bank, tryValue, share: bankTotal ? Math.abs(tryValue) / bankTotal : 0 }))
    .sort((a, b) => Math.abs(b.tryValue) - Math.abs(a.tryValue) || a.bank.localeCompare(b.bank, "tr"));

  let change: Change = { kind: "first" };
  if (before.length > 0) {
    const prevTotal = totals(before, r).all.tryTotal;
    const tryDiff = t.tryTotal - prevTotal;
    change = { kind: "diff", tryDiff, pct: prevTotal !== 0 ? (tryDiff / Math.abs(prevTotal)) * 100 : null };
  }
  return { id, title: TITLES[id], empty: mine.length === 0, tryTotal: t.tryTotal, change, segments, banks };
}

/** Şahıs, Şirket and Genel toplam views; Şahıs + Şirket TL always equals Genel toplam. */
export function buildSections(balances: Balance[], previous: Balance[], r: Rates): SectionView[] {
  return (["personal", "company", "all"] as const).map((id) => section(id, balances, previous, r));
}

export type Display = "TRY" | "USD";
/** TL → shown unit; USD = TL ÷ USD/TRY. */
export const convert = (tl: number, display: Display, usdRate: number): number => (display === "USD" ? tl / usdRate : tl);

const whole = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });
const pctFmt = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const rateFmt = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Whole-unit money text with leading minus: "₺1.234", "-$5". */
export function formatMoney(value: number, display: Display): string {
  const t = whole.format(Math.abs(value));
  const sign = value < 0 && t !== "0" ? "-" : "";
  return `${sign}${display === "USD" ? "$" : "₺"}${t}`;
}

/** Signed change text: "+₺12.000 (+3,2%)"; the % is omitted when the previous total was 0. */
export function formatChange(c: Extract<Change, { kind: "diff" }>, display: Display, usdRate: number): string {
  const v = convert(c.tryDiff, display, usdRate);
  const money = formatMoney(Math.abs(v), display);
  const sign = Math.round(Math.abs(v)) === 0 ? "" : v < 0 ? "-" : "+";
  const pct = c.pct === null ? "" : ` (${c.pct < 0 ? "-" : c.pct > 0 ? "+" : ""}${pctFmt.format(Math.abs(c.pct))}%)`;
  return `${sign}${money}${pct}`;
}

export const formatShare = (share: number): string => `%${pctFmt.format(share * 100)}`;
export const formatRate = (n: number): string => rateFmt.format(n);
export const formatNative = formatAmount;

/** Everything the dashboard needs from outside; real = HTTP, demo = fake (dev only). */
export type DashboardDeps = {
  overview(month: string): Promise<Overview>;
  rates(): Promise<{ fx: FxResponse; gold: GoldResponse }>;
};
