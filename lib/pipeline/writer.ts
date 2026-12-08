import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { env } from "../env";

// The database client a run writes with, and nothing else may use it.
//
// A run outlives the session token of the person who started it: Clerk's
// tokens last a minute, and asking Clerk for a fresh one mid-run would put a
// call to the identity provider in the middle of the pipeline. So the run
// writes with the server's own key, which row-level security doesn't apply
// to. That's why it is confined to one run's own rows: every write names the
// analysis and the run, and the database refuses a run that isn't current.
//
// Who may start a run, and who may read anything, is still decided by policy
// against the person's token, in lib/database.ts.
export function createRunWriter() {
  return createClient<Database>(env.supabaseUrl, env.supabaseSecretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export type RunWriter = ReturnType<typeof createRunWriter>;
