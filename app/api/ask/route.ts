import { isAnalysisId } from "@/lib/analyses";
import { ask, AskError } from "@/lib/agent/ask";
import { MOST_QUESTION_CHARS, NDJSON, type AskBody, type AskEvent } from "@/lib/agent/events";

// A question for the agent, answered as a stream. proxy.ts has already turned
// away anybody who isn't signed in.

export async function POST(request: Request) {
  const body = readBody(await request.json().catch(() => null));
  if (body === null) return Response.json({ error: "That isn't a question about a map." }, { status: 400 });

  // Ends when the browser goes away or presses Stop, whichever way that shows up.
  const stop = new AbortController();
  const signal = AbortSignal.any([request.signal, stop.signal]);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: AskEvent) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      try {
        for await (const event of ask(body, signal)) {
          if (signal.aborted) break;
          send(event);
        }
      } catch (error) {
        // Nobody is listening any more.
        if (signal.aborted) return;
        if (error instanceof AskError) {
          send({ type: "error", error: error.message, forget: error.forget });
        } else {
          console.error("Asking the agent failed:", error);
          send({ type: "error", error: "Something went wrong asking the agent. The server's log says what." });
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

const THREAD = /^[0-9a-f-]{36}$/i;
const MOST_PATH_CHARS = 1000;

/** Types don't hold across the network. Null for anything the panel wouldn't have sent. */
function readBody(value: unknown): AskBody | null {
  const { analysisId, commit, question, selected, pullRequest, thread } = fields(value);
  if (!isAnalysisId(analysisId) || typeof commit !== "string" || typeof question !== "string") return null;
  const asked = question.trim();
  if (asked === "" || asked.length > MOST_QUESTION_CHARS) return null;
  // It goes into the agent's address.
  if (thread !== null && (typeof thread !== "string" || !THREAD.test(thread))) return null;
  // It goes into the question.
  if (pullRequest !== null && !(typeof pullRequest === "number" && Number.isSafeInteger(pullRequest) && pullRequest >= 1)) {
    return null;
  }
  if (selected === null) return { analysisId, commit, question: asked, selected, pullRequest, thread };
  const { kind, path } = fields(selected);
  if ((kind !== "file" && kind !== "folder") || typeof path !== "string") return null;
  if (path === "" || path.length > MOST_PATH_CHARS || /[\r\n]/.test(path)) return null;
  return { analysisId, commit, question: asked, selected: { kind, path }, pullRequest, thread };
}

function fields(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? { ...value } : {};
}
