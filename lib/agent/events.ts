// What the browser hears while a question is being answered: one JSON object
// a line. Written here rather than passed through, so nothing of the agent's
// own traffic reaches the browser unless it's one of these.

export const LOOKUPS = [
  "summarise_repository",
  "find_files",
  "list_files_by_role",
  "get_neighbours",
  "walk_imports",
  "list_routes",
  "pull_request_reach",
] as const;
export type LookupName = (typeof LOOKUPS)[number];

export interface LookupStep {
  id: string;
  lookup: LookupName;
  /** What it was asked for: a path, a role, some text. Empty when it takes nothing. */
  about: string;
  direction: "dependents" | "dependencies" | null;
}

export type AskEvent =
  /** The conversation this question is part of, to send with the next one. */
  | { type: "thread"; thread: string }
  | ({ type: "lookup" } & LookupStep)
  | { type: "result"; id: string; ok: boolean; note: string }
  /** The answer as it's written. A new `message` starts it again. */
  | { type: "text"; message: string; text: string }
  | { type: "answer"; text: string }
  /** The question ended without an answer. `forget` when its conversation can't be carried on. */
  | { type: "error"; error: string; forget?: boolean };

export interface AskBody {
  analysisId: string;
  /** The commit of the map on screen. */
  commit: string;
  question: string;
  selected: { kind: "file" | "folder"; path: string } | null;
  /** The pull request shown on the map, if one is. */
  pullRequest: number | null;
  thread: string | null;
}

export const MOST_QUESTION_CHARS = 2000;
export const NDJSON = "application/x-ndjson";
