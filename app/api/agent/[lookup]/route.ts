import { readAgentAnalysis } from "@/lib/analyses";
import { answerLookup } from "@/lib/agent/lookups";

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
  const answer = answerLookup(analysis.graph, lookup, new URL(request.url).searchParams);
  if (answer === null) return Response.json({ error: "There is no such lookup." }, { status: 404 });
  return Response.json(answer.body, { status: answer.status });
}
