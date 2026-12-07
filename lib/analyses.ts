import { io } from "next/cache";
import { createDatabaseClient } from "./database";

// The dashboard lists the most recent runs and says so when it's cut off here.
export const ANALYSIS_LIST_LIMIT = 100;

// No organization filter: the policy returns only the caller's organization's
// rows. If another organization's row ever appears, the bug is the policy.
export async function listAnalyses() {
  const db = await createDatabaseClient();
  const { data, error } = await db
    .from("analyses")
    .select(
      "id, status, stage, error, commit_sha, created_at, finished_at, project:projects(owner, name)",
    )
    .order("created_at", { ascending: false })
    .limit(ANALYSIS_LIST_LIMIT);
  if (error) throw new Error(`Listing analyses failed: ${error.message}`);

  // Relative times on the page are measured from the moment the rows were
  // read. io() keeps that clock read out of any prerender.
  await io();
  return { analyses: data, readAt: Date.now() };
}

export type AnalysisListItem = Awaited<ReturnType<typeof listAnalyses>>["analyses"][number];
