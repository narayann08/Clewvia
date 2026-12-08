import { realpathSync, statSync } from "node:fs";
import path from "node:path";
import { ts } from "ts-morph";

/**
 * One of the repository's own files as text, or undefined. Links are followed,
 * but a file whose real path leaves the root, or that isn't a regular file (a
 * device, a pipe), is never read: a committed link to /dev/zero would
 * otherwise be read until memory runs out.
 */
export function readRepositoryFile(root: string, file: string): string | undefined {
  try {
    // Compared as the filesystem's own paths, never rewritten: on Linux a
    // backslash is part of a name, and turning it into a separator could
    // make a path outside the root look inside it.
    const real = realpathSync.native(file);
    const fromRoot = path.relative(realpathSync.native(root), real);
    if (path.isAbsolute(fromRoot) || fromRoot === ".." || fromRoot.startsWith(`..${path.sep}`)) return undefined;
    if (!statSync(real).isFile()) return undefined;
    // TypeScript's own reader, so a config saved as UTF-16 decodes as it does for the compiler.
    return ts.sys.readFile(real);
  } catch {
    return undefined;
  }
}
