import type { Edge } from "./contract";
import { compareStrings } from "./paths";

// Pure functions over a file list and an edge list. Nothing to fetch, nothing
// to mock.

/**
 * One edge per source, target and kind. A file that imports another twice, or
 * imports a type and a value from it separately, still has one edge of that
 * kind to it.
 */
export function dedupeEdges(edges: readonly Edge[]): Edge[] {
  const seen = new Map<string, Edge>();
  for (const edge of edges) {
    const key = `${edge.source}\0${edge.target}\0${edge.kind}`;
    if (!seen.has(key)) seen.set(key, edge);
  }
  return [...seen.values()].sort(
    (a, b) =>
      compareStrings(a.source, b.source) ||
      compareStrings(a.target, b.target) ||
      compareStrings(a.kind, b.kind),
  );
}

/**
 * Fan-in is how many distinct files import a file, fan-out how many distinct
 * files it imports. Counted over source-target pairs, so an import and a
 * re-export of the same file count once.
 */
export function fanCounts(
  paths: readonly string[],
  edges: readonly Edge[],
): Map<string, { fanIn: number; fanOut: number }> {
  const importers = new Map<string, Set<string>>(paths.map((p) => [p, new Set()]));
  const imported = new Map<string, Set<string>>(paths.map((p) => [p, new Set()]));
  for (const edge of edges) {
    importers.get(edge.target)?.add(edge.source);
    imported.get(edge.source)?.add(edge.target);
  }
  return new Map(
    paths.map((p) => [p, { fanIn: importers.get(p)?.size ?? 0, fanOut: imported.get(p)?.size ?? 0 }]),
  );
}
