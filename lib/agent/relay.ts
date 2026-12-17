import { LOOKUPS, type AskEvent, type LookupName } from "./events";

// Reads the agent server's stream and says what happened in our own words.
// Pure, apart from remembering what it has already said.
//
// Two of its streams are used. "messages" carries the answer as it's written
// and each result as it lands; "updates" carries each finished step, which is
// where a tool call first appears whole.

/** One server-sent event, its data parsed. */
export interface ServerEvent {
  event: string;
  data: unknown;
}

/** Splits a body into server-sent events. */
export async function* serverEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<ServerEvent> {
  const decoder = new TextDecoder();
  const reader = body.getReader();
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      text += done ? decoder.decode() : decoder.decode(value, { stream: true });
      // A \r at the very end may be half of a \r\n, so it waits for the next piece.
      const blocks = (done ? `${text}\n\n` : text).split(/\r?\n\r?\n/);
      text = blocks.pop() ?? "";
      for (const block of blocks) {
        const event = readBlock(block);
        if (event !== null) yield event;
      }
      if (done) return;
    }
  } finally {
    // Left early: nothing more is wanted from the other end.
    await reader.cancel().catch(() => undefined);
  }
}

function readBlock(block: string): ServerEvent | null {
  let event = "message";
  const data: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
  }
  return data.length === 0 ? null : { event, data: JSON.parse(data.join("\n")) };
}

/** The agent server said the run failed. The message is its own, for the log and for telling which failure it was. */
export class RunFailed extends Error {}

export class Relay {
  private readonly asked = new Map<string, LookupName>();
  private readonly answered = new Set<string>();
  /** Whether any lookup came back. "Not found" did; one that failed didn't. */
  private cameBack = false;
  /** Set once the agent has answered, with something looked up first. */
  finished = false;

  read({ event, data }: ServerEvent): AskEvent[] {
    if (event === "error") throw new RunFailed(text(get(data, "message")) || text(get(data, "error")) || "no reason given");
    if (event === "messages") return this.message(Array.isArray(data) ? data[0] : undefined);
    if (event !== "updates" || typeof data !== "object" || data === null) return [];
    return Object.values(data).flatMap((update) => {
      const messages = get(update, "messages");
      return Array.isArray(messages) ? messages.flatMap((m) => this.step(m)) : [];
    });
  }

  /** A piece of a message, or a whole result. */
  private message(message: unknown): AskEvent[] {
    if (get(message, "type") === "tool") return this.result(message);
    const piece = text(get(message, "content"));
    const id = get(message, "id");
    // Words written before anything was looked up aren't shown: every answer
    // has at least one lookup above it that came back, or it isn't an answer.
    if (get(message, "type") !== "ai" || piece === "" || typeof id !== "string" || !this.cameBack) return [];
    return [{ type: "text", message: id, text: piece }];
  }

  /** A finished step: what the model asked for, what came back, or what it said last. */
  private step(message: unknown): AskEvent[] {
    if (get(message, "type") === "tool") return this.result(message);
    if (get(message, "type") !== "ai") return [];
    const calls = get(message, "tool_calls");
    if (Array.isArray(calls) && calls.length > 0) return calls.flatMap((call) => this.lookup(call));
    const said = text(get(message, "content")).trim();
    if (said === "") return [];
    if (this.asked.size === 0) {
      return [{ type: "error", error: "The agent answered without looking anything up, so its answer isn't shown. Ask again." }];
    }
    if (!this.cameBack) {
      return [{ type: "error", error: "None of the agent's lookups came back, so its answer isn't shown. Ask again." }];
    }
    this.finished = true;
    return [{ type: "answer", text: said }];
  }

  private lookup(call: unknown): AskEvent[] {
    const id = get(call, "id");
    const name = LOOKUPS.find((l) => l === get(call, "name"));
    if (typeof id !== "string" || name === undefined || this.asked.has(id)) return [];
    this.asked.set(id, name);
    const args = get(call, "args");
    const number = get(args, "number");
    const about =
      text(get(args, "path")) || text(get(args, "text")) || text(get(args, "role")) || (typeof number === "number" ? `#${number}` : "");
    const direction = get(args, "direction");
    return [
      {
        type: "lookup",
        id,
        lookup: name,
        about,
        direction: direction === "dependents" || direction === "dependencies" ? direction : null,
      },
    ];
  }

  /** Arrives on both streams; the first one counts. */
  private result(message: unknown): AskEvent[] {
    const id = get(message, "tool_call_id");
    if (typeof id !== "string" || this.answered.has(id)) return [];
    const lookup = this.asked.get(id);
    if (lookup === undefined) return [];
    this.answered.add(id);
    if (get(message, "status") === "error") return [{ type: "result", id, ok: false, note: "failed" }];
    this.cameBack = true;
    return [{ type: "result", id, ok: true, note: noteOn(lookup, parse(text(get(message, "content")))) }];
  }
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

/** A message's words, whether it came as a string or in parts. Anything that isn't words is left out. */
function text(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((part) => (get(part, "type") === "text" ? text(get(part, "text")) : "")).join("");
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
