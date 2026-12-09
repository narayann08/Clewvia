import type { Adapter } from "./index";
import { rootDependsOn } from "./syntax";
import type { Role } from "./taxonomy";

// React's conventions are two naming rules, and Next.js uses the same two for
// every file its own conventions don't name.

/** useAuth.ts, use-auth.ts: React's rule that a hook's name starts with "use". */
const HOOK = /^use([A-Z0-9]|-[a-z0-9])/;
/** JSX lives in .jsx and .tsx files. A .js file with JSX in it isn't named by this, and stays unclassified. */
const JSX_FILE = /\.[jt]sx$/;

export function reactRole(path: string): Extract<Role, "component" | "hook"> | null {
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (HOOK.test(name)) return "hook";
  if (JSX_FILE.test(name)) return "component";
  return null;
}

export const react: Adapter = {
  name: "react",

  detects: (root) => rootDependsOn(root, ["react"]),

  read(_root, sources) {
    const roles = new Map<string, Role>();
    for (const { path } of sources) {
      const role = reactRole(path);
      if (role !== null) roles.set(path, role);
    }
    // Nothing in React is loaded by where it sits, and routes, where there
    // are any, are assembled at runtime from components.
    return { entries: new Set(), roles, routes: [], routesNotExtracted: [] };
  },
};
