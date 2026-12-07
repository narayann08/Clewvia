import { createDatabaseClient } from "./database";

// The dashboard lists the most recent runs and says so when it's cut off here.
export const ANALYSIS_LIST_LIMIT = 100;

// No organization filter: the policy returns only the caller's organization's
// rows. If another organization's row ever appears, the bug is the policy.
export async function listAnalyses() {
  const db = await createDatabaseClient();
  const { data, error } = await db
    .from("analyses")
    .select("id, status, stage, error, created_at, project:projects(owner, name)")
    .order("created_at", { ascending: false })
    .limit(ANALYSIS_LIST_LIMIT);
  if (error) throw new Error(`Listing analyses failed: ${error.message}`);
  return data;
}

export type AnalysisListItem = Awaited<ReturnType<typeof listAnalyses>>[number];
