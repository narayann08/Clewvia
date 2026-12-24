import { isAnalysisId } from "@/lib/data/analyses";
import { ask } from "@/lib/agent/ask";
import { AskError } from "@/lib/agent/errors";
import { isSignedIn } from "@/lib/data/database";
import { RefusedError } from "@/lib/refusal";
import { MOST_QUESTION_CHARS, NDJSON, type AskBody, type AskEvent } from "@/lib/agent/events";

// A question for the agent, answered as a stream. proxy.ts has already turned
// away anybody who isn't signed in; checked again here, since a demo visitor
// must never reach the model.

// Vercel's limit on the free plan. The agent stops itself a minute before it.
export const maxDuration = 300;

export async function POST(request: Request) {
  const body = readBody(await request.json().catch(() => null));
  if (body === null) return Response.json({ error: "That isn't a question about a map." }, { status: 400 });
  if (!(await isSignedIn())) return Response.json({ error: "Asking needs an account." }, { status: 401 });

  // Ends when the browser goes away or presses Stop, whichever way that shows up.
  // On Vercel neither does unless vercel.json turns cancellation on for this route.
  const stop = new AbortController();
  const signal = AbortSignal.any([request.signal, stop.signal]);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: AskEvent) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      try {
        await ask(body, signal, (event) => {
          if (!signal.aborted) send(event);
        });
      } catch (error) {
        // Nobody is listening any more.
        if (signal.aborted) return;
        if (error instanceof RefusedError) {
          send({ type: "refused", refusal: error.refusal });
        } else if (error instanceof AskError) {
          send({ type: "error", error: error.message });
        } else {
          console.error("Asking the agent failed:", error);
          send({ type: "error", error: "Something went wrong while answering. Try again in a moment." });
        }
      } finally {
        if (!stop.signal.aborted) controller.close();
      }
    },
    cancel() {
      stop.abort();
    },
  });
  return new Response(stream, { headers: { "content-type": NDJSON, "cache-control": "no-store, no-transform" } });
}

const MOST_PATH_CHARS = 1000;

/** Types don't hold across the network. Null for anything the panel wouldn't have sent. */
function readBody(value: unknown): AskBody | null {
  const { analysisId, commit, question, selected, pullRequest } = fields(value);
  if (!isAnalysisId(analysisId) || typeof commit !== "string" || typeof question !== "string") return null;
  const asked = question.trim();
  if (asked === "" || asked.length > MOST_QUESTION_CHARS) return null;
  // It goes into the question.
  if (pullRequest !== null && !(typeof pullRequest === "number" && Number.isSafeInteger(pullRequest) && pullRequest >= 1)) {
    return null;
  }
  if (selected === null) return { analysisId, commit, question: asked, selected, pullRequest };
  const { kind, path } = fields(selected);
  if ((kind !== "file" && kind !== "folder") || typeof path !== "string") return null;
  if (path === "" || path.length > MOST_PATH_CHARS || /[\r\n]/.test(path)) return null;
  return { analysisId, commit, question: asked, selected: { kind, path }, pullRequest };
}

function fields(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? { ...value } : {};
}
