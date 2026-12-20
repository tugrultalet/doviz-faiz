import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** null when the VITE_ variables are missing; the UI then shows a setup message. */
export const supabase = url && anonKey ? createClient(url, anonKey) : null;
