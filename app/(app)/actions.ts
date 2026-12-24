"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { isAnalysisId, readProgressNow } from "@/lib/data/analyses";
import { isSignedIn } from "@/lib/data/database";
import { describeFailure } from "@/lib/ai/failure";
import { forgetConversation } from "@/lib/data/conversations";
import { ExplainError, explainSubject, type Explained, type Subject } from "@/lib/data/explanations";
import { runAnalysis } from "@/lib/pipeline/run";
import type { Progress } from "@/lib/data/progress";
import { PullRequestError, type PullRequest } from "@/lib/pull-request/github";
import { explainPullRequest, openPullRequest, type ExplainedPullRequest } from "@/lib/data/pull-requests";
import { RefusedError, type Refusal } from "@/lib/refusal";
import { parseRepositoryAddress } from "@/lib/repository-address";
import { deleteAnalysis, MOVED_ON, openAnalysis, restartAnalysis } from "@/lib/data/runs";

// A run happens after the response, in this same process: the person is sent
// to the analysis straight away and watches it there. There's no queue, so a
// server that stops mid-run leaves the run unfinished, which the dashboard
// shows as stale.

export interface StartState {
  /** What was submitted, so a mistake can be corrected rather than retyped. */
  address: string;
  error: string | null;
  /** A daily limit was reached. */
  refused: Refusal | null;
}

/** The dashboard's form: open the repository's analysis, starting one if it has none. */
export async function startAnalysis(_previous: StartState, form: FormData): Promise<StartState> {
  const address = form.get("repository");
  if (typeof address !== "string") return { address: "", error: "Paste a repository's address.", refused: null };
  const repository = parseRepositoryAddress(address);
  if ("error" in repository) return { address, error: repository.error, refused: null };
  if (!(await isSignedIn())) return { address, error: "You're signed out. Sign in again to analyse this.", refused: null };

  let opened: Awaited<ReturnType<typeof openAnalysis>>;
  try {
    opened = await openAnalysis(repository);
  } catch (error) {
    if (error instanceof RefusedError) return { address, error: null, refused: error.refusal };
    throw error;
  }
  const { id, run } = opened;
  if (run !== null) after(() => runAnalysis(run));
  redirect(`/analyses/${id}`);
}

/** Why Run again didn't start anything. */
export type RerunState = { error: string } | { movedOn: true } | { refused: Refusal } | null;

/**
 * Runs an analysis again, from the start, if the run the page was showing is
 * still its current one. Returns why it couldn't, or goes to it.
 */
export async function rerunAnalysis(_previous: RerunState, form: FormData): Promise<RerunState> {
  const analysisId = form.get("analysis");
  const runId = form.get("run");
  // A run id has the same shape as an analysis id.
  if (!isAnalysisId(analysisId) || !isAnalysisId(runId)) return { error: "That isn't an analysis." };
  if (!(await isSignedIn())) return { refused: { reason: "demo", signedIn: false } };
  let run: Awaited<ReturnType<typeof restartAnalysis>>;
  try {
    run = await restartAnalysis(analysisId, runId);
  } catch (error) {
    if (error instanceof RefusedError) return { refused: error.refusal };
    throw error;
  }
  if (run === null) return { error: "This analysis isn't one your workspace can see." };
  if (run === MOVED_ON) return { movedOn: true };
  after(() => runAnalysis(run));
  redirect(`/analyses/${run.analysisId}`);
}

/** Deletes an analysis from the dashboard. Returns why it couldn't, or null with the rows read again. */
export async function removeAnalysis(analysisId: string): Promise<{ error: string } | null> {
  if (!isAnalysisId(analysisId)) return { error: "That isn't an analysis." };
  if (!(await isSignedIn())) return { error: "You're signed out. Sign in again to delete this." };
  try {
    await deleteAnalysis(analysisId);
  } catch (error) {
    console.error(`Deleting analysis ${analysisId} failed:`, error);
    return { error: "It couldn't be deleted. Nothing was changed; try again in a moment." };
  }
  refresh();
  return null;
}

export type ExplainResult = { explained: Explained } | { error: string } | { refused: Refusal };

/**
 * Explains a file or a folder on the map. A failure comes back rather than
 * being thrown, because a production build replaces a thrown one's message.
 */
export async function explainOnMap(analysisId: string, commit: string, subject: Subject): Promise<ExplainResult> {
  // Types don't hold across the network.
  if (
    !isAnalysisId(analysisId) ||
    typeof commit !== "string" ||
    typeof subject?.path !== "string" ||
    (subject.kind !== "file" && subject.kind !== "folder")
  ) {
    return { error: "That isn't something on a map." };
  }
  try {
    return { explained: await explainSubject(analysisId, commit, subject) };
  } catch (error) {
    if (error instanceof RefusedError) return { refused: error.refusal };
    if (error instanceof ExplainError) return { error: error.message };
    console.error(`Explaining ${subject.path} failed:`, error);
    return { error: `Explaining this failed: ${describeFailure(error)}` };
  }
}

export type PullRequestResult = { pullRequest: PullRequest } | { error: string } | { refused: Refusal };

/** Reads a pull request of the repository on the map, from its number or its address. */
export async function showPullRequest(analysisId: string, commit: string, input: string): Promise<PullRequestResult> {
  if (!isAnalysisId(analysisId) || typeof commit !== "string" || typeof input !== "string" || input.length > 500) {
    return { error: "That isn't a pull request." };
  }
  try {
    return { pullRequest: await openPullRequest(analysisId, commit, input) };
  } catch (error) {
    if (error instanceof RefusedError) return { refused: error.refusal };
    if (error instanceof PullRequestError) return { error: error.message };
    console.error(`Reading pull request ${input} failed:`, error);
    return { error: "The pull request couldn't be read. Try again in a moment." };
  }
}

export type PullRequestExplainResult = { explained: ExplainedPullRequest } | { error: string } | { refused: Refusal };

export async function explainPullRequestOnMap(
  analysisId: string,
  commit: string,
  number: number,
  headSha: string,
): Promise<PullRequestExplainResult> {
  if (
    !isAnalysisId(analysisId) ||
    typeof commit !== "string" ||
    !Number.isSafeInteger(number) ||
    number < 1 ||
    typeof headSha !== "string" ||
    !/^[0-9a-f]{40}$/.test(headSha)
  ) {
    return { error: "That isn't a pull request on a map." };
  }
  try {
    return { explained: await explainPullRequest(analysisId, commit, number, headSha) };
  } catch (error) {
    if (error instanceof RefusedError) return { refused: error.refusal };
    if (error instanceof PullRequestError) return { error: error.message };
    console.error(`Explaining pull request #${number} failed:`, error);
    return { error: `Explaining this failed: ${describeFailure(error)}` };
  }
}

/**
 * Where a run is now. A page reads this once each time its channel is joined,
 * for whatever happened before it was listening; after that, the channel
 * tells it.
 */
export async function readAnalysisProgress(analysisId: string): Promise<Progress | null> {
  if (!isAnalysisId(analysisId) || !(await isSignedIn())) return null;
  return readProgressNow(analysisId);
}

/** "New conversation" in Ask: the one kept about this map is deleted. Returns why it couldn't be. */
export async function startConversationAgain(analysisId: string): Promise<{ error: string } | null> {
  if (!isAnalysisId(analysisId)) return { error: "That isn't an analysis." };
  if (!(await isSignedIn())) return { error: "You're signed out. Sign in again to clear this conversation." };
  try {
    await forgetConversation(analysisId);
    return null;
  } catch (error) {
    console.error(error);
    return { error: "The last conversation couldn't be cleared, so it may come back on a reload." };
  }
}
