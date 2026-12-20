import type { Currency, Owner } from "./domain.js";

export type ParsedRow = {
  bank: string;
  owner: Owner | null;
  kind: string;
  currency: Currency;
  amount: number;
  confidence: number;
};

export class NotAStatementError extends Error {
  constructor(message = "Bu dosyada banka bakiyesi bulunamadı.") {
    super(message);
    this.name = "NotAStatementError";
  }
}

const CURRENCIES: Currency[] = ["TRY", "USD", "EUR", "GOLD_GRAM"];
const IMAGE_MIMES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const MODEL = "claude-sonnet-5-5";

/** Turkish ("24.108.437,50") and English ("24,108,437.50") number text → number, or null. */
export function parseAmount(s: string): number | null {
  let t = s.trim();
  if (!t) return null;
  let neg = false;
  if (/^\(.*\)$/.test(t)) {
    neg = true;
    t = t.slice(1, -1);
  }
  t = t.replace(/TL|TRY|USD|EUR|[$€₺]|\s/gi, "");
  if (t.startsWith("-") || t.startsWith("−")) {
    neg = true;
    t = t.slice(1);
  } else if (t.endsWith("-") || t.endsWith("−")) {
    neg = true;
    t = t.slice(0, -1);
  }
  if (t.startsWith("+")) t = t.slice(1);
  if (!/^\d[\d.,]*$/.test(t)) return null;

  let norm: string;
  const seps: string[] = t.match(/[.,]/g) ?? [];
  if (seps.length === 0) {
    norm = t;
  } else if (seps.includes(".") && seps.includes(",")) {
    // last separator is the decimal one; the other must group the integer part in 3s
    const dec = t.lastIndexOf(".") > t.lastIndexOf(",") ? "." : ",";
    const grp = dec === "." ? "," : ".";
    const re = new RegExp(`^\\d{1,3}(?:\\${grp}\\d{3})+\\${dec}\\d+$`);
    if (!re.test(t)) return null;
    norm = t.split(grp).join("").replace(dec, ".");
  } else {
    const sep = seps[0] as string;
    if (seps.length > 1) {
      // repeated identical separator: strict thousands groups only
      if (!new RegExp(`^\\d{1,3}(?:\\${sep}\\d{3})+$`).test(t)) return null;
      norm = t.split(sep).join("");
    } else {
      const [head, tail] = t.split(sep);
      const thousands = tail.length === 3 && /^[1-9]\d{0,2}$/.test(head);
      norm = thousands ? head + tail : `${head}.${tail}`;
    }
  }
  const n = Number(norm);
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

export function validateRows(raw: unknown): ParsedRow[] {
  if (!Array.isArray(raw)) return [];
  const out: ParsedRow[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const bank = typeof o.bank === "string" ? o.bank.trim() : "";
    const kind = typeof o.kind === "string" ? o.kind.trim() : "";
    if (!bank || !kind) continue;
    if (!CURRENCIES.includes(o.currency as Currency)) continue;
    const amount =
      typeof o.amount === "number" ? o.amount : typeof o.amount === "string" ? parseAmount(o.amount) : null;
    if (amount === null || !Number.isFinite(amount)) continue;
    const owner: Owner | null = o.owner === "personal" || o.owner === "company" ? o.owner : null;
    const c = typeof o.confidence === "number" && !Number.isNaN(o.confidence) ? o.confidence : 0.5;
    out.push({ bank, owner, kind, currency: o.currency as Currency, amount, confidence: Math.min(1, Math.max(0, c)) });
  }
  return out;
}

const SYSTEM = `You read Turkish bank, wallet and investment statements (PDF or app screenshots) and report account balances by calling the report_balances tool.
Rules:
- Extract every account balance visible in the file: one row per account and currency.
- owner: "company" if the account holder is a company (Ltd, A.Ş., Capital, etc.), "personal" if it is a person's name, null if unsure.
- Do not convert currencies. Do not invent rows.
- amount is a number in the account's own currency, with a minus sign if the balance is negative (debt, overdraft, credit card).
- For gold, report grams with currency GOLD_GRAM.
- Give confidence below 0.85 to any value that is blurry, cropped or inferred.
- If the file is not a bank, wallet or investment statement or app screenshot, return an empty rows array.`;

const TOOL = {
  name: "report_balances",
  description: "Report the account balances found in the file.",
  input_schema: {
    type: "object",
    properties: {
      rows: {
        type: "array",
        items: {
          type: "object",
          properties: {
            bank: { type: "string" },
            owner: { type: ["string", "null"], enum: ["personal", "company", null] },
            kind: { type: "string" },
            currency: { type: "string", enum: CURRENCIES },
            amount: { type: "number" },
            confidence: { type: "number" },
          },
          required: ["bank", "owner", "kind", "currency", "amount", "confidence"],
        },
      },
    },
    required: ["rows"],
  },
};

export async function parseStatement(
  file: { name: string; mime: string; data: Uint8Array },
  apiKey: string,
  opts: { timeoutMs?: number } = {},
): Promise<ParsedRow[]> {
  const isPdf = file.mime === "application/pdf";
  if (!isPdf && !IMAGE_MIMES.includes(file.mime)) throw new NotAStatementError();
  const source = { type: "base64", media_type: file.mime, data: Buffer.from(file.data).toString("base64") };
  const block = isPdf ? { type: "document", source } : { type: "image", source };

  let res: Response;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
    signal: AbortSignal.timeout(opts.timeoutMs ?? 20000),
    method: "POST",
    headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 4096,
      system: SYSTEM,
      tools: [TOOL],
      tool_choice: { type: "tool", name: "report_balances" },
      messages: [
        {
          role: "user",
          content: [
            block,
            { type: "text", text: `Extract all account balances from this file (${file.name}) and call report_balances.` },
          ],
        },
      ],
    }),
    });
  } catch (err) {
    // The key is only in headers; never pass the original error text on.
    if (err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")) throw new Error("Claude API zaman aşımı");
    throw new Error("Claude API bağlantı hatası");
  }
  if (!res.ok) {
    let detail = "";
    try {
      const j = (await res.json()) as { error?: { message?: unknown } };
      if (typeof j?.error?.message === "string") detail = `: ${j.error.message}`;
    } catch {
      /* non-JSON body */
    }
    throw new Error(`Claude API ${res.status}${detail}`);
  }
  const j = (await res.json()) as { content?: { type: string; input?: { rows?: unknown } }[] };
  const tu = j.content?.find((c) => c.type === "tool_use");
  const rows = validateRows(tu?.input?.rows);
  if (!rows.length) throw new NotAStatementError();
  return rows;
}
