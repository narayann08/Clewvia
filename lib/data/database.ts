import { auth } from "@clerk/nextjs/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { env } from "../env";
import { readLimitRefusal, RefusedError } from "../refusal";

// How a signed-in person's request reaches the database. Server code only.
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
  const { getToken } = await session();
  return createClient<Database>(env.supabaseUrl, env.supabasePublishableKey, {
    accessToken: async () => {
      const token = await getToken();
      if (!token) throw new Error("Clerk returned no session token for a database request.");
      return token;
    },
  });
}

/** A client whose reads and writes are decided by the policies, a member's or a visitor's. */
export type Db = Awaited<ReturnType<typeof createDatabaseClient>>;

/**
 * How a request with nobody signed in reaches the database: the publishable
 * key and no token, so the database sees anon. The only policies anon has are
 * the demo workspace's, read only, so this reads the demo and nothing else.
 * Kept apart from createDatabaseClient, which still refuses to run without a
 * session: a member's read never quietly falls back to this.
 */
export function createVisitorClient(): Db {
  return createClient<Database>(env.supabaseUrl, env.supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** Whether anybody is signed in on this request. */
export async function isSignedIn(): Promise<boolean> {
  return (await auth()).isAuthenticated;
}

/**
 * Counts one explanation, question or pull request against the member and
 * their workspace for today, before the model or GitHub is asked. The database
 * decides, and this throws a RefusedError when a limit is reached. Any other failure throws too: a limit
 * that can't be checked refuses rather than lets through.
 */
export async function takeAllowance(db: Db, kind: "explanation" | "question" | "pull_request"): Promise<void> {
  const { error } = await db.rpc("take_allowance", { p_kind: kind });
  if (error === null) return;
  const refusal = readLimitRefusal(error);
  if (refusal !== null) throw new RefusedError(refusal);
  throw new Error(`Checking today's ${kind.replace("_", " ")} limit failed, so nothing was asked: ${error.message}`);
}

/**
 * The organization the policies will see, for writing it into a new row. The
 * policy still checks that it matches: this saves no check, it only fills in
 * the column.
 */
export async function requestingOrgId(): Promise<string> {
  return (await session()).orgId;
}

/** The person the policies will see (the token's sub), for the same reason. */
export async function requestingUserId(): Promise<string> {
  const { userId } = await auth();
  if (userId === null) throw new Error("The database was reached without a signed-in session.");
  return userId;
}

async function session() {
  const { isAuthenticated, getToken, sessionClaims } = await auth();
  if (!isAuthenticated) {
    throw new Error("The database was reached without a signed-in session.");
  }
  // Every table belongs to an organization, and every policy reads it from a
  // v2 token's `o.id` claim (private.requesting_org_id in the migrations). A
  // token without it, whether an older token version or no active
  // organization, matches no rows: every query would come back empty instead
  // of failing.
  const orgId = sessionClaims.v === 2 ? sessionClaims.o?.id : undefined;
  if (!orgId) {
    throw new Error(
      `The session token (v${sessionClaims.v ?? 1}) has no organization at o.id, which is where the database policies read it.`,
    );
  }
  return { getToken, orgId };
}
