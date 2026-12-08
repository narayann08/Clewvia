import type { Edge, ParsedFile } from "@/parser/contract";
import { neighbourIndex } from "./details";
import { compareStrings } from "./fold";

// Four facts about the edge list. Pure: arithmetic over the file and edge
// lists, with no model anywhere, finding them or describing them.

/** Past this a file is long whatever repository it's in. */
export const OVERSIZED_LINES = 500;

/** In the order they're shown: the explanatory one first, the ones that read closer to a verdict last. */
export const INSIGHT_KINDS = ["unimported", "heavily_imported", "cycle", "oversized"] as const;
export type InsightKind = (typeof INSIGHT_KINDS)[number];

/** The one sentence each kind is described by. Fixed: nothing else writes them. */
export const INSIGHT_SENTENCE: Record<InsightKind, string> = {
  unimported: "No file in this repository imports these, and no framework or tool convention loads them.",
  heavily_imported: "Far more files import these than import a typical file here.",
  cycle: "Each file imports the next, and the last imports the first.",
  oversized: `Each of these is over ${OVERSIZED_LINES} lines long.`,
};

export interface ImportCycle {
  /**
   * One loop, in import order: each file imports the next and the last
   * imports the first. The shortest through the alphabetically first file of
   * the group, so it can be walked by hand.
   */
  loop: string[];
  /** Files that can each reach all the others through imports, the loop's included. */
  members: number;
}

export interface Insights {
  /** Nothing imports them and no convention loads them. By path. */
  unimported: ParsedFile[];
  /** Files nothing imports that are left out of `unimported` because a convention loads them. */
  loadedByConvention: number;
  /** Files with more importers than `threshold`, most first. Null when nothing imports anything. */
  heavilyImported: { threshold: number | null; files: ParsedFile[] };
  /** One per group of files tied together by imports. */
  cycles: ImportCycle[];
  /** Longest first. */
  oversized: ParsedFile[];
}

export function findInsights(files: readonly ParsedFile[], edges: readonly Edge[]): Insights {
  const byPath = (a: ParsedFile, b: ParsedFile) => compareStrings(a.path, b.path);
  // A file a framework or tool loads by convention isn't unused just because
  // nothing imports it. Listing it would be the parser describing the limits
  // of its own view as a finding about the code.
  const nothingImports = files.filter((f) => f.fanIn === 0);
  const threshold = heavyImportThreshold(files.map((f) => f.fanIn));
  return {
    unimported: nothingImports.filter((f) => !f.entry).sort(byPath),
    loadedByConvention: nothingImports.filter((f) => f.entry).length,
    heavilyImported: {
      threshold,
      files:
        threshold === null
          ? []
          : files.filter((f) => f.fanIn > threshold).sort((a, b) => b.fanIn - a.fanIn || byPath(a, b)),
    },
    cycles: importCycles(files, edges),
    oversized: files.filter((f) => f.lines > OVERSIZED_LINES).sort((a, b) => b.lines - a.lines || byPath(a, b)),
  };
}

/**
 * "Unusual" is relative to the repository: past the far-out fence of its own
 * fan-ins, three interquartile ranges above the upper quartile. Only files
 * something imports are counted, or the files nothing imports would drag the
 * typical file down to zero. The spread is at least one import, or a
 * repository where most files are imported once would call a file imported
 * twice unusual.
 */
function heavyImportThreshold(fanIns: readonly number[]): number | null {
  const counts = fanIns.filter((n) => n > 0).sort((a, b) => a - b);
  if (counts.length === 0) return null;
  const q1 = quantile(counts, 0.25);
  const q3 = quantile(counts, 0.75);
  // Fan-in is a whole number, so "more than 13.5" is "more than 13".
  return Math.floor(q3 + 3 * Math.max(q3 - q1, 1));
}

/** Linear interpolation between closest ranks, over numbers already sorted. */
function quantile(sorted: readonly number[], p: number): number {
  const h = (sorted.length - 1) * p;
  const below = sorted[Math.floor(h)];
  const above = sorted[Math.ceil(h)];
  return below + (h - Math.floor(h)) * (above - below);
}

/**
 * Every import cycle, as one walkable loop per strongly connected group of
 * files. A group can hold many overlapping loops; listing them all grows
 * exponentially, and one real loop plus the group's size says what matters.
 */
export function importCycles(files: readonly ParsedFile[], edges: readonly Edge[]): ImportCycle[] {
  const neighbours = neighbourIndex(files, edges);
  const out = (path: string): readonly string[] => neighbours.get(path)?.imports ?? [];
  const cycles: ImportCycle[] = [];
  for (const group of stronglyConnected(
    files.map((f) => f.path),
    out,
  )) {
    const first = [...group].sort(compareStrings)[0];
    // A group of one is a cycle only when the file imports itself.
    if (group.length === 1 && !out(first).includes(first)) continue;
    cycles.push({ loop: shortestLoop(first, new Set(group), out), members: group.length });
  }
  return cycles.sort((a, b) => compareStrings(a.loop[0], b.loop[0]));
}

/**
 * Tarjan's algorithm with its own stack of frames instead of recursion: a
 * long import chain in a real repository is deeper than the call stack.
 */
function stronglyConnected(nodes: readonly string[], out: (node: string) => readonly string[]): string[][] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const at = (map: ReadonlyMap<string, number>, node: string) => {
    const value = map.get(node);
    if (value === undefined) throw new Error(`${node} hasn't been visited`);
    return value;
  };
  const onStack = new Set<string>();
  const stack: string[] = [];
  const groups: string[][] = [];
  let counter = 0;

  for (const root of nodes) {
    if (index.has(root)) continue;
    // Each frame is a node part-way through its imports.
    const frames: { node: string; next: number }[] = [];
    const enter = (node: string) => {
      index.set(node, counter);
      low.set(node, counter);
      counter++;
      stack.push(node);
      onStack.add(node);
      frames.push({ node, next: 0 });
    };
    enter(root);

    while (frames.length > 0) {
      const frame = frames[frames.length - 1];
      const targets = out(frame.node);
      if (frame.next < targets.length) {
        const target = targets[frame.next++];
        if (!index.has(target)) enter(target);
        else if (onStack.has(target)) low.set(frame.node, Math.min(at(low, frame.node), at(index, target)));
        continue;
      }

      frames.pop();
      const parent = frames[frames.length - 1];
      if (parent !== undefined) low.set(parent.node, Math.min(at(low, parent.node), at(low, frame.node)));
      if (at(low, frame.node) !== at(index, frame.node)) continue;
      // frame.node is the first of its group to be entered: everything above
      // it on the stack is in the group with it.
      const group: string[] = [];
      for (;;) {
        const node = stack.pop();
        if (node === undefined) throw new Error(`${frame.node}'s group isn't on the stack`);
        onStack.delete(node);
        group.push(node);
        if (node === frame.node) break;
      }
      groups.push(group);
    }
  }
  return groups;
}

/** Breadth first from `start` inside its group, until an import leads back to it. */
function shortestLoop(start: string, group: ReadonlySet<string>, out: (node: string) => readonly string[]): string[] {
  const cameFrom = new Map<string, string>();
  let ring = [start];
  while (ring.length > 0) {
    const next: string[] = [];
    for (const node of ring) {
      for (const target of out(node)) {
        if (target === start) {
          const loop = [node];
          for (let n = node; n !== start; ) {
            const previous = cameFrom.get(n);
            if (previous === undefined) throw new Error(`Lost the way back from ${n}`);
            loop.push(previous);
            n = previous;
          }
          return loop.reverse();
        }
        if (!group.has(target) || cameFrom.has(target)) continue;
        cameFrom.set(target, node);
        next.push(target);
      }
    }
    ring = next;
  }
  throw new Error(`No import leads back to ${start}, so it isn't in a cycle`);
}
