import { useCallback, useEffect, useMemo, useState } from "react";
import type { Currency } from "@domain";
import { Panel } from "@/components/Panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  buildRates,
  buildSections,
  convert,
  formatChange,
  formatExcluded,
  formatMoney,
  formatNative,
  formatRate,
  formatShare,
  type DashboardDeps,
  type Display,
  type Overview,
  type RatesInfo,
  type SectionView,
} from "./dashboardModel";

const CUR_COLOR: Record<Currency, string> = {
  TRY: "var(--cur-try)",
  USD: "var(--cur-usd)",
  EUR: "var(--cur-eur)",
  GOLD_GRAM: "var(--cur-gold)",
};
const CUR_LABEL: Record<Currency, string> = { TRY: "TL", USD: "USD", EUR: "EUR", GOLD_GRAM: "Altın" };
// Negative balances are drawn in red with stripes so they never pass for a positive segment.
const NEG_FILL = "repeating-linear-gradient(135deg, var(--bad) 0 4px, #8f3b36 4px 8px)";

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; overview: Overview; rates: RatesInfo };

type Props = {
  deps: DashboardDeps;
  month: string;
  onMonthChange: (month: string) => void;
  /** Bump to refetch (e.g. after a save). */
  refreshKey: number;
};

export function BanksDashboard({ deps, month, onMonthChange, refreshKey }: Props) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [display, setDisplay] = useState<Display>("TRY");
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let live = true;
    setState({ status: "loading" });
    (async () => {
      const [overview, fx] = await Promise.all([
        deps.overview(month).then(
          (v) => ({ ok: true as const, v }),
          (e: unknown) => ({ ok: false as const, message: e instanceof Error ? e.message : "Bakiyeler alınamadı, tekrar dene." }),
        ),
        deps.rates().then(
          (v) => ({ ok: true as const, v }),
          (e: unknown) => ({ ok: false as const, message: e instanceof Error ? e.message : "Döviz kurları alınamadı, tekrar dene." }),
        ),
      ]);
      if (!live) return;
      if (!overview.ok) return setState({ status: "error", message: overview.message });
      if (!fx.ok) return setState({ status: "error", message: fx.message });
      const rates = buildRates(fx.v.fx, fx.v.gold);
      if (!rates) return setState({ status: "error", message: "Döviz kuru verisi boş geldi, tekrar dene." });
      setState({ status: "ready", overview: overview.v, rates });
    })();
    return () => {
      live = false;
    };
  }, [deps, month, refreshKey, attempt]);

  const header = (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="m-0 text-[13px] font-normal uppercase tracking-[0.06em] text-muted-foreground">Bankalar özeti</h2>
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          Ay
          <Input
            type="month"
            aria-label="Ay"
            className="h-7 w-[140px]"
            value={month}
            onChange={(e) => e.target.value && onMonthChange(e.target.value)}
          />
        </label>
        <div role="group" aria-label="Gösterim birimi" className="inline-flex overflow-hidden rounded-md border border-border">
          {(["TRY", "USD"] as const).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={display === d}
              onClick={() => setDisplay(d)}
              className={cn(
                "h-7 cursor-pointer px-3 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                display === d ? "bg-primary text-primary-foreground" : "bg-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {d === "TRY" ? "TL" : "USD"}
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  let body;
  if (state.status === "loading") {
    body = (
      <div role="status" aria-label="Yükleniyor" className="grid gap-3 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-[230px] animate-pulse rounded-md border border-border bg-secondary/40" />
        ))}
      </div>
    );
  } else if (state.status === "error") {
    body = (
      <div role="alert" className="flex items-center justify-between gap-3 rounded-md border border-bad/40 bg-bad/10 px-3 py-2.5">
        <span className="text-xs text-bad">{state.message}</span>
        <Button variant="outline" size="sm" onClick={retry}>
          Tekrar dene
        </Button>
      </div>
    );
  } else if (state.overview.balances.length === 0) {
    body = (
      <div className="rounded-md border border-dashed border-border px-4 py-8 text-center">
        <p className="m-0 text-[15px] font-bold">İlk dökümlerini yükle</p>
        <p className="m-0 mt-1.5 text-xs text-muted-foreground">
          {month} için kayıtlı bakiye yok. Aşağıdaki karttan banka dökümlerini (PDF veya ekran görüntüsü) yükle; onayladığında burada toplamlar görünür.
        </p>
      </div>
    );
  } else {
    const { rates, overview } = state;
    const sections = buildSections(overview.balances, overview.previous, rates.rates);
    body = (
      <>
        <RatesLine info={rates} display={display} />
        <div className="grid gap-3 lg:grid-cols-3">
          {sections.map((s) => (
            <SectionCard key={s.id} s={s} display={display} usd={rates.rates.USD} />
          ))}
        </div>
      </>
    );
  }

  return (
    <Panel className="mb-3">
      {header}
      {body}
    </Panel>
  );
}

function RatesLine({ info, display }: { info: RatesInfo; display: Display }) {
  const r = info.rates;
  return (
    <div className="mb-3 space-y-1 text-[11px] text-muted-foreground">
      <p className="m-0">
        <span className={display === "USD" ? "text-foreground" : undefined}>USD/TRY {formatRate(r.USD)} · {info.usdDate}</span>
        {" · "}EUR/TRY {formatRate(r.EUR)} · {info.eurDate}
        {info.goldKnown && ` · Altın (gr) ${formatRate(r.GOLD_GRAM)} · ${info.goldDate}`}
      </p>
      {!info.goldKnown && <p className="m-0 text-[#e3b341]">Altın kuru alınamadı; altın TL karşılığına dahil değil.</p>}
    </div>
  );
}

function SectionCard({ s, display, usd }: { s: SectionView; display: Display; usd: number }) {
  const money = (tl: number) => formatMoney(convert(tl, display, usd), display);
  const tone = (n: number) => (n < 0 ? "text-bad" : "");
  return (
    <section aria-label={s.title} className="flex flex-col gap-2.5 rounded-md border border-border bg-background/40 px-3 py-2.5">
      <h3 className="m-0 text-[12px] font-normal uppercase tracking-[0.06em] text-muted-foreground">{s.title}</h3>
      {s.empty ? (
        <p className="m-0 py-6 text-center text-xs text-muted-foreground">Kayıt yok</p>
      ) : (
        <>
          <div>
            <div className={cn("text-[26px] font-bold leading-tight tracking-tight tabular-nums", tone(s.tryTotal))}>{money(s.tryTotal)}</div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">
              {s.change.kind === "first" ? (
                "ilk kayıt"
              ) : s.change.kind === "none" ? (
                "karşılaştırılacak ortak hesap yok"
              ) : (
                <span
                  title="Değişim, iki ayda da bulunan hesaplar üzerinden ve iki ay için de güncel kurlarla hesaplanır; kur farkı değişime karışmaz."
                  className={cn("tabular-nums", s.change.tryDiff < 0 ? "text-bad" : s.change.tryDiff > 0 ? "text-good" : "")}
                >
                  {formatChange(s.change, display, usd)} <span className="text-muted-foreground">geçen aya göre</span>
                </span>
              )}
            </div>
            {s.change.kind !== "first" && formatExcluded(s.change.excluded, display, usd) && (
              <div title={formatExcluded(s.change.excluded, display, usd)!} className="mt-0.5 text-[10px] text-muted-foreground">
                {formatExcluded(s.change.excluded, display, usd)}
              </div>
            )}
          </div>

          <div>
            <div
              role="img"
              aria-label={`Para birimi dağılımı: ${s.segments.map((g) => `${CUR_LABEL[g.currency]} ${formatShare(g.share)}`).join(", ")}`}
              className="flex h-2.5 w-full overflow-hidden rounded-sm bg-secondary"
            >
              {s.segments.map((g) => (
                <div
                  key={g.currency}
                  style={{ width: `${g.share * 100}%`, background: g.tryValue < 0 ? NEG_FILL : CUR_COLOR[g.currency] }}
                  className="h-full border-r border-background last:border-r-0"
                />
              ))}
            </div>
            <ul className="m-0 mt-1.5 grid list-none grid-cols-2 gap-x-3 gap-y-0.5 p-0 text-[11px]">
              {s.segments.map((g) => (
                <li key={g.currency} className="flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    aria-hidden
                    className="inline-block size-2 shrink-0 rounded-[2px]"
                    style={{ background: g.tryValue < 0 ? NEG_FILL : CUR_COLOR[g.currency] }}
                  />
                  <span className={cn("tabular-nums", tone(g.native))}>{formatNative(g.native, g.currency)}</span>
                  <span className="text-muted-foreground">{formatShare(g.share)}</span>
                </li>
              ))}
            </ul>
          </div>

          <ul className="m-0 flex list-none flex-col gap-1.5 border-t border-border p-0 pt-2">
            {s.banks.map((b) => (
              <li key={b.bank} className="text-[12px]">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate">{b.bank}</span>
                  <span className={cn("tabular-nums", tone(b.tryValue))}>
                    {money(b.tryValue)} <span className="text-[10px] text-muted-foreground">{formatShare(b.share)}</span>
                  </span>
                </div>
                <div
                  role="img"
                  aria-label={`${b.bank}: ${money(b.tryValue)}, bölümün ${formatShare(b.share)} kadarı`}
                  className="mt-0.5 h-1.5 w-full overflow-hidden rounded-sm bg-secondary"
                >
                  <div
                    className="h-full"
                    style={{ width: `${b.share * 100}%`, background: b.tryValue < 0 ? NEG_FILL : "var(--accent)" }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
