const NETWORK = "Bağlantı hatası, tekrar dene.";

/** Message for a failed sign-in: `err` is the `{error}` returned by supabase-js or a thrown exception. */
export function loginErrorMessage(err: unknown): string {
  const e = err as { name?: unknown; status?: unknown } | null;
  const isAuthError = typeof e === "object" && e !== null && typeof e.name === "string" && e.name.startsWith("Auth");
  if (!isAuthError) return NETWORK; // thrown (non-auth) exception, e.g. TypeError: Failed to fetch
  if (e.name === "AuthRetryableFetchError" || e.status === 0) return NETWORK;
  return "Giriş başarısız. E-posta veya şifre hatalı.";
}
