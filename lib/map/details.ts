import type { Edge, ParsedFile } from "@/parser/contract";
import { compareStrings } from "./fold";

// What the detail pane says about the repository and about one file. Pure:
// everything here is arithmetic over the file and edge lists the browser
// already holds, so selecting something never waits on the network.

export interface RepositorySummary {
  files: number;
  /** Files with no role, from a convention or the model. */
  unclassified: number;
  /** Distinct file-to-file imports: the parser's lines before folding merges any. */
  imports: number;
  /** Every file something imports, most importers first. */
  imported: ParsedFile[];
  /**
   * Every file nothing imports, the ones importing most first: a file that
   * reaches further into the repository is a better place to start reading.
   */
  unimported: ParsedFile[];
}

export function summarise(files: readonly ParsedFile[]): RepositorySummary {
  const byPath = (a: ParsedFile, b: ParsedFile) => compareStrings(a.path, b.path);
  return {
    files: files.length,
    unclassified: files.filter((f) => f.role === null).length,
    imports: files.reduce((sum, f) => sum + f.fanOut, 0),
    imported: files.filter((f) => f.fanIn > 0).sort((a, b) => b.fanIn - a.fanIn || byPath(a, b)),
    unimported: files.filter((f) => f.fanIn === 0).sort((a, b) => b.fanOut - a.fanOut || byPath(a, b)),
  };
}

export interface Neighbours {
  /** Files this one imports, sorted by path. */
  imports: string[];
  /** Files that import this one, sorted by path. */
  importedBy: string[];
}

/**
 * Each file's distinct neighbours both ways. The parser keeps one edge per
 * kind, so a file imported two ways is still one neighbour, and the lengths
 * are the parser's fan-out and fan-in.
 */
export function neighbourIndex(
  files: readonly Pick<ParsedFile, "path">[],
  edges: readonly Pick<Edge, "source" | "target">[],
): Map<string, Neighbours> {
  const imports = new Map(files.map((f) => [f.path, new Set<string>()]));
  const importedBy = new Map(files.map((f) => [f.path, new Set<string>()]));
  for (const edge of edges) {
    const out = imports.get(edge.source);
    const into = importedBy.get(edge.target);
    if (out === undefined || into === undefined) {
      throw new Error(`Edge ${edge.source} -> ${edge.target} names a file that isn't in the list`);
    }
    out.add(edge.target);
    into.add(edge.source);
  }
  const sorted = (paths: Set<string> | undefined) => [...(paths ?? [])].sort(compareStrings);
  return new Map(
    files.map((f) => [f.path, { imports: sorted(imports.get(f.path)), importedBy: sorted(importedBy.get(f.path)) }]),
  );
}
