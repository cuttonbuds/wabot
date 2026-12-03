// SERVER ONLY: uses SUPABASE_SERVICE_ROLE_KEY. Never import this from a
// "use client" file. (The `server-only` package is not installed, so this is
// not enforced at build time.)
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readPublicEnvFromProcess } from "@/lib/public-env";

export function createAdminClient(): SupabaseClient {
  const url = readPublicEnvFromProcess().supabaseUrl;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error("SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY harus diisi.");
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
