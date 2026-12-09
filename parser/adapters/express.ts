import type { Adapter } from "./index";
import { rootDependsOn } from "./syntax";
import type { Role } from "./taxonomy";

// Express fixes no structure of its own, so what a file is comes from the
// folder it sits in, by the names the generators and the tutorials settled on.
// Repositories split on singular and plural (route/routes, model/models), and
// each form is listed rather than guessed from the other.
//
// Routes aren't read at all. They're put together when the app starts, from
// routers mounted on routers, paths held in variables and chains of
// middleware, and a route that has to be pieced together by inference is
// left out. The adapter says so by extracting nothing.

const FOLDER_ROLES = new Map<string, Role>([
  ["route", "router"],
  ["routes", "router"],
  ["router", "router"],
  ["routers", "router"],
  ["controller", "controller"],
  ["controllers", "controller"],
  ["service", "service"],
  ["services", "service"],
  ["repository", "repository"],
  ["repositories", "repository"],
  ["model", "model"],
  ["models", "model"],
  ["middleware", "middleware"],
  ["middlewares", "middleware"],
]);

/**
 * Whatever sits under one of these belongs to the test runner. A mocha suite's
 * test/controllers/users.js is a test of a controller, not one, and a file
 * that can't be told is left unclassified.
 */
const TEST_FOLDERS = new Set(["test", "tests", "spec", "specs"]);

/** The innermost folder with a conventional name wins: routes/middleware/auth.js is middleware. */
function folderRole(path: string): Role | null {
  const folders = path.split("/").slice(0, -1).map((folder) => folder.toLowerCase());
  if (folders.some((folder) => TEST_FOLDERS.has(folder))) return null;
  for (let i = folders.length - 1; i >= 0; i--) {
    const role = FOLDER_ROLES.get(folders[i]);
    if (role !== undefined) return role;
  }
  return null;
}

export const express: Adapter = {
  name: "express",

  detects: (root) => rootDependsOn(root, ["express"]),

  read(_root, sources) {
    const roles = new Map<string, Role>();
    for (const { path } of sources) {
      const role = folderRole(path);
      if (role !== null) roles.set(path, role);
    }
    // Nothing is loaded by where it sits: a file in routes/ does nothing until
    // the app requires it, so a file nothing requires really is unused.
    return { entries: new Set(), roles, routes: [], routesNotExtracted: [] };
  },
};
