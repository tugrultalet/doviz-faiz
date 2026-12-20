import type { Hono } from "hono";
import type { Currency } from "./domain.js";
import { matchRows } from "./match.js";
import { NotAStatementError, parseStatement } from "./parse.js";
import { UserFacingError, type ServetStore, type SnapshotInput } from "./store.js";

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const CURRENCIES: Currency[] = ["TRY", "USD", "EUR", "GOLD_GRAM"];
const MAX_ROWS = 500;
const DEFAULT_PARSE_TIMEOUT_MS = 20000;

function parseTimeoutMs(): number {
  const n = Number(process.env.SERVET_PARSE_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_PARSE_TIMEOUT_MS;
}

/** Storage path must be <userId>/<file> with no traversal tricks. */
function validPath(path: unknown, userId: string): path is string {
  if (typeof path !== "string" || path.length > 300) return false;
  if (!path.startsWith(`${userId}/`) || path.length === userId.length + 1) return false;
  if (path.startsWith("/") || path.includes("\\") || path.includes("//")) return false;
  if (/[\u0000-\u001f\u007f]/.test(path)) return false;
  // Every segment (the file name included) must be non-blank and not a dot segment.
  return !path.split("/").some((s) => s.trim() === "" || s === ".." || s === ".");
}

function parseRows(raw: unknown): SnapshotInput[] | string {
  if (!Array.isArray(raw) || raw.length === 0) return "Kaydedilecek satır yok.";
  if (raw.length > MAX_ROWS) return `En fazla ${MAX_ROWS} satır kaydedilebilir.`;
  const out: SnapshotInput[] = [];
  for (const [i, r] of raw.entries()) {
    const n = i + 1;
    const o = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
    if (o.owner !== "personal" && o.owner !== "company") return `${n}. satır: şahıs/şirket seçilmemiş.`;
    if (!CURRENCIES.includes(o.currency as Currency)) return `${n}. satır: geçersiz para birimi.`;
    if (typeof o.amount !== "number" || !Number.isFinite(o.amount)) return `${n}. satır: geçersiz tutar.`;
    const bank = typeof o.bank === "string" ? o.bank.trim() : "";
    const kind = typeof o.kind === "string" ? o.kind.trim() : "";
    if (!bank || !kind) return `${n}. satır: banka veya hesap türü eksik.`;
    if (o.accountId !== null && o.accountId !== undefined && typeof o.accountId !== "string") return `${n}. satır: geçersiz hesap.`;
    const c = typeof o.confidence === "number" && o.confidence >= 0 && o.confidence <= 1 ? o.confidence : 0.5;
    out.push({
      accountId: (o.accountId as string | null | undefined) || null,
      bank, owner: o.owner, kind, currency: o.currency as Currency, amount: o.amount, confidence: c,
    });
  }
  return out;
}

/** Data routes of the Servet API; the caller mounts requireUser on /api/servet/* first. */
export function registerServetRoutes(app: Hono, opts: { store: ServetStore; anthropicKey: string }) {
  const { store, anthropicKey } = opts;

  app.post("/api/servet/parse", async (c) => {
    const userId = c.get("userId");
    const body = (await c.req.json().catch(() => null)) as { path?: unknown } | null;
    const path = body?.path;
    if (!validPath(path, userId)) return c.json({ error: "Geçersiz dosya yolu." }, 400);
    let file = path.split("/").pop() ?? path;
    try {
      const f = await store.readFile(path);
      file = f.name;
      const rows = await parseStatement(f, anthropicKey, { timeoutMs: parseTimeoutMs() });
      const matched = matchRows([{ name: f.name, rows }], await store.listAccounts(userId));
      return c.json({ file, rows: matched });
    } catch (err) {
      if (err instanceof NotAStatementError || err instanceof UserFacingError) return c.json({ file, error: err.message });
      console.error("servet parse failed:", err instanceof Error ? err.message : "bilinmeyen hata");
      return c.json({ file, error: "Dosya okunamadı." });
    } finally {
      try {
        await store.deleteFile(path);
      } catch (err) {
        console.error("servet file delete failed:", err instanceof Error ? err.message : "bilinmeyen hata");
      }
    }
  });

  app.get("/api/servet/overview", async (c) => {
    const month = c.req.query("month") ?? new Date().toISOString().slice(0, 7);
    if (!MONTH.test(month)) return c.json({ error: "Geçersiz ay." }, 400);
    try {
      return c.json(await store.overview(c.get("userId"), month));
    } catch (err) {
      console.error("servet overview failed:", err instanceof Error ? err.message : "bilinmeyen hata");
      return c.json({ error: "Veriler alınamadı." }, 502);
    }
  });

  app.post("/api/servet/snapshots", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { month?: unknown; rows?: unknown } | null;
    if (typeof body?.month !== "string" || !MONTH.test(body.month)) return c.json({ error: "Geçersiz ay." }, 400);
    const rows = parseRows(body.rows);
    if (typeof rows === "string") return c.json({ error: rows }, 400);
    try {
      return c.json({ saved: await store.upsertSnapshots(c.get("userId"), body.month, rows) });
    } catch (err) {
      console.error("servet snapshots failed:", err instanceof Error ? err.message : "bilinmeyen hata");
      return c.json({ error: "Kayıt yapılamadı." }, 502);
    }
  });
}
