// Dev-only fake deps (used with ?demo=1). Referenced only behind import.meta.env.DEV so production drops it.
import type { MatchedRow } from "@server/match";
import type { ParseResponse, UploadDeps } from "./runUploads";

export const DEMO_MARKER = "__servet_demo__";

const row = (o: Partial<MatchedRow>): MatchedRow => ({
  bank: "QNB",
  owner: "personal",
  kind: "Vadesiz",
  currency: "TRY",
  amount: 24108437.5,
  confidence: 0.95,
  key: "qnb|personal|vadesiz|TRY",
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
      return { file: path, rows: [row({ amount: 24108000, confidence: 0.6 }), row({ bank: "Garanti", kind: "Kredi kartı", amount: -8420.75, key: "garanti|personal|kredikarti|TRY" })] };
    }
    return { file: path, rows: [row({}), row({ bank: "Akbank", owner: "company", currency: "USD", amount: 15250, key: "akbank|company|vadesiz|USD" })] };
  },
  async remove() {},
};
