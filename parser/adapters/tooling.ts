// Files a tool loads by name, in any repository whatever its framework. None
// of them is reached by an import, so the import graph can't show what uses
// them; this is how they're told apart from files nothing uses.

/**
 * vite.config.ts, tailwind.config.js, eslint.config.mjs: the tool finds it by
 * name, in the folder it runs from, which is the repository's root or a
 * package's. Anywhere else the same name is just a file.
 */
const CONFIG = /\.config\.[cm]?[jt]s$/;
/** .eslintrc.js, .prettierrc.cjs: the older form of the same thing. */
const RC_FILE = /^\.[\w-]+rc\.[cm]?[jt]s$/;
/** Found by the test runner's own pattern. */
const TEST = /\.(test|spec)\.[cm]?[jt]sx?$/;
const TEST_FOLDER = "__tests__";
/** The TypeScript compiler loads declarations through tsconfig, not imports. */
const DECLARATION = /\.d\.[cm]?ts$/;

/** packageRoots: folders holding a package.json, relative to the root, "." for the root itself. */
export function loadedByTool(path: string, packageRoots: ReadonlySet<string>): boolean {
  const segments = path.split("/");
  const name = segments[segments.length - 1];
  const folder = segments.length === 1 ? "." : segments.slice(0, -1).join("/");
  return (
    (CONFIG.test(name) && (folder === "." || packageRoots.has(folder))) ||
    RC_FILE.test(name) ||
    TEST.test(name) ||
    DECLARATION.test(name) ||
    segments.slice(0, -1).includes(TEST_FOLDER)
  );
}
