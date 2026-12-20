import { createClient } from "@supabase/supabase-js";

// Vite bakes VITE_* variables into the bundle at BUILD time, so on Render they must be set
// in the Environment tab *before* the build runs (changing them later needs a redeploy).
const url = (import.meta.env.VITE_SUPABASE_URL || "").trim();
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || "").trim();

// Teachers/admins log in with an ID (e.g. TCH101); Supabase Auth needs an email, so the ID is
// mapped to <id>@<domain>. These addresses are never emailed. The Edge Function uses the same
// default — change both together (VITE_AUTH_EMAIL_DOMAIN here, AUTH_EMAIL_DOMAIN there) or neither.
export const AUTH_EMAIL_DOMAIN = (import.meta.env.VITE_AUTH_EMAIL_DOMAIN || "rps-portal.example.com").trim();

export const isSupabaseConfigured = Boolean(url && anonKey);

export const supabase = isSupabaseConfigured
  ? createClient(url, anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    })
  : null;
