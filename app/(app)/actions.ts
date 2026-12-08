"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { isAnalysisId, readProgressNow } from "@/lib/analyses";
import { parseRepositoryAddress } from "@/lib/pipeline/github";
import { runAnalysis } from "@/lib/pipeline/run";
import type { Progress } from "@/lib/progress";
import { openAnalysis, restartAnalysis } from "@/lib/runs";

// A run happens after the response, in this same process: the person is sent
// to the analysis straight away and watches it there. There's no queue, so a
// server that stops mid-run leaves the run unfinished, which the dashboard
// shows as stale.

export interface StartState {
  /** What was submitted, so a mistake can be corrected rather than retyped. */
  address: string;
  error: string | null;
}

/** The dashboard's form: open the repository's analysis, starting one if it has none. */
export async function startAnalysis(_previous: StartState, form: FormData): Promise<StartState> {
  const address = form.get("repository");
  if (typeof address !== "string") return { address: "", error: "Paste a repository's address." };
  const repository = parseRepositoryAddress(address);
  if ("error" in repository) return { address, error: repository.error };

  const { id, run } = await openAnalysis(repository);
  if (run !== null) after(() => runAnalysis(run));
  redirect(`/analyses/${id}`);
}

/** Runs an analysis again, from the start. Returns why it couldn't, or goes to it. */
export async function rerunAnalysis(_previous: string | null, form: FormData): Promise<string | null> {
  const analysisId = form.get("analysis");
  if (!isAnalysisId(analysisId)) return "That isn't an analysis.";
  const run = await restartAnalysis(analysisId);
  if (run === null) return "This analysis isn't one this organization can see.";
  after(() => runAnalysis(run));
  redirect(`/analyses/${run.analysisId}`);
}

/**
 * Where a run is now. A page reads this once each time its channel is joined,
 * for whatever happened before it was listening; after that, the channel
 * tells it.
 */
export async function readAnalysisProgress(analysisId: string): Promise<Progress | null> {
  if (!isAnalysisId(analysisId)) return null;
  return readProgressNow(analysisId);
}
