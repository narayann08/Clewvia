import path from "node:path";

// Every path inside the parser is absolute with forward slashes, or relative
// to the root with forward slashes. TypeScript reports paths that way on every
// platform, so comparing against its answers needs the same form.

export function toPosix(p: string): string {
  return p.replace(/\\/g, "/");
}

/** Joins like path.resolve, but returns forward slashes. */
export function resolvePath(from: string, to: string): string {
  return toPosix(path.resolve(from, to));
}

export function isInside(root: string, p: string): boolean {
  return p === root || p.startsWith(`${root}/`);
}

/** Relative to the root. Only for paths already known to be inside it. */
export function relativeTo(root: string, p: string): string {
  return p === root ? "." : p.slice(root.length + 1);
}

export function folderOf(relativePath: string): string {
  return path.posix.dirname(relativePath);
}

/** Code-point order, so output is identical on every machine and locale. */
export function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
