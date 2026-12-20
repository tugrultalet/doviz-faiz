export type Owner = "personal" | "company";
export type Currency = "TRY" | "USD" | "EUR" | "GOLD_GRAM";
export type Balance = { bank: string; owner: Owner; kind: string; currency: Currency; amount: number };
/** 1 birim = kaç TL */
export type Rates = { USD: number; EUR: number; GOLD_GRAM: number };
export type Totals = { tryTotal: number; byCurrency: Record<Currency, number> };

export function toTry(b: Balance, r: Rates): number {
  return b.currency === "TRY" ? b.amount : b.amount * r[b.currency];
}

const emptyTotals = (): Totals => ({ tryTotal: 0, byCurrency: { TRY: 0, USD: 0, EUR: 0, GOLD_GRAM: 0 } });

export function totals(
  bs: Balance[],
  r: Rates,
): { personal: Totals; company: Totals; all: Totals } {
  const out = { personal: emptyTotals(), company: emptyTotals(), all: emptyTotals() };
  for (const b of bs) {
    const v = toTry(b, r);
    for (const t of [out[b.owner], out.all]) {
      t.tryTotal += v;
      t.byCurrency[b.currency] += b.amount;
    }
  }
  return out;
}

export function accountKey(b: Pick<Balance, "bank" | "owner" | "kind" | "currency">): string {
  const n = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i").replace(/\s+/g, "");
  return [n(b.bank), b.owner, n(b.kind), b.currency].join("|");
}

/** Her hesap için (cur - prev); önceki ayda olmayan hesap tutarının kendisi, yalnız prev'de olan yok sayılır. */
export function diffAgainst(cur: Balance[], prev: Balance[]): Map<string, number> {
  const before = new Map(prev.map((p) => [accountKey(p), p.amount]));
  return new Map(cur.map((c) => [accountKey(c), c.amount - (before.get(accountKey(c)) ?? 0)]));
}
