import { APIError } from "openai";
import type {
  ChatCompletionMessageFunctionToolCall,
  ChatCompletionMessageParam,
} from "openai/resources/chat/completions";
import { ai, checkAnsweredBy, MODELS } from "@/lib/ai/client";
import { describeFailure } from "@/lib/ai/failure";
import type { SavedCall, SavedMessage } from "./conversation";
import { AskError } from "./errors";
import { INSTRUCTIONS } from "./instructions";
import { TOOLS } from "./tools";

// One call to the agent's model: our messages in, its words and the lookups it
// asks for out. What's particular to Gemini, or to streaming, stays in here.

export interface Said {
  content: string;
  /** The lookups it wants. Empty when it has answered. */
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
export async function callModel(
  history: readonly SavedMessage[],
  call: number,
  signal: AbortSignal,
  onText: (message: string, text: string) => void,
): Promise<Said> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await streamOnce(history, call === 0, signal, (text) => onText(`${call}.${attempt}`, text));
    } catch (error) {
      if (signal.aborted || error instanceof AskError) throw error;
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
  let finished: string | null = null;
  for await (const chunk of stream) {
    if (!checked) {
      checkAnsweredBy(MODELS.ask, chunk.model);
      checked = true;
    }
    finished = chunk.choices[0]?.finish_reason ?? finished;
    const delta = chunk.choices[0]?.delta;
    if (delta === undefined) continue;
    if (delta.content) {
      content += delta.content;
      onText(delta.content);
    }
    for (const piece of delta.tool_calls ?? []) {
      const key = typeof piece.index === "number" ? `#${piece.index}` : (piece.id ?? "");
      const before = calls.get(key);
      calls.set(key, {
        id: before?.id || piece.id || "",
        name: (before?.name ?? "") + (piece.function?.name ?? ""),
        arguments: (before?.arguments ?? "") + (piece.function?.arguments ?? ""),
        signature: before?.signature ?? signatureOf(piece),
      });
    }
  }
  // The SDK ends a stopped stream without a word, as if the model had finished.
  signal.throwIfAborted();
  if (finished === "length") throw new AskError("The agent's answer ran too long and was cut off, so it isn't shown. Ask a narrower question.");
  if (finished === "content_filter") throw new AskError("Google's filter stopped the agent's answer. Ask it another way.");
  const whole = [...calls.values()];
  // A lookup that arrived whole can be run. Words with no end may be half an answer.
  if (finished === null && whole.length === 0) throw new Error("The answer ended before it was finished");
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

// Gemini signs each lookup it asks for, and refuses a later message that
// leaves the signature out. OpenAI's types don't name the field, so it's read
// with care on the way in and added on the way back.

function signatureOf(piece: object): string | null {
  const signature = get(get(get(piece, "extra_content"), "google"), "thought_signature");
  return typeof signature === "string" && signature !== "" ? signature : null;
}

function toCall({ id, name, arguments: args, signature }: SavedCall): ChatCompletionMessageFunctionToolCall {
  const call: ChatCompletionMessageFunctionToolCall = { id, type: "function", function: { name, arguments: args } };
  return signature === null ? call : Object.assign(call, { extra_content: { google: { thought_signature: signature } } });
}

function get(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
}

/** What a person reads when the model couldn't answer. The whole error goes to the log. */
function modelFailure(error: unknown): string {
  console.error("Asking the model failed:", error);
  // Some reasons come with their own full stop.
  const why = describeFailure(error).replace(/\.+$/, "");
  if (error instanceof APIError && error.status === 429) {
    return `The agent can't answer right now. ${why}. Explanations use a different model, with its own limit.`;
  }
  return `The agent couldn't get an answer from the model. ${why}.`;
}
