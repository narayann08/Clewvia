import { createDatabaseClient, requestingOrgId, requestingUserId } from "./database";
import { readTurns, withinMemory, type SavedTurn } from "../agent/conversation";

// Where Ask's conversations are kept: one row per analysis and person. The
// policy shows a row only to the person who asked, in the workspace they asked
// in, so nothing here says whose it is: the query names the analysis, and the
// policy leaves at most the caller's own row.

export interface Conversation {
  analysisId: string;
  runId: string;
  /** Empty when there's no conversation, or it was about an earlier run. */
  turns: SavedTurn[];
  /** When the row was last written, which says whether it's still the one read here. Null when there's none. */
  savedAt: string | null;
}

/** The conversation about this run of the analysis. */
export async function readConversation(analysisId: string, runId: string): Promise<Conversation> {
  const db = await createDatabaseClient();
  const { data, error } = await db
    .from("conversations")
    .select("run_id, turns, updated_at")
    .eq("analysis_id", analysisId)
    .maybeSingle();
  if (error) throw new Error(`Reading the conversation failed: ${error.message}`);
  // Another run's answers were about a map that isn't there any more.
  const turns = data === null || data.run_id !== runId ? [] : readTurns(data.turns);
  return { analysisId, runId, turns, savedAt: data?.updated_at ?? null };
}

/** Tabs asking at the same moment each find the row changed at most once per other tab. */
const MOST_TRIES = 5;

/**
 * Adds an answered question to the conversation it was asked in. It's written
 * only over the row that was read. If another tab has added to it since, the
 * turn goes after that tab's. If it's been cleared since, the turn belonged to
 * a conversation nobody wants back, so it isn't kept.
 */
export async function addToConversation(asked: Conversation, turn: SavedTurn): Promise<void> {
  let current = asked;
  for (let attempt = 0; attempt < MOST_TRIES; attempt++) {
    if (await replaceTurns(current, withinMemory([...current.turns, turn]))) return;
    current = await readConversation(asked.analysisId, asked.runId);
    if (current.savedAt === null) return;
  }
  throw new Error("Keeping the conversation failed: it kept changing");
}

/** Writes the turns if the row is still as it was read. Says whether it was. */
async function replaceTurns({ analysisId, runId, savedAt }: Conversation, turns: SavedTurn[]): Promise<boolean> {
  const db = await createDatabaseClient();
  const row = { run_id: runId, turns, updated_at: new Date().toISOString() };
  const { data, error } =
    savedAt === null
      ? await db
          .from("conversations")
          .upsert(
            // The policy checks both ids; these only fill in the columns.
            { ...row, org_id: await requestingOrgId(), user_id: await requestingUserId(), analysis_id: analysisId },
            { onConflict: "org_id,analysis_id,user_id", ignoreDuplicates: true },
          )
          .select("run_id")
      : await db
          .from("conversations")
          .update(row)
          .eq("analysis_id", analysisId)
          .eq("updated_at", savedAt)
          .select("run_id");
  if (error) throw new Error(`Keeping the conversation failed: ${error.message}`);
  return data.length > 0;
}

export async function forgetConversation(analysisId: string): Promise<void> {
  const db = await createDatabaseClient();
  const { error } = await db.from("conversations").delete().eq("analysis_id", analysisId);
  if (error) throw new Error(`Forgetting the conversation failed: ${error.message}`);
}
