import "@/lib/env-file";
import { RunTree } from "langsmith";
import { describeFailure } from "@/lib/ai/failure";

// Imported first by every eval. An eval with nowhere to record to would look
// as if it had worked, so it stops instead.

if (process.env.LANGSMITH_TRACING?.trim() !== "true" || !process.env.LANGSMITH_API_KEY?.trim()) {
  throw new Error("Evals are recorded in LangSmith. Set LANGSMITH_TRACING=true and LANGSMITH_API_KEY in .env.local.");
}

/** Where the app's own traces go. LangSmith calls it "default" when none is named. */
export const TRAFFIC_PROJECT = process.env.LANGSMITH_PROJECT?.trim() || "default";

// The evals' own model calls go elsewhere, so real traffic stays real.
export const EVALS_PROJECT = "clewvia-evals";
if (TRAFFIC_PROJECT === EVALS_PROJECT) {
  throw new Error(`LANGSMITH_PROJECT is ${EVALS_PROJECT}, which is kept for the evals' own calls. Give the app's traces another name in .env.local.`);
}
process.env.LANGSMITH_PROJECT = EVALS_PROJECT;

/** Runs a script's main, and makes a failure one line and a failing exit code. */
export function run(main: () => Promise<void>): void {
  main()
    .catch((error: unknown) => {
      console.error(`\n${describeFailure(error)}`);
      process.exitCode = 1;
    })
    // Traces are sent in the background, and a script would exit under them.
    .finally(() => RunTree.getSharedClient().awaitPendingTraceBatches());
}
