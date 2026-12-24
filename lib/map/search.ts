import { compareStrings } from "./fold";

// Finding a file by typing part of its path. What was typed has to be in the
// path, letter case aside: nothing is corrected or guessed at.

export interface Found {
  /** The best first, no more than were asked for. */
  paths: string[];
  /** How many match in all. */
  total: number;
}

/** How closely a file's own name answers one word. Lower is closer. */
function distance(name: string, word: string): number {
  if (name === word || name.startsWith(`${word}.`)) return 0;
  if (name.startsWith(word)) return 1;
  return name.includes(word) ? 2 : 3;
}

/** The files whose path holds every word of the query, in any order. Null while there's no word in it yet. */
export function findFiles(paths: readonly string[], query: string, limit: number): Found | null {
  // As it's written in an import or copied from a Windows terminal.
  const words = query
    .toLowerCase()
    .replaceAll("\\", "/")
    .split(/\s+/)
    .map((word) => word.replace(/^\.?\//, ""))
    .filter((word) => word !== "");
  if (words.length === 0) return null;

  const matches = paths.flatMap((path) => {
    const lower = path.toLowerCase();
    if (!words.every((word) => lower.includes(word))) return [];
    const name = lower.slice(lower.lastIndexOf("/") + 1);
    return [{ path, distance: Math.min(...words.map((word) => distance(name, word))) }];
  });
  matches.sort((a, b) => a.distance - b.distance || a.path.length - b.path.length || compareStrings(a.path, b.path));
  return { paths: matches.slice(0, limit).map((m) => m.path), total: matches.length };
}
