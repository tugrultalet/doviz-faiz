// Pure orchestration of the upload → parse → delete pipeline (no React, no browser globals).
import { matchRows, type MatchedRow } from "@server/match";

export type ParseResponse = { file: string; rows: MatchedRow[] } | { file: string; error: string };
export type UploadStatus = "waiting" | "uploading" | "reading" | "done" | "error";
export type FileLike = { name: string; type: string; size: number };
export type UploadDeps<F extends FileLike = FileLike> = {
  /** Uploads the file and returns its storage path. */
  upload(file: F): Promise<string>;
  parse(path: string): Promise<ParseResponse>;
  remove(path: string): Promise<void>;
};
export type PerFile = { name: string; rows: MatchedRow[]; error?: string };
export type RunOptions = {
  concurrency?: number;
  onStatus?: (index: number, status: UploadStatus, error?: string) => void;
};

export const MAX_BYTES = 10 * 1024 * 1024;
export const ALLOWED_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif"];

function message(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

/** Cross-file dedupe over the successful files, keeping server-matched account ids. */
export function mergeFiles(perFile: PerFile[]): MatchedRow[] {
  // Server-matched rows tell us which accounts already exist; keep that through the merge.
  const existing = new Map<string, { id: string; key: string; lastAmount: number | null }>();
  for (const f of perFile) {
    for (const r of f.rows) {
      if (r.accountId !== null && !existing.has(r.key)) {
        existing.set(r.key, { id: r.accountId, key: r.key, lastAmount: r.prevAmount });
      }
    }
  }
  return matchRows(
    perFile.filter((f) => !f.error).map((f) => ({ name: f.name, rows: f.rows })),
    [...existing.values()],
  );
}

export async function runUploads<F extends FileLike>(
  files: F[],
  deps: UploadDeps<F>,
  opts: RunOptions = {},
): Promise<{ perFile: PerFile[]; merged: MatchedRow[] }> {
  const limit = Math.max(1, opts.concurrency ?? 3);
  const report: NonNullable<RunOptions["onStatus"]> = (i, status, error) => {
    try {
      opts.onStatus?.(i, status, error);
    } catch (e) {
      console.error("onStatus failed", e); // a broken UI callback must never lose results
    }
  };
  const perFile: PerFile[] = files.map((f) => ({ name: f.name, rows: [] }));

  const fail = (i: number, error: string) => {
    perFile[i].error = error;
    report(i, "error", error);
  };

  async function processOne(i: number): Promise<void> {
    const f = files[i];
    if (f.size > MAX_BYTES) return fail(i, "Dosya çok büyük (en fazla 10 MB).");
    if (!ALLOWED_TYPES.includes(f.type)) return fail(i, "Desteklenmeyen dosya türü.");

    report(i, "uploading");
    let path: string;
    try {
      path = await deps.upload(f);
    } catch (e) {
      return fail(i, message(e, "Yükleme başarısız."));
    }
    try {
      report(i, "reading");
      const res = await deps.parse(path);
      const r = res as { rows?: unknown; error?: unknown } | null;
      if (r && typeof r.error === "string") return fail(i, r.error);
      if (!r || !Array.isArray(r.rows)) return fail(i, "Beklenmeyen sunucu yanıtı.");
      perFile[i].rows = r.rows as MatchedRow[];
      report(i, "done");
    } catch (e) {
      fail(i, message(e, "Dosya okunamadı."));
    } finally {
      // Statements must never linger in storage, whatever happened above.
      try {
        await deps.remove(path);
      } catch {
        // A failed cleanup must not change the result.
      }
    }
  }

  let next = 0;
  const worker = async () => {
    while (next < files.length) {
      const i = next++;
      try {
        await processOne(i);
      } catch (e) {
        fail(i, message(e, "Beklenmeyen hata."));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, files.length) }, worker));

  const merged = mergeFiles(perFile);
  return { perFile, merged };
}
