// Dev-only fake deps (used with ?demo=1). Referenced only behind import.meta.env.DEV so production drops it.
import type { MatchedRow } from "@server/match";
import type { ParseResponse, UploadDeps } from "./runUploads";
import type { DashboardDeps } from "./dashboardModel";

export const DEMO_MARKER = "__servet_demo__";

const row = (o: Partial<MatchedRow>): MatchedRow => ({
  bank: "Örnek Banka A",
  owner: "personal",
  kind: "Vadesiz",
  currency: "TRY",
  amount: 1234567.5,
  confidence: 0.95,
  key: "orneka|personal|vadesiz|TRY",
  accountId: null,
  prevAmount: null,
  conflict: false,
  sourceFiles: [],
  ...o,
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const demoDeps: UploadDeps<File> = {
  async upload(file) {
    await wait(700);
    return `${DEMO_MARKER}/${file.name}`;
  },
  async parse(path): Promise<ParseResponse> {
    await wait(1400);
    if (path.includes("foto")) return { file: path, error: "Bu dosyada banka bakiyesi bulunamadı." };
    if (path.includes("ekran")) {
      return {
        file: path,
        rows: [
          row({ amount: 1230000, confidence: 0.6, accountId: "demo-1", prevAmount: 1180000, conflict: true, sourceFiles: ["banka-a.pdf", "ekran.png"] }),
          row({ bank: "Örnek Banka C", kind: "Kredi kartı", amount: -8420.75, key: "ornekc|personal|kredikarti|TRY", accountId: "demo-2", prevAmount: -9100 }),
          row({ bank: "Örnek Cüzdan", owner: null, kind: "Cüzdan", amount: 5400, confidence: 0.7, key: "ornekcuzdan|unknown|cuzdan|TRY", accountId: null }),
        ],
      };
    }
    return { file: path, rows: [row({}), row({ bank: "Örnek Banka B", owner: "company", currency: "USD", amount: 15250, key: "ornekb|company|vadesiz|USD", accountId: "demo-3", prevAmount: 15250 })] };
  },
  async remove() {},
};

export async function demoSave(payload: { rows: unknown[] }): Promise<{ saved: number }> {
  await wait(600);
  return { saved: payload.rows.length };
}

const bal = (bank: string, owner: "personal" | "company", kind: string, currency: "TRY" | "USD" | "EUR" | "GOLD_GRAM", amount: number, i: number) => ({
  bank, owner, kind, currency, amount, accountId: `demo-acc-${i}`, confidence: 0.9,
});

/** Fake overview. Month 2000-01 is empty and 1999-01 fails, so the empty and error states can be shown. */
export const demoDashboardDeps: DashboardDeps = {
  async overview(month) {
    await wait(500);
    if (month === "1999-01") throw new Error("Bakiyeler alınamadı, tekrar dene.");
    if (month === "2000-01") return { balances: [], previous: [] };
    const cur = [
      bal("Örnek Banka A", "personal", "Vadesiz", "TRY", 1_240_000, 1),
      bal("Örnek Banka A", "personal", "Vadeli", "USD", 125_000, 2),
      bal("Örnek Banka C", "personal", "Vadesiz", "EUR", 8_400, 3),
      bal("Örnek Banka C", "personal", "Kredi kartı", "TRY", -186_420.75, 4),
      bal("Örnek Banka B", "personal", "Altın hesabı", "GOLD_GRAM", 24.5, 5),
      bal("Örnek Banka B", "company", "Vadesiz", "USD", 42_000, 6),
      bal("Örnek Banka D", "company", "Vadesiz", "TRY", 1_960_000, 7),
      bal("Örnek Banka D", "company", "Vadeli", "EUR", 15_000, 8),
    ];
    const previous = [
      { bank: "Örnek Banka A", owner: "personal" as const, kind: "Vadesiz", currency: "TRY" as const, amount: 1_100_000 },
      { bank: "Örnek Banka A", owner: "personal" as const, kind: "Vadeli", currency: "USD" as const, amount: 118_000 },
      { bank: "Örnek Banka C", owner: "personal" as const, kind: "Vadesiz", currency: "EUR" as const, amount: 8_000 },
      { bank: "Örnek Banka C", owner: "personal" as const, kind: "Kredi kartı", currency: "TRY" as const, amount: -52_000 },
      { bank: "Örnek Banka B", owner: "personal" as const, kind: "Altın hesabı", currency: "GOLD_GRAM" as const, amount: 20 },
      { bank: "Örnek Banka D", owner: "company" as const, kind: "Vadesiz", currency: "TRY" as const, amount: 1_700_000 },
      { bank: "Örnek Banka D", owner: "company" as const, kind: "Vadeli", currency: "EUR" as const, amount: 15_000 },
      { bank: "Örnek Banka B", owner: "company" as const, kind: "Vadesiz", currency: "USD" as const, amount: 40_000 },
    ];
    return { balances: cur, previous };
  },
  async rates() {
    await wait(300);
    return {
      fx: { usd: [{ date: "2025-12-18", value: 42.9 }, { date: "2025-12-19", value: 43.12 }], eur: [{ date: "2025-12-19", value: 50.45 }] },
      gold: { points: [{ date: "2025-11", tlGram: 5480 }, { date: "2025-12", tlGram: 5650 }] },
    };
  },
};
