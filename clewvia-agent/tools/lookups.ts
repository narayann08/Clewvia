import { tool, type ToolRuntime } from "langchain";
import { z } from "zod";
import type { AgentContext } from "../context";
import { lookUp } from "./app";

type Runtime = ToolRuntime<unknown, AgentContext>;

const path = z.string().min(1).describe("A file's full path, exactly as another lookup returned it.");

const summariseRepository = tool((_: Record<string, never>, runtime: Runtime) => lookUp(runtime, "summary"), {
  name: "summarise_repository",
  description:
    "The whole repository at a glance: its framework, how many files and imports, how many files have each role, the most imported files, files nothing imports, import cycles, very long files, and what could not be read. Start here for a question about the repository as a whole, or to learn which roles it has.",
  schema: z.object({}),
});

const findFiles = tool(({ text }: { text: string }, runtime: Runtime) => lookUp(runtime, "files", { text }), {
  name: "find_files",
  description:
    "Files whose path contains this text, ignoring case. It searches paths only, never what is inside a file. Use one short word at a time, such as 'auth', and try another word if it finds nothing.",
  schema: z.object({ text: z.string().min(1).describe("Part of a file or folder name.") }),
});

const listFilesByRole = tool(({ role }: { role: string }, runtime: Runtime) => lookUp(runtime, "roles", { role }), {
  name: "list_files_by_role",
  description:
    "Every file with one role, such as 'service', 'controller', 'middleware' or 'unclassified'. Each file says whether a framework convention gave it the role or a model suggested it.",
  // Not a list of the roles: the app owns that, and answers an unknown one with those this repository has.
  schema: z.object({ role: z.string().min(1).describe("A role as summarise_repository names it.") }),
});

const getNeighbours = tool(({ path }: { path: string }, runtime: Runtime) => lookUp(runtime, "neighbours", { path }), {
  name: "get_neighbours",
  description: "The files one file imports, and the files that import it. Direct imports only.",
  schema: z.object({ path }),
});

const walkImports = tool(
  ({ path, direction }: { path: string; direction: "dependents" | "dependencies" }, runtime: Runtime) =>
    lookUp(runtime, "reach", { path, direction }),
  {
    name: "walk_imports",
    description:
      "Every file within two steps of one file, following imports in one direction, with how many steps away each is. Use it for what a change to a file could affect ('dependents') or what a file relies on ('dependencies').",
    schema: z.object({
      path,
      direction: z
        .enum(["dependents", "dependencies"])
        .describe("'dependents': files that import it, then files that import those. 'dependencies': the other way."),
    }),
  },
);

const listRoutes = tool((_: Record<string, never>, runtime: Runtime) => lookUp(runtime, "routes"), {
  name: "list_routes",
  description:
    "The route table: each route's method, pattern, file and line, and the routes that could not be fully worked out. It says when routes are not read for this framework, which is different from there being none.",
  schema: z.object({}),
});

const pullRequestReach = tool(
  ({ number }: { number: number }, runtime: Runtime) => lookUp(runtime, "pull-request", { number: String(number) }),
  {
    name: "pull_request_reach",
    description:
      "What one pull request of this repository touches: the files it changes, which of them are on the map (each with its role and routes), the ones that aren't and why, and every file that imports a changed file, up to two steps away, with its role and routes. Use it for any question about a pull request, such as what it touches or which of those files are routes.",
    schema: z.object({ number: z.number().int().min(1).describe("The pull request's number, without the #.") }),
  },
);

export const lookups = [
  summariseRepository,
  findFiles,
  listFilesByRole,
  getNeighbours,
  walkImports,
  listRoutes,
  pullRequestReach,
];
