import { traceable } from "langsmith/traceable";
import { tracing } from "@/lib/ai/tracing";
import type { SavedMessage, SavedStep } from "./conversation";
import { AnsweredUnlooked, AskError } from "./errors";
import { LOOKUPS, type AskEvent, type LookupName } from "./events";
import type { LookupAnswer } from "./lookups";
import { callModel } from "./model";
import { LookupFailed, type LookUp } from "./tools";

// The agent: the model, the seven lookups, and a loop between them. The model
// asks for lookups, gets their results, and asks again until it answers in
// words. Everything said on the way is reported as it happens, in our own
// events, so the browser hears nothing of the model's own traffic.

/** Model calls in one question. More than this and it's going round in circles. */
const MOST_CALLS = 12;
/** Lookups in one question. One reply can ask for any number, and some of them ask GitHub. */
const MOST_LOOKUPS = 20;
// Past this the answer would be cut, and a half-read result is worse than none.
const MAX_RESULT_CHARS = 60_000;

/** One lookup and what it returned. Kept so the agent's eval can check what was looked at. */
export interface Looked {
  lookup: LookupName;
  args: Record<string, unknown>;
  found: LookupAnswer["found"];
  /** What the model read. */
  content: string;
}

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

    // No lookups asked for: this is the answer, if it's one that may be shown.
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
      if (steps.length >= MOST_LOOKUPS) {
        // Every lookup asked for needs a reply, or the model's next call is refused.
        messages.push({ role: "tool", id: asked.id, content: "Error: this question has used all its lookups. Answer from what you have, and say what you didn't get to look up." });
        continue;
      }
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

/**
 * One lookup, as its own run inside the question's, named for the lookup. A
 * failure is told to the model rather than thrown, so it can try another way.
 */
function runLookup(
  name: LookupName,
  args: Record<string, unknown>,
  lookUp: LookUp,
  looked: Question["looked"],
): Promise<{ ok: boolean; note: string; content: string }> {
  const run = traceable(
    async (asked: Record<string, unknown>) => {
      try {
        const { found, body, note } = await lookUp(name, asked);
        const content = JSON.stringify(body);
        looked?.({ lookup: name, args: asked, found, content });
        if (content.length > MAX_RESULT_CHARS) {
          throw new LookupFailed("the result is too long to read; ask for something narrower");
        }
        return { ok: true, note, content };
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

/** The model writes a lookup's arguments as JSON. Null when what it wrote isn't an object. */
function readArguments(json: string): Record<string, unknown> | null {
  let value: unknown;
  try {
    value = JSON.parse(json === "" ? "{}" : json);
  } catch {
    return null;
  }
  return typeof value === "object" && value !== null && !Array.isArray(value) ? { ...value } : null;
}

/** What a lookup was about, for the line above the answer. */
function describeStep(args: Record<string, unknown>): { about: string; direction: SavedStep["direction"] } {
  const { path, text, role, number, direction } = args;
  const named = [path, text, role].find((arg) => typeof arg === "string" && arg !== "");
  return {
    about: typeof named === "string" ? named : typeof number === "number" ? `#${number}` : "",
    direction: direction === "dependents" || direction === "dependencies" ? direction : null,
  };
}
