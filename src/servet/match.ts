import { accountKey, type Owner } from "./domain.js";
import type { ParsedRow } from "./parse.js";

export type MatchedRow = ParsedRow & {
  key: string;
  accountId: string | null;
  prevAmount: number | null;
  conflict: boolean;
  sourceFiles: string[];
};

type Existing = { id: string; key: string; lastAmount: number | null };

/** owner null → key'de "unknown" segmenti; mevcut şahıs/şirket hesabıyla asla eşleşmez. */
function keyOf(r: ParsedRow): string {
  return accountKey({ ...r, owner: (r.owner ?? "unknown") as Owner });
}

/** A row that already went through matchRows (server fold) carries its own conflict flag; keep it on a second pass. */
function incomingConflict(r: ParsedRow): boolean {
  return (r as Partial<MatchedRow>).conflict === true;
}

export function matchRows(
  files: { name: string; rows: ParsedRow[] }[],
  existing: Existing[],
): MatchedRow[] {
  const known = new Map(existing.map((e) => [e.key, e]));
  const groups = new Map<string, { best: ParsedRow; amounts: number[]; files: string[]; conflict: boolean }>();

  for (const f of files) {
    for (const r of f.rows) {
      const key = keyOf(r);
      const g = groups.get(key);
      if (!g) {
        groups.set(key, { best: r, amounts: [r.amount], files: [f.name], conflict: incomingConflict(r) });
        continue;
      }
      g.conflict ||= incomingConflict(r);
      if (r.confidence > g.best.confidence) g.best = r;
      g.amounts.push(r.amount);
      if (!g.files.includes(f.name)) g.files.push(f.name);
    }
  }

  return [...groups].map(([key, g]) => {
    const hit = known.get(key);
    return {
      ...g.best,
      key,
      accountId: hit ? hit.id : null,
      prevAmount: hit ? hit.lastAmount : null,
      conflict: g.conflict || Math.max(...g.amounts) - Math.min(...g.amounts) > 0.005,
      sourceFiles: g.files,
    };
  });
}
