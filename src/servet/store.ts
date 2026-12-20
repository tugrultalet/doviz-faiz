import { accountKey, type Balance, type Currency, type Owner } from "./domain.js";

export type SnapshotInput = {
  accountId: string | null;
  bank: string;
  owner: Owner;
  kind: string;
  currency: Currency;
  amount: number;
  confidence: number;
};
export type OverviewBalance = Balance & { accountId: string; confidence: number };

export interface ServetStore {
  listAccounts(userId: string): Promise<{ id: string; key: string; lastAmount: number | null }[]>;
  readFile(path: string): Promise<{ name: string; mime: string; data: Uint8Array }>;
  deleteFile(path: string): Promise<void>;
  upsertSnapshots(userId: string, month: string, rows: SnapshotInput[]): Promise<number>;
  overview(userId: string, month: string): Promise<{ balances: OverviewBalance[]; previous: Balance[] }>;
}

/** An error whose message is meant for the user as is (Turkish); other errors are replaced by a generic one. */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserFacingError";
  }
}

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const TOO_BIG = "Dosya çok büyük (en fazla 10 MB).";
const REQUEST_TIMEOUT_MS = 10000;

const monthStart = (month: string) => `${month}-01`;

type SnapshotRow = {
  account_id: string;
  month: string;
  amount: number | string;
  confidence: number | string | null;
  accounts: { bank: string; owner: Owner; kind: string; currency: Currency } | null;
};

/** Supabase REST/Storage access with the service-role key; every PostgREST query is scoped to one user_id. */
export function supabaseStore(url: string, serviceKey: string): ServetStore {
  const base = url.replace(/\/+$/, "");
  const headers = (extra: Record<string, string> = {}) => ({
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    ...extra,
  });

  async function call(what: string, input: string, init: RequestInit = {}): Promise<Response> {
    const res = await fetch(input, {
      ...init,
      headers: headers(init.headers as Record<string, string>),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      // Never echo the request (it carries the key); the status and Supabase's own message are enough.
      let detail = "";
      try {
        const j = (await res.json()) as { message?: unknown };
        if (typeof j?.message === "string") detail = `: ${j.message.split(serviceKey).join("***")}`;
      } catch {
        /* non-JSON body */
      }
      throw new Error(`Supabase ${what} ${res.status}${detail}`);
    }
    return res;
  }

  const rest = (what: string, path: string, init?: RequestInit) => call(what, `${base}/rest/v1/${path}`, init);
  const uid = (userId: string) => `user_id=eq.${encodeURIComponent(userId)}`;
  const objectUrl = (path: string) => `${base}/storage/v1/object/statements/${path.split("/").map(encodeURIComponent).join("/")}`;

  async function snapshotsOf(userId: string, month: string): Promise<SnapshotRow[]> {
    const res = await rest(
      "snapshots",
      `balance_snapshots?${uid(userId)}&month=eq.${month}&select=account_id,month,amount,confidence,accounts(bank,owner,kind,currency)`,
    );
    return (await res.json()) as SnapshotRow[];
  }

  return {
    async listAccounts(userId) {
      const [accRes, snapRes] = await Promise.all([
        rest("accounts", `accounts?${uid(userId)}&select=id,key`),
        rest("snapshots", `balance_snapshots?${uid(userId)}&select=account_id,amount&order=month.desc`),
      ]);
      const accounts = (await accRes.json()) as { id: string; key: string }[];
      const latest = new Map<string, number>();
      for (const s of (await snapRes.json()) as { account_id: string; amount: number | string }[]) {
        if (!latest.has(s.account_id)) latest.set(s.account_id, Number(s.amount));
      }
      return accounts.map((a) => ({ id: a.id, key: a.key, lastAmount: latest.get(a.id) ?? null }));
    },

    async readFile(path) {
      const res = await call("storage read", objectUrl(path));
      if (Number(res.headers.get("content-length")) > MAX_FILE_BYTES) throw new UserFacingError(TOO_BIG);
      const mime = (res.headers.get("content-type") ?? "application/octet-stream").split(";")[0]!.trim();
      const data = new Uint8Array(await res.arrayBuffer());
      if (data.byteLength > MAX_FILE_BYTES) throw new UserFacingError(TOO_BIG);
      return { name: path.split("/").pop() ?? path, mime, data };
    },

    async deleteFile(path) {
      await call("storage delete", objectUrl(path), { method: "DELETE" });
    },

    async upsertSnapshots(userId, month, rows) {
      const monthDate = monthStart(month);
      // Existing account ids must belong to this user (the service key bypasses RLS).
      const mine = new Set(
        ((await (await rest("accounts", `accounts?${uid(userId)}&select=id`)).json()) as { id: string }[]).map((a) => a.id),
      );
      for (const r of rows) {
        if (r.accountId && !mine.has(r.accountId)) throw new Error("Bilinmeyen hesap.");
      }

      const fresh = rows.filter((r) => !r.accountId);
      const created = new Map<string, string>();
      if (fresh.length) {
        const byKey = new Map(
          fresh.map((r) => {
            const key = accountKey(r);
            return [key, { user_id: userId, bank: r.bank, owner: r.owner, kind: r.kind, currency: r.currency, key }];
          }),
        );
        const res = await rest("accounts upsert", "accounts?on_conflict=user_id,key", {
          method: "POST",
          headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=representation" },
          body: JSON.stringify([...byKey.values()]),
        });
        for (const a of (await res.json()) as { id: string; key: string }[]) created.set(a.key, a.id);
      }

      // One row per account: PostgREST rejects a batch that touches the same row twice; the last one wins.
      const snaps = new Map<string, object>();
      for (const r of rows) {
        const accountId = r.accountId ?? created.get(accountKey(r));
        if (!accountId) throw new Error("Hesap oluşturulamadı.");
        snaps.set(accountId, { user_id: userId, account_id: accountId, month: monthDate, amount: r.amount, confidence: r.confidence });
      }
      await rest("snapshots upsert", "balance_snapshots?on_conflict=account_id,month", {
        method: "POST",
        headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify([...snaps.values()]),
      });
      return snaps.size;
    },

    async overview(userId, month) {
      const toBalance = (s: SnapshotRow) =>
        s.accounts && { bank: s.accounts.bank, owner: s.accounts.owner, kind: s.accounts.kind, currency: s.accounts.currency, amount: Number(s.amount) };
      const balances: OverviewBalance[] = [];
      for (const s of await snapshotsOf(userId, monthStart(month))) {
        const b = toBalance(s);
        if (b) balances.push({ ...b, accountId: s.account_id, confidence: Number(s.confidence ?? 0.5) });
      }

      const prevRes = await rest(
        "previous month",
        `balance_snapshots?${uid(userId)}&month=lt.${monthStart(month)}&select=month&order=month.desc&limit=1`,
      );
      const prev = ((await prevRes.json()) as { month: string }[])[0];
      const previous: Balance[] = [];
      if (prev) {
        for (const s of await snapshotsOf(userId, prev.month)) {
          const b = toBalance(s);
          if (b) previous.push(b);
        }
      }
      return { balances, previous };
    },
  };
}
