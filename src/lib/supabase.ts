/**
 * Optional Supabase sync (free tier). The MVP works fully offline with
 * IndexedDB; if VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set at build
 * time, this flag reports that cloud sync is configured. See supabase/schema.sql.
 */
export const supabaseConfig = {
  url: (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? "",
  anonKey: (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? "",
};

export function isSupabaseConfigured(): boolean {
  return Boolean(supabaseConfig.url && supabaseConfig.anonKey);
}
