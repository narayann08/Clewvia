import { ANALYSED_AGAIN, readAnalysis } from "./analyses";
import { explanationCache } from "../ai/cache";
import { createDatabaseClient, isSignedIn, requestingOrgId, takeAllowance, type Db } from "./database";
import { explain, type Explanation } from "../explain/explain";
import { pullRequestQuestion } from "../explain/pull-request";
import { neighbourIndex } from "../map/details";
import { placeChanges, reachOfChanges } from "../map/pull-request";
import { createServerWriter } from "../pipeline/writer";
import { parsePullRequestInput, PullRequestError, readPullRequest, type PullRequest } from "../pull-request/github";
import { RefusedError } from "../refusal";
import type { RepositoryName } from "../repository-address";

// A pull request on the map, for the member asking. The browser says which
// analysis and which pull request; the repository is the analysis's own, so
// nothing the browser sends can point this at another one.
//
// Nothing here is for a demo visitor: pull requests aren't stored, so showing
// one means asking GitHub, which is never done on a visitor's behalf.

/** The repository of an analysis the member can see, checked to still be at the commit on their page. */
async function repositoryOf(db: Db, analysisId: string, commit: string): Promise<RepositoryName> {
  const { data, error } = await db
    .from("analyses")
    .select("commit_sha, project:projects(owner, name)")
    .eq("id", analysisId)
    .maybeSingle();
  if (error) throw new Error(`Reading the analysis failed: ${error.message}`);
  if (data === null) throw new PullRequestError("This analysis isn't one your workspace can see.");
  if (data.commit_sha !== commit) throw new PullRequestError(ANALYSED_AGAIN);
  return { owner: data.project.owner, name: data.project.name };
}

export async function openPullRequest(analysisId: string, commit: string, input: string): Promise<PullRequest> {
  if (!(await isSignedIn())) throw new RefusedError({ reason: "demo", signedIn: false });
  const db = await createDatabaseClient();
  const repository = await repositoryOf(db, analysisId, commit);
  const number = parsePullRequestInput(input, repository);
  if (typeof number !== "number") throw new PullRequestError(number.error);
  await takeAllowance(db, "pull_request");
  return (await readPullRequest(repository, number)).pullRequest;
}

export interface ExplainedPullRequest extends Explanation {
  /** The pull request's latest commit when this was written. */
  headSha: string;
}

/**
 * Explains the pull request as the page has it. The reach is worked out again
 * here from the stored graph, by the functions the page used, never taken
 * from the browser.
 */
export async function explainPullRequest(
  analysisId: string,
  commit: string,
  number: number,
  headSha: string,
): Promise<ExplainedPullRequest> {
  if (!(await isSignedIn())) throw new RefusedError({ reason: "demo", signedIn: false });
  const db = await createDatabaseClient();
  const read = await readAnalysis(analysisId, db);
  if (read === null || read.graph === null) throw new PullRequestError("This analysis has no map.");
  const { analysis, graph } = read;
  if (analysis.commit_sha !== commit) throw new PullRequestError(ANALYSED_AGAIN);
  const repository = { owner: analysis.project.owner, name: analysis.project.name };

  await takeAllowance(db, "pull_request");
  const { pullRequest, diffs } = await readPullRequest(repository, number);
  if (pullRequest.headSha !== headSha) {
    throw new PullRequestError(
      `The pull request has a newer commit, ${pullRequest.headSha.slice(0, 7)}, since it was shown. Show it again to see what it changes now.`,
    );
  }

  const { files, edges, coverage } = graph.result;
  const placed = placeChanges(files, coverage, graph.notExtracted, pullRequest.changes);
  const reached = reachOfChanges(
    neighbourIndex(files, edges),
    placed.drawn.map((d) => d.path),
  );
  const question = pullRequestQuestion(
    `${repository.owner}/${repository.name}`,
    commit,
    pullRequest,
    diffs,
    placed,
    reached,
    new Map(files.map((f) => [f.path, f])),
  );
  const cache = explanationCache(db, createServerWriter(), await requestingOrgId());
  return { ...(await explain(question, repository, commit, cache, () => takeAllowance(db, "explanation"))), headSha };
}
