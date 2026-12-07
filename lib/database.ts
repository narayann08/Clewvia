import { auth } from "@clerk/nextjs/server";
import { createClient } from "@supabase/supabase-js";
import { env } from "./env";

// The only way to reach the database. Server code only.
//
// Every request carries the signed-in Clerk session token, so row-level
// security policies can read its organization claim. Supabase Auth is not
// used: with `accessToken` set, supabase-js keeps no session of its own and
// refreshes nothing, so Clerk is the single owner of the session.
//
// It refuses to run without a token rather than falling back to the anonymous
// key. An anonymous client looks fine until the first policy exists, and then
// quietly returns no rows.
export async function createDatabaseClient() {
  const { isAuthenticated, getToken } = await auth();
  if (!isAuthenticated) {
    throw new Error("createDatabaseClient called without a signed-in session.");
  }

  return createClient(env.supabaseUrl, env.supabasePublishableKey, {
    accessToken: async () => {
      const token = await getToken();
      if (!token) throw new Error("Clerk returned no session token for a database request.");
      return token;
    },
  });
}
