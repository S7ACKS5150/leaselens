/** Back-compat re-exports; the sync implementation lives in ./supabaseSync.ts. */
export { isCloudConfigured as isSupabaseConfigured, readSupabaseEnv as supabaseConfig } from "./supabaseSync";
