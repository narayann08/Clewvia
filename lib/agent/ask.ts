import { ANALYSED_AGAIN, readAnalysis } from "@/lib/data/analyses";
import { createDatabaseClient, takeAllowance } from "@/lib/data/database";
import { addToConversation, readConversation } from "@/lib/data/conversations";
import { answerQuestion } from "./agent";
import { withinMemory } from "./conversation";
import { AskError } from "./errors";
import type { AskBody, AskEvent } from "./events";
import { lookupsFor } from "./tools";

// Asking about one map. The analysis is read here through the asker's own
// session, so the policies decide whether they may ask about it at all, and
// its graph is fixed in the lookups before the model is involved.

/**
 * Under Vercel's five minutes for a request, so a long question stops and says
 * so instead of being cut off without a word.
 */
const RUN_MS = 4 * 60_000;

/** Everything on the way to an answer. Throws an AskError for anything worth saying. The signal ending stops it. */
export async function ask(body: AskBody, signal: AbortSignal, emit: (event: AskEvent) => void): Promise<void> {
  const db = await createDatabaseClient();
  const read = await readAnalysis(body.analysisId, db);
  if (read === null) throw new AskError("This analysis isn't one your workspace can see.");
  const { analysis, graph } = read;
  if (graph === null || analysis.commit_sha !== body.commit) throw new AskError(ANALYSED_AGAIN);

  const conversation = await readConversation(analysis.id, analysis.run_id);
  // One question is one count, however many lookups and model calls it takes.
  // Taken last, so a question refused for another reason costs nothing.
  await takeAllowance(db, "question");
  const selected =
    body.selected === null ? "" : `\n\nSelected on the map: the ${body.selected.kind} \`${body.selected.path}\``;
  const shown = body.pullRequest === null ? "" : `\n\nShown on the map: pull request #${body.pullRequest}`;
  const limit = AbortSignal.timeout(RUN_MS);

  const answered = await answerQuestion({
    history: withinMemory(conversation.turns).flatMap((turn) => turn.messages),
    question: body.question + selected + shown,
    lookUp: lookupsFor({
      graph,
      commit: analysis.commit_sha,
      repository: { owner: analysis.project.owner, name: analysis.project.name },
      beforePullRequest: () => takeAllowance(db, "pull_request"),
    }),
    signal: AbortSignal.any([signal, limit]),
    emit,
  }).catch((error: unknown) => {
    if (limit.aborted && !signal.aborted) throw new AskError("The agent took too long, so the question was stopped.");
    throw error;
  });

  // Stopped, or cleared with "New conversation", as the last of it arrived.
  if (signal.aborted) return;
  try {
    await addToConversation(conversation, { question: body.question, selected: body.selected, ...answered });
  } catch (error) {
    console.error(error);
    throw new AskError("This answer wasn't kept, so the next question won't know about it and a reload won't show it.");
  }
}
