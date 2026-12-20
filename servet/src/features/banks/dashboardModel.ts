// Pure dashboard logic (no React, no browser globals) so it can be tested from the root vitest.
import { accountKey, totals, type Balance, type Currency, type Owner, type Rates } from "@domain";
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
/** Accounts left out of the change: new this month ("yeni") or only in the previous month ("kapanan"); TL at current rates. */
export type Excluded = { newCount: number; newTry: number; closedCount: number; closedTry: number };
/**
 * Like-for-like change over accounts present in both months (same current rates for both).
 * first: no previous balances; none: previous has data but no account matches; diff: TL change and % of |matched previous|.
 */
export type Change =
  | { kind: "first" }
  | { kind: "none"; excluded: Excluded }
  | { kind: "diff"; tryDiff: number; pct: number | null; excluded: Excluded };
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

  return { id, title: TITLES[id], empty: mine.length === 0, tryTotal: t.tryTotal, change: changeOf(mine, before, r), segments, banks };
}

function changeOf(cur: Balance[], prev: Balance[], r: Rates): Change {
  if (prev.length === 0) return { kind: "first" };
  const tryOf = (b: Balance) => b.amount * rateOf(b.currency, r);
  const before = new Map<string, number>();
  for (const p of prev) before.set(accountKey(p), (before.get(accountKey(p)) ?? 0) + tryOf(p));
  const now = new Map<string, number>();
  for (const c of cur) now.set(accountKey(c), (now.get(accountKey(c)) ?? 0) + tryOf(c));
  const excluded: Excluded = { newCount: 0, newTry: 0, closedCount: 0, closedTry: 0 };
  let curMatched = 0;
  let prevMatched = 0;
  let matched = 0;
  for (const [k, v] of now) {
    const p = before.get(k);
    if (p === undefined) {
      excluded.newCount++;
      excluded.newTry += v;
    } else {
      matched++;
      curMatched += v;
      prevMatched += p;
    }
  }
  for (const [k, v] of before) {
    if (!now.has(k)) {
      excluded.closedCount++;
      excluded.closedTry += v;
    }
  }
  if (matched === 0) return { kind: "none", excluded };
  const tryDiff = curMatched - prevMatched;
  return { kind: "diff", tryDiff, pct: prevMatched !== 0 ? (tryDiff / Math.abs(prevMatched)) * 100 : null, excluded };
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

/** "+1 yeni hesap (₺500.000), 1 kapanan hesap (₺120.000) değişime dahil değil", or null when nothing is excluded. */
export function formatExcluded(e: Excluded, display: Display, usdRate: number): string | null {
  const parts: string[] = [];
  if (e.newCount) parts.push(`+${e.newCount} yeni hesap (${formatMoney(convert(e.newTry, display, usdRate), display)})`);
  if (e.closedCount) parts.push(`${e.closedCount} kapanan hesap (${formatMoney(convert(e.closedTry, display, usdRate), display)})`);
  return parts.length ? `${parts.join(", ")} değişime dahil değil` : null;
}
