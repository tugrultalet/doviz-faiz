import { useEffect, useId, useMemo, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { Panel } from "@/components/Panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { Currency, Owner } from "@server/domain";
import type { MatchedRow } from "@server/match";
import {
  canConfirm,
  diffLabel,
  formatAmount,
  groupByOwner,
  initReview,
  rowAmount,
  SYMBOL,
  toSnapshotInputs,
  type DiffTone,
  type ReviewRow,
  type SnapshotInput,
} from "./reviewModel";

export type ReviewTableProps = {
  rows: MatchedRow[];
  month: string;
  save(payload: { month: string; rows: SnapshotInput[] }): Promise<{ saved: number }>;
  onSaved(saved: number): void;
  onCancel(): void;
};

const TONE: Record<DiffTone, string> = {
  up: "text-good",
  down: "text-bad",
  flat: "text-muted-foreground",
  new: "text-muted-foreground",
};
const GOOD_CONFIDENCE = 0.85;
const COLS = 6;

/** New rows from a re-merge are added; rows already on screen keep the user's edits. */
function sync(prev: ReviewRow[], next: MatchedRow[]): ReviewRow[] {
  const old = new Map(prev.map((r) => [r.id, r]));
  return initReview(next).map((r) => {
    const o = old.get(r.id);
    return o && o.initialText === r.initialText ? { ...r, excluded: o.excluded, ownerChoice: o.ownerChoice, amountText: o.amountText } : r;
  });
}

function subtotals(rows: ReviewRow[]): { currency: Currency; total: number }[] {
  const sums = new Map<Currency, number>();
  for (const r of rows) {
    const amount = r.excluded ? null : rowAmount(r);
    if (amount !== null) sums.set(r.currency, (sums.get(r.currency) ?? 0) + amount);
  }
  return [...sums].map(([currency, total]) => ({ currency, total }));
}

function ConfidenceChips({ row }: { row: ReviewRow }) {
  const good = row.confidence >= GOOD_CONFIDENCE;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge
        variant="outline"
        className={cn(
          "rounded-full border-transparent",
          good ? "bg-primary/15 text-good" : "bg-[rgba(210,153,34,.18)] text-[#e3b341]",
        )}
      >
        %{Math.round(row.confidence * 100)}
      </Badge>
      {row.conflict && (
        <Badge
          variant="outline"
          className="rounded-full border-transparent bg-[rgba(210,153,34,.18)] text-[#e3b341]"
          title={`Dosyalar çelişiyor: ${row.sourceFiles.join(", ")}`}
        >
          <TriangleAlert aria-hidden /> Çelişki
        </Badge>
      )}
    </span>
  );
}

type RowProps = {
  row: ReviewRow;
  onChange(patch: Partial<Pick<ReviewRow, "excluded" | "ownerChoice" | "amountText">>): void;
};

function Row({ row, onChange }: RowProps) {
  const label = `${row.bank} ${row.kind} ${row.currency}`;
  const diff = diffLabel(row);
  const low = row.confidence < GOOD_CONFIDENCE;
  const invalid = !row.excluded && canConfirm([row]).reason === "Geçersiz tutar var.";
  return (
    <TableRow className={cn(low && "bg-[rgba(210,153,34,.12)] hover:bg-[rgba(210,153,34,.16)]", row.excluded && "opacity-40")}>
      <TableCell className="px-2 py-1.5">
        <div className="font-semibold">{row.bank}</div>
        <div className="text-[11px] text-muted-foreground">
          {row.kind} · {row.currency === "GOLD_GRAM" ? "Altın (gram)" : row.currency}
        </div>
      </TableCell>
      <TableCell className="px-2 py-1.5">
        {row.owner === null ? (
          <select
            aria-label={`${label} sahibi`}
            value={row.ownerChoice ?? ""}
            disabled={row.excluded}
            onChange={(e) => onChange({ ownerChoice: (e.target.value || null) as Owner | null })}
            className="h-7 rounded-md border border-input bg-card px-1.5 text-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
          >
            <option value="">Seç…</option>
            <option value="personal">Şahıs</option>
            <option value="company">Şirket</option>
          </select>
        ) : (
          <span className="text-xs text-muted-foreground">{row.owner === "personal" ? "Şahıs" : "Şirket"}</span>
        )}
      </TableCell>
      <TableCell className="px-2 py-1.5 text-right">
        <div className="inline-flex items-center justify-end gap-1">
          <Input
            aria-label={`${label} bakiye`}
            aria-invalid={invalid || undefined}
            inputMode="decimal"
            value={row.amountText}
            disabled={row.excluded}
            onChange={(e) => onChange({ amountText: e.target.value })}
            className={cn(
              "h-7 w-[132px] text-right tabular-nums",
              row.amount < 0 && "text-bad",
              invalid && "border-destructive",
            )}
          />
          <span className="w-4 text-left text-xs text-muted-foreground">
            {SYMBOL[row.currency]}
          </span>
        </div>
      </TableCell>
      <TableCell className={cn("px-2 py-1.5 text-right tabular-nums", TONE[diff.tone])}>{diff.text}</TableCell>
      <TableCell className="px-2 py-1.5">
        <ConfidenceChips row={row} />
      </TableCell>
      <TableCell className="px-2 py-1.5 text-right">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-pressed={row.excluded}
          aria-label={`${label} ${row.excluded ? "dahil et" : "hariç tut"}`}
          onClick={() => onChange({ excluded: !row.excluded })}
        >
          {row.excluded ? "Dahil et" : "Hariç"}
        </Button>
      </TableCell>
    </TableRow>
  );
}

function Group({
  title,
  rows,
  showTotals,
  onChange,
}: {
  title: string;
  rows: ReviewRow[];
  showTotals: boolean;
  onChange: (id: string, patch: Parameters<RowProps["onChange"]>[0]) => void;
}) {
  if (rows.length === 0) return null;
  const totals = showTotals ? subtotals(rows) : [];
  return (
    <>
      <TableRow className="bg-secondary hover:bg-secondary">
        <TableCell colSpan={COLS} className="px-2 py-1.5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em]">{title}</span>
            <span className="text-[11px] text-muted-foreground">{rows.length} hesap</span>
            {totals.length > 0 && (
              <span className="ml-auto flex flex-wrap gap-x-3 text-xs tabular-nums" aria-label={`${title} toplamları`}>
                {totals.map((t) => (
                  <span key={t.currency} className={t.total < 0 ? "text-bad" : undefined}>
                    {formatAmount(t.total, t.currency)}
                  </span>
                ))}
              </span>
            )}
          </div>
        </TableCell>
      </TableRow>
      {rows.map((r) => (
        <Row key={r.id} row={r} onChange={(p) => onChange(r.id, p)} />
      ))}
    </>
  );
}

export function ReviewTable({ rows, month: initialMonth, save, onSaved, onCancel }: ReviewTableProps) {
  const [items, setItems] = useState<ReviewRow[]>(() => initReview(rows));
  const [month, setMonth] = useState(initialMonth);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const monthId = useId();

  useEffect(() => setItems((prev) => sync(prev, rows)), [rows]);

  const groups = useMemo(() => groupByOwner(items), [items]);
  const check = useMemo(() => canConfirm(items), [items]);
  const monthOk = /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
  const blocked = !check.ok || !monthOk || saving;

  const patch = (id: string, p: Parameters<RowProps["onChange"]>[0]) => {
    setError(null);
    setItems((cur) => cur.map((r) => (r.id === id ? { ...r, ...p } : r)));
  };

  const confirm = async () => {
    if (blocked) return;
    setSaving(true);
    setError(null);
    try {
      const res = await save({ month, rows: toSnapshotInputs(items) });
      onSaved(res.saved);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Kaydedilemedi, tekrar dene.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Panel title="Okunan hesapları onayla">
      <div className="mb-3 flex items-center gap-2">
        <label htmlFor={monthId} className="text-xs text-muted-foreground">
          Ay
        </label>
        <Input
          id={monthId}
          type="month"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
          aria-invalid={!monthOk || undefined}
          className="h-7 w-[150px] text-xs [color-scheme:dark]"
        />
      </div>

      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="px-2 py-1.5 text-left text-[11px] font-normal uppercase tracking-[0.06em] text-muted-foreground">Banka / Hesap</TableHead>
            <TableHead className="px-2 py-1.5 text-left text-[11px] font-normal uppercase tracking-[0.06em] text-muted-foreground">Sahip</TableHead>
            <TableHead className="px-2 py-1.5 text-right text-[11px] font-normal uppercase tracking-[0.06em] text-muted-foreground">Bakiye</TableHead>
            <TableHead className="px-2 py-1.5 text-right text-[11px] font-normal uppercase tracking-[0.06em] text-muted-foreground">Geçen aya göre</TableHead>
            <TableHead className="px-2 py-1.5 text-left text-[11px] font-normal uppercase tracking-[0.06em] text-muted-foreground">Güven</TableHead>
            <TableHead className="px-2 py-1.5">
              <span className="sr-only">Hariç tut</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <Group title="Sahibi seçilmemiş" rows={groups.unassigned} showTotals={false} onChange={patch} />
          <Group title="Şahıs" rows={groups.personal} showTotals onChange={patch} />
          <Group title="Şirket" rows={groups.company} showTotals onChange={patch} />
        </TableBody>
      </Table>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={blocked} onClick={() => void confirm()}>
          {saving ? "Kaydediliyor…" : "Hepsini onayla"}
        </Button>
        <Button variant="ghost" size="sm" disabled={saving} onClick={onCancel}>
          Vazgeç
        </Button>
        {!saving && !check.ok && <span className="text-xs text-[#e3b341]">{check.reason}</span>}
        {!saving && check.ok && !monthOk && <span className="text-xs text-[#e3b341]">Ay seçilmemiş.</span>}
        {error && (
          <span role="alert" className="text-xs text-bad">
            {error}
          </span>
        )}
      </div>
    </Panel>
  );
}
