import { SOURCE_EXTENSIONS, type Coverage, type NotEnteredReason, type ParsedFile } from "@/parser/contract";
import type { NotExtracted } from "@/lib/pipeline/archive";
import type { Neighbours } from "./details";
import { compareStrings } from "./fold";
import { reach } from "./reach";

// Where a pull request's changed files are on the map, and what imports them.
// Pure, over the file list and the parser's own account of what it didn't
// read. The diff never comes in here: an import the pull request adds isn't
// on the map until the code is analysed, so it can't be in the reach.

export const CHANGE_STATUSES = ["changed", "added", "removed", "renamed"] as const;
export type ChangeStatus = (typeof CHANGE_STATUSES)[number];

export interface Change {
  /** Where the file is after the pull request; for a removed file, where it was. */
  path: string;
  status: ChangeStatus;
  /** Where a renamed file was before. */
  previousPath: string | null;
}

/** Why a changed file isn't drawn. */
export type NotDrawnReason =
  | { kind: "added" }
  /** The analysed commit has it, and the parser was there and didn't read it. */
  | { kind: "not-read"; detail: string }
  | { kind: "not-at-commit" };

export interface Placed {
  /** On the map, at `path`: a renamed file under its old path. */
  drawn: { change: Change; path: string }[];
  notDrawn: { change: Change; reason: NotDrawnReason }[];
}

const NOT_ENTERED: Record<NotEnteredReason, string> = {
  dependencies: "in installed dependencies, which the parser doesn't go into",
  hidden: "in a hidden folder, which the parser doesn't go into",
  symlink: "in a linked folder, which the parser doesn't follow",
};

/**
 * Finds each changed file on the map by the path the map would have it at.
 * One that isn't there gets the reason the parser's own records give, and
 * otherwise wasn't in the repository at the analysed commit.
 */
export function placeChanges(
  files: readonly Pick<ParsedFile, "path">[],
  coverage: Pick<Coverage, "skippedFiles" | "directoriesNotEntered">,
  notExtracted: readonly Pick<NotExtracted, "path" | "detail">[],
  changes: readonly Change[],
): Placed {
  const onMap = new Set(files.map((f) => f.path));
  const skipped = new Map(coverage.skippedFiles.map((s) => [s.path, s.detail]));
  const unextracted = new Map(notExtracted.map((n) => [n.path, n.detail]));
  const notEntered = coverage.directoriesNotEntered.map((d) => ({ prefix: `${d.path}/`, reason: d.reason }));

  const placed: Placed = { drawn: [], notDrawn: [] };
  for (const change of changes) {
    // A rename is found by its old path. A map read after the rename was
    // merged has it at the new one, which is the same file by the pull
    // request's own account.
    const candidates = change.previousPath === null ? [change.path] : [change.previousPath, change.path];
    const found = candidates.find((path) => onMap.has(path));
    if (found !== undefined) {
      placed.drawn.push({ change, path: found });
      continue;
    }
    if (change.status === "added") {
      // Analysing again would put it on the map only if it's a kind of file that's read.
      const extension = /[^/](\.[^./]*)$/.exec(change.path)?.[1] ?? "";
      const detail = extension === "" ? "no extension" : `${extension} file`;
      placed.notDrawn.push({
        change,
        reason: SOURCE_EXTENSIONS.includes(extension) ? { kind: "added" } : { kind: "not-read", detail },
      });
      continue;
    }
    const looked = candidates[0] ?? change.path;
    const inside = notEntered.find((d) => looked.startsWith(d.prefix));
    const detail =
      skipped.get(looked) ?? unextracted.get(looked) ?? (inside === undefined ? undefined : NOT_ENTERED[inside.reason]);
    placed.notDrawn.push({
      change,
      reason: detail === undefined ? { kind: "not-at-commit" } : { kind: "not-read", detail },
    });
  }
  return placed;
}

export interface Reached {
  path: string;
  /** Fewest imports between it and any changed file. */
  steps: number;
  /** The changed files it reaches, by their paths on the map. */
  from: string[];
}

/**
 * Every file in the Blast radius of any changed file, each once, at its
 * fewest steps. The changed files themselves aren't in it, even when one
 * imports another: they're marked as changed already.
 */
export function reachOfChanges(neighbours: ReadonlyMap<string, Neighbours>, changed: readonly string[]): Reached[] {
  const marked = new Set(changed);
  const reached = new Map<string, { steps: number; from: Set<string> }>();
  for (const start of marked) {
    for (const r of reach(neighbours, start, "dependents")) {
      if (marked.has(r.path)) continue;
      const seen = reached.get(r.path);
      if (seen === undefined) reached.set(r.path, { steps: r.steps, from: new Set([start]) });
      else {
        seen.steps = Math.min(seen.steps, r.steps);
        seen.from.add(start);
      }
    }
  }
  return [...reached]
    .map(([path, r]) => ({ path, steps: r.steps, from: [...r.from].sort(compareStrings) }))
    .sort((a, b) => a.steps - b.steps || compareStrings(a.path, b.path));
}
