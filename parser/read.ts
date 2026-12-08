import { readFileSync, realpathSync, statSync } from "node:fs";
import { isInside, toPosix } from "./paths";

/**
 * One of the repository's own files as text, or undefined. Links are followed,
 * but a file whose real path leaves the root, or that isn't a regular file (a
 * device, a pipe), is never read: a committed link to /dev/zero would
 * otherwise be read until memory runs out. `root` must be a real path.
 */
export function readRepositoryFile(root: string, file: string): string | undefined {
  try {
    const real = toPosix(realpathSync.native(file));
    if (!isInside(root, real) || !statSync(real).isFile()) return undefined;
    return readFileSync(real, "utf8");
  } catch {
    return undefined;
  }
}
