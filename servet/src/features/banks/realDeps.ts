import { apiFetch } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import type { ParseResponse, UploadDeps } from "./runUploads";

const BUCKET = "statements";

function client() {
  if (!supabase) throw new Error("Giriş ayarları eksik.");
  return supabase;
}

/** Storage object names must live inside the user's own folder: `<user_id>/<name>`. */
export function storagePath(userId: string, name: string): string {
  const safe = name.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80);
  return `${userId}/${crypto.randomUUID()}-${safe}`;
}

export const realDeps: UploadDeps<File> = {
  async upload(file) {
    const sb = client();
    const { data } = await sb.auth.getSession();
    const userId = data.session?.user.id;
    if (!userId) throw new Error("Oturum süresi doldu, tekrar giriş yap.");
    const path = storagePath(userId, file.name);
    const { error } = await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw new Error("Yükleme başarısız.");
    return path;
  },
  async parse(path) {
    const res = await apiFetch("/api/servet/parse", {
      method: "POST",
      body: JSON.stringify({ path }),
      headers: { "content-type": "application/json" },
    });
    if (res.status === 401) throw new Error("Oturum süresi doldu, tekrar giriş yap.");
    if (!res.ok) throw new Error(`Sunucu hatası (${res.status}).`);
    return (await res.json()) as ParseResponse;
  },
  async remove(path) {
    const { error } = await client().storage.from(BUCKET).remove([path]);
    if (error) throw new Error(error.message);
  },
};
