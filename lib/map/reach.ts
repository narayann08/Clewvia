import type { Neighbours } from "./details";
import { compareStrings } from "./fold";

// Blast radius and dependency chain: one walk over the edge list, in one
// direction or the other. Pure arithmetic over what the browser already holds.

/** Two steps out. Past that the walk returns most of the repository and stops being an answer. */
export const REACH_DEPTH = 2;

/**
 * "dependents" walks to the files that import this one, then to theirs: what
 * a change here can reach. "dependencies" walks the imports the other way:
 * what this file needs.
 */
export type Direction = "dependents" | "dependencies";

export interface Reached {
  path: string;
  /** 1 for a direct neighbour, 2 for a neighbour's neighbour. */
  steps: number;
}

/**
 * Every file within `depth` steps of `start` in one direction, each at its
 * fewest steps, nearest first and then by path. The start itself is never
 * included, even when an import cycle leads back to it.
 */
export function reach(
  neighbours: ReadonlyMap<string, Neighbours>,
  start: string,
  direction: Direction,
  depth: number = REACH_DEPTH,
): Reached[] {
  const next = (path: string): readonly string[] => {
    const n = neighbours.get(path);
    if (n === undefined) throw new Error(`${path} isn't in the file list`);
    return direction === "dependents" ? n.importedBy : n.imports;
  };

  // Breadth first, a ring at a time, so a file is recorded at its nearest ring.
  const seen = new Set([start]);
  const reached: Reached[] = [];
  let ring = [start];
  for (let steps = 1; steps <= depth && ring.length > 0; steps++) {
    const out: string[] = [];
    for (const path of ring) {
      for (const neighbour of next(path)) {
        if (seen.has(neighbour)) continue;
        seen.add(neighbour);
        out.push(neighbour);
      }
    }
    // Neighbour lists are sorted by path, but a ring gathers several of them.
    out.sort(compareStrings);
    for (const path of out) reached.push({ path, steps });
    ring = out;
  }
  return reached;
}
