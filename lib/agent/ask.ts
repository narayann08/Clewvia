import { createHash } from "node:crypto";
import { auth } from "@clerk/nextjs/server";
import { createDatabaseClient, requestingOrgId } from "@/lib/database";
import type { AskBody, AskEvent } from "./events";
import { Relay, RunFailed, serverEvents } from "./relay";
import { questionRun } from "./run";

// Asking the agent. This is where somebody signed in becomes a credential for
// one analysis: the database writes it only for an analysis they can see, and
// the agent is told nothing else about who is asking.

// Optional, because the app has to run without the agent. Not in lib/env.ts for that reason.
const AGENT_URL = process.env.AGENT_URL?.trim() || "http://127.0.0.1:2024";
const THIS_MACHINE = ["localhost", "127.0.0.1", "[::1]"];
const REPLY_MS = 15_000;
// Inside the credential's five minutes, so a run never outlives what it may read with.
const RUN_MS = 4 * 60_000;

/** A reason the person asking should read as it is. */
export class AskError extends Error {
  constructor(
    message: string,
    /** The conversation can't be carried on: the next question starts another. */
    readonly forget = false,
  ) {
    super(message);
  }
}

const LOST = "This conversation is no longer there. The agent may have restarted. Ask again to start a new one.";

/**
 * Everything that happens on the way to an answer. Throws an AskError for
 * anything worth saying. The signal ending stops the agent as well.
 */
export async function* ask(body: AskBody, signal: AbortSignal): AsyncGenerator<AskEvent> {
  const credential = await credentialFor(body);
  const owner = await conversationOwner(body);
  const thread = body.thread === null ? await openThread(owner, signal) : await ownThread(body.thread, owner, signal);
  yield { type: "thread", thread };

  const selected =
    body.selected === null ? "" : `\n\nSelected on the map: the ${body.selected.kind} \`${body.selected.path}\``;
  const shown = body.pullRequest === null ? "" : `\n\nShown on the map: pull request #${body.pullRequest}`;
  const limit = AbortSignal.timeout(RUN_MS);
  const until = AbortSignal.any([signal, limit]);
  try {
    const response = await call(`/threads/${thread}/runs/stream`, until, questionRun(body.question + selected + shown, credential));
    if (response.status === 404) throw new AskError(LOST, true);
    if (!response.ok || response.body === null) throw await refused(response);

    const relay = new Relay();
    for await (const event of serverEvents(response.body)) {
      for (const said of relay.read(event)) {
        yield said;
        if (said.type === "error") return;
      }
    }
    if (!relay.finished) throw new AskError("The agent stopped without an answer. Ask again.");
  } catch (error) {
    if (limit.aborted && !signal.aborted) throw new AskError("The agent took too long, so the question was stopped.");
    if (error instanceof RunFailed) throw new AskError(describeRun(error), false);
    throw error;
  }
}

const REPLACED = "This repository has been analysed again since this page was loaded. Reload to see its map.";

async function credentialFor({ analysisId, commit }: AskBody): Promise<string> {
  const db = await createDatabaseClient();
  const { data: analysis, error } = await db.from("analyses").select("run_id, commit_sha, status").eq("id", analysisId).maybeSingle();
  if (error) throw new Error(`Reading the analysis failed: ${error.message}`);
  if (analysis === null) throw new AskError("This analysis isn't one this organization can see.");
  if (analysis.commit_sha !== commit || analysis.status !== "complete") throw new AskError(REPLACED);
  const { data: credential, error: mintError } = await db.rpc("mint_agent_credential", {
    p_analysis_id: analysisId,
    p_run_id: analysis.run_id,
  });
  if (mintError) throw new Error(`Making the agent's credential failed: ${mintError.message}`);
  // Its type says text; a run replaced since the read above gives null.
  if (!credential) throw new AskError(REPLACED);
  return credential;
}

/**
 * Who a conversation belongs to: one person, one organization, one map. Kept
 * on the agent's side as a hash, so a thread's id alone isn't enough to carry
 * on someone else's, and the agent's records don't say whose it is.
 */
async function conversationOwner({ analysisId, commit }: AskBody): Promise<string> {
  const { userId } = await auth();
  if (userId === null) throw new Error("A question was asked without a signed-in session.");
  return createHash("sha256")
    .update(JSON.stringify([userId, await requestingOrgId(), analysisId, commit]))
    .digest("hex");
}

async function openThread(owner: string, signal: AbortSignal): Promise<string> {
  const response = await call("/threads", soon(signal), { metadata: { clewvia_owner: owner } });
  if (!response.ok) throw await refused(response);
  const thread: unknown = await response.json();
  const id: unknown = typeof thread === "object" && thread !== null ? Reflect.get(thread, "thread_id") : undefined;
  if (typeof id !== "string") throw new Error("The agent server opened a conversation without an id");
  return id;
}

async function ownThread(id: string, owner: string, signal: AbortSignal): Promise<string> {
  const response = await call(`/threads/${id}`, soon(signal));
  if (response.status === 404) throw new AskError(LOST, true);
  if (!response.ok) throw await refused(response);
  const thread: { metadata?: { clewvia_owner?: unknown } | null } = await response.json();
  // Said the same way as one that isn't there: whose it is isn't theirs to learn.
  if (thread.metadata?.clewvia_owner !== owner) throw new AskError(LOST, true);
  return id;
}

function soon(signal: AbortSignal): AbortSignal {
  return AbortSignal.any([signal, AbortSignal.timeout(REPLY_MS)]);
}

/** A question carries a credential, so it only goes unencrypted to an agent on this machine. */
function agentUrl(path: string): URL {
  const url = URL.canParse(AGENT_URL) ? new URL(path, AGENT_URL) : null;
  if (url?.protocol === "https:" || (url?.protocol === "http:" && THIS_MACHINE.includes(url.hostname))) return url;
  throw new AskError("AGENT_URL in .env.local has to be an https address, or http on this machine.");
}

async function call(path: string, signal: AbortSignal, body?: object): Promise<Response> {
  const url = agentUrl(path);
  try {
    return await fetch(url, {
      method: body === undefined ? "GET" : "POST",
      headers: { accept: "application/json, text/event-stream", "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      // The body carries the credential, so it goes to this address or nowhere.
      redirect: "error",
      signal,
    });
  } catch (error) {
    if (signal.aborted && !(signal.reason instanceof DOMException && signal.reason.name === "TimeoutError")) throw error;
    console.error("The agent can't be reached:", error);
    throw new AskError(
      "The agent isn't running. Start it with npm run dev in clewvia-agent, then ask again. Everything else here works without it.",
    );
  }
}

async function refused(response: Response): Promise<Error> {
  return new Error(`The agent server answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
}

/** The run's own message goes to the log; a person gets the one thing they can act on. */
function describeRun(error: RunFailed): string {
  console.error("The agent's run failed:", error.message);
  if (/\b429\b|quota|rate limit/i.test(error.message)) {
    return "The model's limit for this key is used up for now, so the agent can't answer. Explanations use a different model, with its own limit.";
  }
  return "The agent failed partway through, so there's no answer. Ask again.";
}
