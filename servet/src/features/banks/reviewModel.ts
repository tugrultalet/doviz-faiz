// Pure review logic (no React, no browser globals) so it can be tested from the root vitest.
import { parseAmount } from "@server/amount";
import type { Currency, Owner } from "@server/domain";
import type { MatchedRow } from "@server/match";

export type SnapshotInput = {
  accountId: string | null;
  bank: string;
  owner: Owner;
  kind: string;
  currency: Currency;
  amount: number;
  confidence: number;
};

export type ReviewRow = MatchedRow & {
  id: string;
  excluded: boolean;
  /** Chosen owner; starts as the row's own owner (null = not chosen yet). */
  ownerChoice: Owner | null;
  /** What the amount input shows. */
  amountText: string;
  /** The text the input started with; differs from amountText once the user edits. */
  initialText: string;
};

export type Groups = { unassigned: ReviewRow[]; personal: ReviewRow[]; company: ReviewRow[] };

export const SYMBOL: Record<Currency, string> = { TRY: "₺", USD: "$", EUR: "€", GOLD_GRAM: "g" };
const num = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });

/** tr-TR number text, up to 2 decimals, leading minus. */
function plain(n: number): string {
  const t = num.format(Math.abs(n));
  return n < 0 && t !== "0" ? `-${t}` : t;
}

export function formatAmount(amount: number, currency: Currency): string {
  const t = num.format(Math.abs(amount));
  const sign = amount < 0 && t !== "0" ? "-" : "";
  return currency === "GOLD_GRAM" ? `${sign}${t} g` : `${sign}${SYMBOL[currency]}${t}`;
}

export function initReview(rows: MatchedRow[]): ReviewRow[] {
  return rows.map((r) => {
    const text = plain(r.amount);
    return { ...r, id: r.key, excluded: false, ownerChoice: r.owner, amountText: text, initialText: text };
  });
}

export function groupByOwner(rows: ReviewRow[]): Groups {
  const out: Groups = { unassigned: [], personal: [], company: [] };
  for (const r of rows) {
    if (r.ownerChoice === "personal") out.personal.push(r);
    else if (r.ownerChoice === "company") out.company.push(r);
    else out.unassigned.push(r);
  }
  return out;
}

export function parseEditedAmount(text: string): number | null {
  return parseAmount(text);
}

const isEdited = (r: ReviewRow) => r.amountText !== r.initialText;

/** The row's current amount: the original (full precision) until the user edits it. */
export function rowAmount(r: ReviewRow): number | null {
  return isEdited(r) ? parseEditedAmount(r.amountText) : r.amount;
}

export function canConfirm(rows: ReviewRow[]): { ok: boolean; reason?: string } {
  const inc = rows.filter((r) => !r.excluded);
  if (inc.length === 0) return { ok: false, reason: "Onaylanacak satır yok." };
  if (inc.some((r) => r.ownerChoice === null)) return { ok: false, reason: "Sahibi seçilmemiş hesap var." };
  if (inc.some((r) => rowAmount(r) === null)) return { ok: false, reason: "Geçersiz tutar var." };
  return { ok: true };
}

export function toSnapshotInputs(rows: ReviewRow[]): SnapshotInput[] {
  return rows
    .filter((r) => !r.excluded)
    .map((r) => {
      const amount = rowAmount(r);
      if (r.ownerChoice === null) throw new Error("Sahibi seçilmemiş hesap var.");
      if (amount === null) throw new Error("Geçersiz tutar var.");
      return {
        // A chosen owner changes the account key, so only rows that kept their own owner keep their account.
        accountId: r.owner === r.ownerChoice ? r.accountId : null,
        bank: r.bank,
        owner: r.ownerChoice,
        kind: r.kind,
        currency: r.currency,
        amount,
        confidence: isEdited(r) ? 1 : r.confidence,
      };
    });
}

export type DiffTone = "up" | "down" | "flat" | "new";

export function diffLabel(row: ReviewRow): { text: string; tone: DiffTone } {
  if (row.prevAmount === null) return { text: "yeni", tone: "new" };
  const cur = rowAmount(row);
  if (cur === null) return { text: "—", tone: "flat" };
  const d = Math.round((cur - row.prevAmount) * 100) / 100;
  if (d === 0) return { text: "—", tone: "flat" };
  return d > 0
    ? { text: `+${formatAmount(d, row.currency)}`, tone: "up" }
    : { text: formatAmount(d, row.currency), tone: "down" };
}
