import type { Json } from "@/types/database";
import { LOOKUPS, type AskBody, type LookupStep } from "./events";

// What a conversation keeps between questions. Each turn holds what the panel
// shows and what the model is given back next time, so a reload shows the
// conversation as it was and the model still knows what "that" was. Pure.

/** A lookup as it ended. */
export type SavedStep = LookupStep & {
  result: { ok: boolean; note: string };
};

// Types rather than interfaces throughout: only a type can be stored as Json.

/** What the panel shows of an answered question. */
export type ShownTurn = {
  question: string;
  selected: AskBody["selected"];
  steps: SavedStep[];
  answer: string;
};

/**
 * The model's side of a question, as it happened. A lookup the model asked for
 * carries Gemini's signature for it: a later question that leaves it out is
 * refused, so it's kept as it came.
 */
export type SavedMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; calls: SavedCall[] }
  | { role: "tool"; id: string; content: string };

export type SavedCall = {
  id: string;
  name: string;
  arguments: string;
  signature: string | null;
};

export type SavedTurn = ShownTurn & {
  messages: SavedMessage[];
};

/**
 * The row's turns, checked. The person whose conversation it is can write the
 * row without the app, so nothing in it is trusted to be the right shape or size.
 */
export function readTurns(stored: Json): SavedTurn[] {
  if (!Array.isArray(stored)) throw new Error("A stored conversation isn't a list of turns");
  return stored.map(readTurn);
}

export function shown({ question, selected, steps, answer }: SavedTurn): ShownTurn {
  return { question, selected, steps, answer };
}

/** What the model is given of earlier questions, in characters. It's sent again with every model call. */
const MOST_REMEMBERED_CHARS = 40_000;

/**
 * The turns with only as much of the model's side as it's given back, newest
 * first. A turn's messages stay whole, so a lookup is never parted from its
 * result. Where they're too big for the room left, the question and the answer
 * stay, which still say what "that" was; and where even those don't fit,
 * nothing does. What the panel shows of a turn is never touched.
 */
export function withinMemory(turns: readonly SavedTurn[]): SavedTurn[] {
  let room = MOST_REMEMBERED_CHARS;
  return turns
    .toReversed()
    .map((turn) => {
      const words = turn.messages.filter((m) => m.role === "user" || (m.role === "assistant" && m.calls.length === 0));
      const messages = [turn.messages, words].find((some) => JSON.stringify(some).length <= room) ?? [];
      // An older turn is never remembered past one that didn't fit.
      room = messages.length === 0 ? 0 : room - JSON.stringify(messages).length;
      return { ...turn, messages };
    })
    .toReversed();
}

function readTurn(value: Json): SavedTurn {
  const { question, selected, steps, answer, messages } = fields(value);
  if (typeof question !== "string" || typeof answer !== "string" || !Array.isArray(steps) || !Array.isArray(messages)) {
    throw new Error("A stored turn is missing its question, steps, answer or messages");
  }
  return { question, selected: readSelected(selected), steps: steps.map(readStep), answer, messages: messages.map(readMessage) };
}

function readSelected(value: Json | undefined): AskBody["selected"] {
  if (value === null) return null;
  const { kind, path } = fields(value);
  if ((kind !== "file" && kind !== "folder") || typeof path !== "string") throw new Error("A stored turn's selection is malformed");
  return { kind, path };
}

function readStep(value: Json): SavedStep {
  const { id, lookup, about, direction, result } = fields(value);
  const name = LOOKUPS.find((l) => l === lookup);
  const { ok, note } = fields(result ?? null);
  if (
    typeof id !== "string" ||
    name === undefined ||
    typeof about !== "string" ||
    (direction !== null && direction !== "dependents" && direction !== "dependencies") ||
    typeof ok !== "boolean" ||
    typeof note !== "string"
  ) {
    throw new Error("A stored lookup is malformed");
  }
  return { id, lookup: name, about, direction, result: { ok, note } };
}

function readMessage(value: Json): SavedMessage {
  const { role, content, calls, id } = fields(value);
  if (typeof content !== "string") throw new Error("A stored message has no content");
  if (role === "user") return { role, content };
  if (role === "tool" && typeof id === "string") return { role, id, content };
  if (role === "assistant" && Array.isArray(calls)) return { role, content, calls: calls.map(readCall) };
  throw new Error("A stored message is malformed");
}

function readCall(value: Json): SavedCall {
  const { id, name, arguments: args, signature } = fields(value);
  if (typeof id !== "string" || typeof name !== "string" || typeof args !== "string" || (signature !== null && typeof signature !== "string")) {
    throw new Error("A stored lookup call is malformed");
  }
  return { id, name, arguments: args, signature };
}

function fields(value: Json | undefined): { [key: string]: Json | undefined } {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
}
