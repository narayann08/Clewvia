import { createHash } from "node:crypto";
import type { Client } from "langsmith";
import { getCurrentRunTree } from "langsmith/traceable";
import { tracing } from "../ai/tracing";
import { checkPaths, type PathCheck } from "./invented";

// The invented-path check as a live evaluator: every fresh explanation is
// scored as it's written, and the score sits on its trace.

export const PATHS_KEY = "no_invented_paths";

/** Scores the run this is called inside. Never holds up the answer, and never fails it. */
export function scoreRun(body: string, shown: string): void {
  if (!tracing) return;
  const score = async () => {
    const run = getCurrentRunTree();
    const { id: sessionId } = await run.client.readProject({ projectName: run.project_name });
    await recordPaths(run.client, { runId: run.id, sessionId }, checkPaths(body, shown));
  };
  score().catch((error: unknown) => {
    console.error("The explanation was written, but its invented-path score wasn't recorded:", error);
  });
}

export async function recordPaths(
  client: Client,
  run: { runId: string; sessionId: string },
  check: PathCheck,
): Promise<void> {
  await client.createFeedback({
    ...run,
    key: PATHS_KEY,
    score: pathScore(check),
    comment: describePaths(check),
    feedbackId: feedbackId(run.runId),
  });
}

/** One invented path is enough to mislead someone, so an explanation either has none or fails. */
export function pathScore(check: PathCheck): 0 | 1 {
  return check.invented.length === 0 ? 1 : 0;
}

export function describePaths({ paths, invented }: PathCheck): string {
  if (invented.length === 0) return `${paths.length} paths named, all of them shown`;
  const listed = invented.map((i) => (i.shownAs === null ? i.path : `${i.path} (shown only as ${i.shownAs})`));
  return `${invented.length} of ${paths.length} paths named weren't shown: ${listed.join(", ")}`;
}

/** Made from the run's id, so scoring a run again replaces its score instead of adding a second. */
function feedbackId(runId: string): string {
  const hex = createHash("sha256").update(`${PATHS_KEY} ${runId}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
