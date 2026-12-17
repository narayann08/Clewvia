import { traceable } from "langsmith/traceable";
import { APIError } from "openai";
import type {
  ChatCompletionMessageFunctionToolCall,
  ChatCompletionMessageParam,
} from "openai/resources/chat/completions";
import { ai, checkAnsweredBy, MODELS } from "@/lib/ai/client";
import { describeFailure } from "@/lib/ai/failure";
import { tracing } from "@/lib/ai/tracing";
import type { SavedCall, SavedMessage, SavedStep } from "./conversation";
import { LOOKUPS, type AskEvent, type LookupName } from "./events";
import { INSTRUCTIONS } from "./instructions";
import { LookupFailed, TOOLS, type LookUp, type Looked } from "./tools";

// The agent: the model, the seven lookups, and a loop between them. The model
// asks for lookups, gets their results, and asks again until it answers in
// words. Everything said on the way is reported as it happens, in our own
// events, so the browser hears nothing of the model's own traffic.

/** Model calls in one question. More than this and it's going round in circles. */
const MOST_CALLS = 12;
// Past this the answer would be cut, and a half-read result is worse than none.
const MAX_RESULT_CHARS = 60_000;

/** A reason the person asking should read as it is. */
export class AskError extends Error {}

/** The model answered without a lookup above its answer. Its own class so the eval can count it. */
export class AnsweredUnlooked extends AskError {}

export interface Question {
  /** What the model remembers of the conversation so far. */
  history: readonly SavedMessage[];
  /** As the model gets it: with what's selected and shown on the map after it. */
  question: string;
  lookUp: LookUp;
  signal: AbortSignal;
  /** Called with each event as it happens. */
  emit: (event: AskEvent) => void;
  /** Called with each lookup's answer, for the eval to check. */
  looked?: (looked: Looked) => void;
}

export interface Answered {
  steps: SavedStep[];
  answer: string;
  /** The question, the lookups and the answer, in the model's words, to give back to it next time. */
  messages: SavedMessage[];
}

/**
 * Answers one question. One recorded run in LangSmith, with each model call and
 * each lookup inside it. Throws an AskError for anything worth saying.
 */
export const answerQuestion = traceable(answer, {
  name: "Ask",
  run_type: "chain",
  tracingEnabled: tracing,
  // The lookups are bound to a graph, which isn't worth a trace's space; the question is.
  processInputs: (inputs) => ({ question: inputs.question, messagesBefore: inputs.history.length }),
  processOutputs: (outputs) => ({ answer: outputs.answer, lookups: outputs.steps.length }),
});

async function answer({ history, question, lookUp, signal, emit, looked }: Question): Promise<Answered> {
  const messages: SavedMessage[] = [{ role: "user", content: question }];
  const steps: SavedStep[] = [];
  // Whether any lookup came back. "Not found" did; one that failed didn't.
  let cameBack = false;

  for (let call = 0; call < MOST_CALLS; call++) {
    const said = await callModel([...history, ...messages], call, signal, (message, text) => {
      // Words written before anything was looked up aren't shown: every answer
      // has at least one lookup above it that came back, or it isn't an answer.
      if (cameBack) emit({ type: "text", message, text });
    });
    messages.push({ role: "assistant", content: said.content, calls: said.calls });

    if (said.calls.length === 0) {
      const words = said.content.trim();
      if (words === "") throw new AskError("The agent stopped without an answer. Ask again.");
      if (steps.length === 0) {
        throw new AnsweredUnlooked("The agent answered without looking anything up, so its answer isn't shown. Ask again.");
      }
      if (!cameBack) throw new AskError("None of the agent's lookups came back, so its answer isn't shown. Ask again.");
      emit({ type: "answer", text: words });
      return { steps, answer: words, messages };
    }

    // One at a time, so they're listed in the order they ran.
    for (const asked of said.calls) {
      const name = LOOKUPS.find((l) => l === asked.name);
      const args = readArguments(asked.arguments);
      if (name === undefined || args === null) {
        // Not shown: it isn't one of the lookups, and nothing was looked up.
        messages.push({ role: "tool", id: asked.id, content: `Error: ${name === undefined ? "there is no such lookup" : "the arguments aren't a JSON object"}` });
        continue;
      }
      const step = { id: asked.id, lookup: name, ...describeStep(args) };
      emit({ type: "lookup", ...step });
      const result = await runLookup(name, args, lookUp, looked);
      if (result.ok) cameBack = true;
      steps.push({ ...step, result: { ok: result.ok, note: result.note } });
      emit({ type: "result", id: asked.id, ok: result.ok, note: result.note });
      messages.push({ role: "tool", id: asked.id, content: result.content });
    }
  }
  throw new AskError("The agent kept looking things up without answering, so it was stopped. Ask a narrower question.");
}

/** One lookup, as its own run inside the question's, named for the lookup. */
function runLookup(
  name: LookupName,
  args: Record<string, unknown>,
  lookUp: LookUp,
  looked: ((looked: Looked) => void) | undefined,
): Promise<{ ok: boolean; note: string; content: string }> {
  const run = traceable(
    async (asked: Record<string, unknown>) => {
      try {
        const answer = await lookUp(name, asked);
        looked?.(answer);
        if (answer.body.length > MAX_RESULT_CHARS) {
          throw new LookupFailed("the result is too long to read; ask for something narrower");
        }
        return { ok: true, note: noteOn(name, parse(answer.body)), content: answer.body };
      } catch (error) {
        if (!(error instanceof LookupFailed)) console.error(`The lookup ${name} failed:`, error);
        const reason = error instanceof LookupFailed ? error.message : "the lookup failed";
        return { ok: false, note: "failed", content: `Error: ${reason}` };
      }
    },
    { name, run_type: "tool", tracingEnabled: tracing },
  );
  return run(args);
}

interface Said {
  content: string;
  calls: SavedCall[];
}

/**
 * One model call, streamed. The first call of a question has to look
 * something up: the instructions ask for that too, but the model skips it for
 * a question it means to decline. After that it decides for itself.
 *
 * Google sometimes ends a stream partway. That gets one more try, as a new
 * message, so the words shown so far are replaced. A refusal with a status,
 * such as the daily limit, fails straight away: asking again wouldn't help.
 */
async function callModel(
  history: readonly SavedMessage[],
  call: number,
  signal: AbortSignal,
  onText: (message: string, text: string) => void,
): Promise<Said> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await streamOnce(history, call === 0, signal, (text) => onText(`${call}.${attempt}`, text));
    } catch (error) {
      if (signal.aborted) throw error;
      if (error instanceof AskError) throw error;
      const refused = error instanceof APIError && error.status !== undefined;
      if (refused || attempt > 0) throw new AskError(modelFailure(error));
      console.error("The model's stream broke off; asking once more:", error);
    }
  }
}

async function streamOnce(
  history: readonly SavedMessage[],
  first: boolean,
  signal: AbortSignal,
  onText: (text: string) => void,
): Promise<Said> {
  const stream = await ai.chat.completions.create(
    {
      model: MODELS.ask,
      stream: true,
      messages: [{ role: "system", content: INSTRUCTIONS }, ...history.map(toModel)],
      tools: TOOLS,
      tool_choice: first ? "required" : "auto",
    },
    { signal },
  );
  let content = "";
  // OpenAI sends a call in pieces, numbered. Gemini sends each whole, with its id and no number.
  const calls = new Map<string, SavedCall>();
  let checked = false;
  for await (const chunk of stream) {
    if (!checked) {
      checkAnsweredBy(MODELS.ask, chunk.model);
      checked = true;
    }
    const delta = chunk.choices[0]?.delta;
    if (delta === undefined) continue;
    if (delta.content) {
      content += delta.content;
      onText(delta.content);
    }
    for (const piece of delta.tool_calls ?? []) {
      const key = typeof piece.index === "number" ? `#${piece.index}` : (piece.id ?? "");
      const before = calls.get(key);
      const signature = text(get(get(get(piece, "extra_content"), "google"), "thought_signature"));
      calls.set(key, {
        id: before?.id || piece.id || "",
        name: (before?.name ?? "") + (piece.function?.name ?? ""),
        arguments: (before?.arguments ?? "") + (piece.function?.arguments ?? ""),
        signature: before?.signature ?? (signature === "" ? null : signature),
      });
    }
  }
  const whole = [...calls.values()];
  if (whole.some((c) => c.id === "" || c.name === "")) throw new Error("The model asked for a lookup without naming it");
  return { content, calls: whole };
}

/** A saved message as the model takes it. */
function toModel(message: SavedMessage): ChatCompletionMessageParam {
  switch (message.role) {
    case "user":
      return message;
    case "tool":
      return { role: "tool", tool_call_id: message.id, content: message.content };
    case "assistant":
      if (message.calls.length === 0) return { role: "assistant", content: message.content };
      return { role: "assistant", content: message.content || null, tool_calls: message.calls.map(toCall) };
  }
}

/** Gemini's own field rides along with the call; OpenAI's types don't name it. */
function toCall({ id, name, arguments: args, signature }: SavedCall): ChatCompletionMessageFunctionToolCall {
  const call: ChatCompletionMessageFunctionToolCall = { id, type: "function", function: { name, arguments: args } };
  return signature === null ? call : Object.assign(call, { extra_content: { google: { thought_signature: signature } } });
}

/** What a person reads when the model couldn't answer. The whole error goes to the log. */
function modelFailure(error: unknown): string {
  console.error("Asking the model failed:", error);
  const why = describeFailure(error);
  if (error instanceof APIError && error.status === 429) {
    return `${why}, so the agent can't answer. Explanations use a different model, with its own limit.`;
  }
  return `The agent couldn't get an answer from the model. ${why}.`;
}

function readArguments(json: string): Record<string, unknown> | null {
  const value = parse(json === "" ? "{}" : json);
  return typeof value === "object" && value !== null && !Array.isArray(value) ? { ...value } : null;
}

/** What a lookup was about, for the line above the answer. */
function describeStep(args: Record<string, unknown>): { about: string; direction: SavedStep["direction"] } {
  const { number, direction } = args;
  const about =
    text(args.path) || text(args.text) || text(args.role) || (typeof number === "number" ? `#${number}` : "");
  return { about, direction: direction === "dependents" || direction === "dependencies" ? direction : null };
}

/** What came back, in a few words. The figures are the lookup's own. */
function noteOn(lookup: LookupName, result: unknown): string {
  if (get(result, "error") !== undefined) return get(result, "rolesHere") === undefined ? "not found" : "none";
  if (lookup === "summarise_repository") return counted(get(result, "files"), "file");
  if (lookup === "get_neighbours") {
    const into = get(get(result, "importedBy"), "total");
    const out = get(get(result, "imports"), "total");
    return typeof into === "number" && typeof out === "number" ? `imported by ${into}, imports ${out}` : "";
  }
  if (lookup === "list_routes") {
    return get(result, "lookedFor") === false ? "not read for this framework" : counted(get(result, "total"), "route");
  }
  if (lookup === "pull_request_reach") {
    const changed = get(get(result, "changedFiles"), "total");
    const reached = get(get(result, "reach"), "total");
    return typeof changed === "number" && typeof reached === "number"
      ? `${counted(changed, "file")} changed, ${counted(reached, "file")} reached`
      : "";
  }
  return counted(get(result, "total"), "file");
}

function counted(value: unknown, noun: string): string {
  return typeof value === "number" ? `${value.toLocaleString("en-US")} ${noun}${value === 1 ? "" : "s"}` : "";
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function parse(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}

function get(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
}
