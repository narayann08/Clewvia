// Files a tool loads by name, in any repository whatever its framework. None
// of them is reached by an import, so the import graph can't show what uses
// them; this is how they're told apart from files nothing uses.

/** vite.config.ts, tailwind.config.js, eslint.config.mjs: the tool finds it by name. */
const CONFIG = /\.config\.[cm]?[jt]s$/;
/** .eslintrc.js, .prettierrc.cjs: the older form of the same thing. */
const RC_FILE = /^\.[\w-]+rc\.[cm]?[jt]s$/;
/** Found by the test runner's own pattern. */
const TEST = /\.(test|spec)\.[cm]?[jt]sx?$/;
const TEST_FOLDER = "__tests__";
/** The TypeScript compiler loads declarations through tsconfig, not imports. */
const DECLARATION = /\.d\.[cm]?ts$/;

export function loadedByTool(path: string): boolean {
  const segments = path.split("/");
  const name = segments[segments.length - 1];
  return (
    CONFIG.test(name) ||
    RC_FILE.test(name) ||
    TEST.test(name) ||
    DECLARATION.test(name) ||
    segments.slice(0, -1).includes(TEST_FOLDER)
  );
}
