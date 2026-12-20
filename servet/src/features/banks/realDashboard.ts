import { apiFetch } from "@/lib/api";
import type { DashboardDeps, FxResponse, GoldResponse, Overview } from "./dashboardModel";

/** GET /api/servet/overview; throws an Error with a Turkish message on failure. */
async function overview(month: string): Promise<Overview> {
  const res = await apiFetch(`/api/servet/overview?month=${encodeURIComponent(month)}`);
  if (res.status === 401) throw new Error("Oturum süresi doldu, tekrar giriş yap.");
  const body = (await res.json().catch(() => null)) as (Partial<Overview> & { error?: string }) | null;
  if (!res.ok) throw new Error(body?.error || "Bakiyeler alınamadı, tekrar dene.");
  return { balances: body?.balances ?? [], previous: body?.previous ?? [] };
}

async function rates(): Promise<{ fx: FxResponse; gold: GoldResponse }> {
  const [fxRes, goldRes] = await Promise.all([fetch("/api/fx"), fetch("/api/gold").catch(() => null)]);
  if (!fxRes.ok) throw new Error("Döviz kurları alınamadı, tekrar dene.");
  const fx = (await fxRes.json().catch(() => null)) as FxResponse | null;
  if (!fx) throw new Error("Döviz kurları alınamadı, tekrar dene.");
  // Gold is optional: any failure just means "no gold rate".
  const gold = goldRes?.ok ? ((await goldRes.json().catch(() => null)) as GoldResponse) : null;
  return { fx, gold };
}

export const realDashboardDeps: DashboardDeps = { overview, rates };
