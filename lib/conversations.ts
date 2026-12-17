import { createDatabaseClient, requestingOrgId, requestingUserId } from "./database";
import { readTurns, type SavedTurn } from "./agent/conversation";

// Where Ask's conversations are kept: one row per analysis and person. The
// policy shows a row only to the person who asked, in the workspace they asked
// in, so nothing here says whose it is: the query names the analysis, and the
// policy leaves at most the caller's own row.

/** The conversation about this run of the analysis. Empty when there's none, or it was about an earlier run. */
export async function readConversation(analysisId: string, runId: string): Promise<SavedTurn[]> {
  const db = await createDatabaseClient();
  const { data, error } = await db
    .from("conversations")
    .select("run_id, turns")
    .eq("analysis_id", analysisId)
    .maybeSingle();
  if (error) throw new Error(`Reading the conversation failed: ${error.message}`);
  // Its answers were about a map that isn't there any more.
  if (data === null || data.run_id !== runId) return [];
  return readTurns(data.turns);
}

/** Replaces the conversation with these turns, starting one if there's none. */
export async function saveConversation(analysisId: string, runId: string, turns: SavedTurn[]): Promise<void> {
  const db = await createDatabaseClient();
  const { error } = await db.from("conversations").upsert(
    {
      // The policy checks both; these only fill in the columns.
      org_id: await requestingOrgId(),
      user_id: await requestingUserId(),
      analysis_id: analysisId,
      run_id: runId,
      turns,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "org_id,analysis_id,user_id" },
  );
  if (error) throw new Error(`Keeping the conversation failed: ${error.message}`);
}

export async function forgetConversation(analysisId: string): Promise<void> {
  const db = await createDatabaseClient();
  const { error } = await db.from("conversations").delete().eq("analysis_id", analysisId);
  if (error) throw new Error(`Forgetting the conversation failed: ${error.message}`);
}
