import { apiFetch } from "@/lib/api";
import type { SnapshotInput } from "./reviewModel";

/** POST /api/servet/snapshots; throws an Error with a Turkish message on failure. */
export async function realSave(payload: { month: string; rows: SnapshotInput[] }): Promise<{ saved: number }> {
  const res = await apiFetch("/api/servet/snapshots", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (res.status === 401) throw new Error("Oturum süresi doldu, tekrar giriş yap.");
  const body = (await res.json().catch(() => null)) as { saved?: number; error?: string } | null;
  if (!res.ok) throw new Error(body?.error || "Kaydedilemedi, tekrar dene.");
  return { saved: body?.saved ?? payload.rows.length };
}
