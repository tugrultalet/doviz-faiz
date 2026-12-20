import { supabase } from "@/lib/supabase";

/** fetch with the current session's access token as a bearer token; only for /api/servet/* paths. */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  if (!path.startsWith("/api/servet/")) throw new Error("Geçersiz API yolu.");
  const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } };
  if (!data.session) throw new Error("Oturum bulunamadı.");
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${data.session.access_token}`);
  return fetch(path, { ...init, headers });
}
