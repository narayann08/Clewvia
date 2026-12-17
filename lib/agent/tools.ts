import type { ChatCompletionFunctionTool } from "openai/resources/chat/completions";
import type { StoredGraph } from "@/lib/analyses";
import { PullRequestError, readPullRequest } from "@/lib/pull-request/github";
import type { RepositoryName } from "@/lib/repository-address";
import { LOOKUPS, type LookupName } from "./events";
import { answerLookup, pullRequestReach, type LookupAnswer } from "./lookups";

// The seven lookups, as the model is offered them, and what runs when it calls
// one. Every lookup is bound to one analysis's graph before the model is
// involved: none takes an analysis, so nothing written in a repository can
// point the agent at another one.

const PATH = { type: "string", description: "A file's full path, exactly as another lookup returned it." };
const NOTHING = { type: "object", properties: {} };

const DESCRIPTIONS: Record<LookupName, { description: string; parameters: Record<string, unknown> }> = {
  summarise_repository: {
    description:
      "The whole repository at a glance: its framework, how many files and imports, how many files have each role, the most imported files, files nothing imports, import cycles, very long files, and what could not be read. Start here for a question about the repository as a whole, or to learn which roles it has.",
    parameters: NOTHING,
  },
  find_files: {
    description:
      "Files whose path contains this text, ignoring case. It searches paths only, never what is inside a file. Use one short word at a time, such as 'auth', and try another word if it finds nothing.",
    parameters: {
      type: "object",
      properties: { text: { type: "string", description: "Part of a file or folder name." } },
      required: ["text"],
    },
  },
  list_files_by_role: {
    description:
      "Every file with one role, such as 'service', 'controller', 'middleware' or 'unclassified'. Each file says whether a framework convention gave it the role or a model suggested it.",
    // Not a list of the roles: the lookup owns that, and answers an unknown one with those this repository has.
    parameters: {
      type: "object",
      properties: { role: { type: "string", description: "A role as summarise_repository names it." } },
      required: ["role"],
    },
  },
  get_neighbours: {
    description: "The files one file imports, and the files that import it. Direct imports only.",
    parameters: { type: "object", properties: { path: PATH }, required: ["path"] },
  },
  walk_imports: {
    description:
      "Every file within two steps of one file, following imports in one direction, with how many steps away each is. Use it for what a change to a file could affect ('dependents') or what a file relies on ('dependencies').",
    parameters: {
      type: "object",
      properties: {
        path: PATH,
        direction: {
          type: "string",
          enum: ["dependents", "dependencies"],
          description: "'dependents': files that import it, then files that import those. 'dependencies': the other way.",
        },
      },
      required: ["path", "direction"],
    },
  },
  list_routes: {
    description:
      "The route table: each route's method, pattern, file and line, and the routes that could not be fully worked out. It says when routes are not read for this framework, which is different from there being none.",
    parameters: NOTHING,
  },
  pull_request_reach: {
    description:
      "What one pull request of this repository touches: the files it changes, which of them are on the map (each with its role and routes), the ones that aren't and why, and every file that imports a changed file, up to two steps away, with its role and routes. Use it for any question about a pull request, such as what it touches or which of those files are routes.",
    parameters: {
      type: "object",
      properties: { number: { type: "integer", description: "The pull request's number, without the #." } },
      required: ["number"],
    },
  },
};

export const TOOLS: ChatCompletionFunctionTool[] = LOOKUPS.map((name) => ({
  type: "function",
  function: { name, ...DESCRIPTIONS[name] },
}));

/** A lookup that couldn't be answered at all, as against one that answered "not found". */
export class LookupFailed extends Error {}

/** What a lookup was asked, in the words answerLookup takes. Kept so the agent's eval can check what was looked at. */
export interface Looked {
  lookup: string;
  params: URLSearchParams;
  status: number;
  body: string;
}

export interface Analysis {
  graph: StoredGraph;
  /** The commit the map is of. */
  commit: string;
  repository: RepositoryName;
}

export type LookUp = (name: LookupName, args: Record<string, unknown>) => Promise<Looked>;

/**
 * The lookups for one analysis. Pure apart from the one that asks GitHub,
 * which always asks about this analysis's repository: the model names a
 * number, never where.
 */
export function lookupsFor({ graph, commit, repository }: Analysis): LookUp {
  return async (name, args) => {
    const [lookup, params] = request(name, args);
    let answer: LookupAnswer | null;
    if (name === "pull_request_reach") {
      answer = await pullRequest(graph, commit, repository, args.number);
    } else {
      answer = answerLookup(graph, lookup, params);
    }
    if (answer === null) throw new LookupFailed("there is no such lookup");
    return { lookup, params, status: answer.status, body: JSON.stringify(answer.body) };
  };
}

/** The model's arguments as answerLookup's question. A missing or wrong one gets the lookup's own answer about it. */
function request(name: LookupName, args: Record<string, unknown>): [string, URLSearchParams] {
  const text = (key: string) => (typeof args[key] === "string" ? args[key] : "");
  switch (name) {
    case "summarise_repository":
      return ["summary", new URLSearchParams()];
    case "find_files":
      return ["files", new URLSearchParams({ text: text("text") })];
    case "list_files_by_role":
      return ["roles", new URLSearchParams({ role: text("role") })];
    case "get_neighbours":
      return ["neighbours", new URLSearchParams({ path: text("path") })];
    case "walk_imports":
      return ["reach", new URLSearchParams({ path: text("path"), direction: text("direction") })];
    case "list_routes":
      return ["routes", new URLSearchParams()];
    case "pull_request_reach":
      return ["pull-request", new URLSearchParams({ number: String(args.number) })];
  }
}

async function pullRequest(
  graph: StoredGraph,
  commit: string,
  repository: RepositoryName,
  number: unknown,
): Promise<LookupAnswer> {
  if (typeof number !== "number" || !Number.isSafeInteger(number) || number < 1) {
    return { status: 400, body: { error: "Give the pull request's number." } };
  }
  try {
    const { pullRequest } = await readPullRequest(repository, number);
    return pullRequestReach(graph, commit, pullRequest);
  } catch (error) {
    if (!(error instanceof PullRequestError)) throw error;
    // No such pull request is an answer the model can act on; GitHub being unreachable isn't.
    if (error.notFound) return { status: 404, body: { error: error.message } };
    throw new LookupFailed(error.message);
  }
}
