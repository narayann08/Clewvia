import { readAgentAnalysis } from "@/lib/analyses";
import { answerLookup, pullRequestReach } from "@/lib/agent/lookups";
import { PullRequestError, readPullRequest } from "@/lib/pull-request/github";

// What the agent can look up. Read only: there's no other method here. Nobody
// is signed in for these. The credential says which analysis, the database
// checks it, and nothing in the request can name a different one.

// Only its shape, so a value that can't be one isn't sent on as a header. Whether it's good is the database's to say.
const BEARER = /^Bearer ([0-9a-f]+\.[0-9a-f]{64})$/;

export async function GET(request: Request, { params }: RouteContext<"/api/agent/[lookup]">) {
  const { lookup } = await params;
  const credential = BEARER.exec(request.headers.get("authorization") ?? "")?.[1];
  const analysis = credential === undefined ? null : await readAgentAnalysis(credential);
  if (analysis === null) {
    return Response.json({ error: "That credential isn't good for any analysis." }, { status: 401 });
  }
  if (analysis.graph === null) {
    // Not a 404: that is an answer about a path or a role, and this isn't an answer.
    return Response.json({ error: "This analysis has no map right now." }, { status: 409 });
  }
  const query = new URL(request.url).searchParams;
  if (lookup === "pull-request") {
    // The only lookup that asks GitHub. Always about the analysis's own
    // repository: the request names a number, never where.
    const number = Number(query.get("number"));
    if (!Number.isSafeInteger(number) || number < 1) {
      return Response.json({ error: "Give the pull request's number." }, { status: 400 });
    }
    if (analysis.commit === null) return Response.json({ error: "This analysis has no map right now." }, { status: 409 });
    try {
      const { pullRequest } = await readPullRequest(analysis.repository, number);
      const answer = pullRequestReach(analysis.graph, analysis.commit, pullRequest);
      return Response.json(answer.body, { status: answer.status });
    } catch (error) {
      if (!(error instanceof PullRequestError)) throw error;
      // No such pull request is an answer the agent can act on; GitHub being unreachable isn't.
      const status = error.notFound ? 404 : 502;
      return Response.json({ error: error.message }, { status });
    }
  }
  const answer = answerLookup(analysis.graph, lookup, query);
  if (answer === null) return Response.json({ error: "There is no such lookup." }, { status: 404 });
  return Response.json(answer.body, { status: answer.status });
}
