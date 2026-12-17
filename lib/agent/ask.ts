import { readAnalysis } from "@/lib/analyses";
import { readConversation, saveConversation } from "@/lib/conversations";
import { answerQuestion, AskError } from "./agent";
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

const REPLACED = "This repository has been analysed again since this page was loaded. Reload to see its map.";

export { AskError };

/** Everything on the way to an answer. Throws an AskError for anything worth saying. The signal ending stops it. */
export async function ask(body: AskBody, signal: AbortSignal, emit: (event: AskEvent) => void): Promise<void> {
  const read = await readAnalysis(body.analysisId);
  if (read === null) throw new AskError("This analysis isn't one this organization can see.");
  const { analysis, graph } = read;
  if (graph === null || analysis.commit_sha !== body.commit) throw new AskError(REPLACED);

  const turns = await readConversation(analysis.id, analysis.run_id);
  const selected =
    body.selected === null ? "" : `\n\nSelected on the map: the ${body.selected.kind} \`${body.selected.path}\``;
  const shown = body.pullRequest === null ? "" : `\n\nShown on the map: pull request #${body.pullRequest}`;
  const limit = AbortSignal.timeout(RUN_MS);

  const answered = await answerQuestion({
    history: turns.flatMap((t) => t.messages),
    question: body.question + selected + shown,
    lookUp: lookupsFor({
      graph,
      commit: analysis.commit_sha,
      repository: { owner: analysis.project.owner, name: analysis.project.name },
    }),
    signal: AbortSignal.any([signal, limit]),
    emit,
  }).catch((error: unknown) => {
    if (limit.aborted && !signal.aborted) throw new AskError("The agent took too long, so the question was stopped.");
    throw error;
  });

  try {
    await saveConversation(analysis.id, analysis.run_id, [
      ...turns,
      { question: body.question, selected: body.selected, ...answered },
    ]);
  } catch (error) {
    console.error(error);
    throw new AskError("This answer wasn't kept, so the next question won't know about it and a reload won't show it.");
  }
}
