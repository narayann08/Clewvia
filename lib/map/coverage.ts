import type { NotExtracted } from "@/lib/pipeline/archive";
import type { Coverage, ExcludedImport, ExcludedReason, SkippedFile, UnresolvedImport } from "@/parser/contract";
import { EDGE_KINDS } from "@/parser/contract";

// How much of the repository the map is missing, from the parser's own
// account and the archive's. Pure.
//
// The figure is the share of imports inside the repository that the parser
// followed to a file. Imports of packages and built-ins leave the repository
// and aren't counted either way. An import followed to a file that isn't
// drawn because it isn't source (a stylesheet, some JSON) or sits somewhere
// the walk doesn't go (node_modules, a hidden folder) was followed: leaving
// it off the map is a decision, not a gap. One followed to a source file the
// parser couldn't read, or not followed at all, is a gap.

/** Excluded for one of these, the import reached a file whose own imports were never read. */
const UNREAD: readonly ExcludedReason[] = ["too-large", "unreadable", "symlink"];

export interface Gaps {
  /** Imports that point inside the repository, or couldn't be placed at all. */
  inside: number;
  /** Of those, the ones followed to a file. */
  followed: number;
  /**
   * followed / inside as a whole percentage, rounded down, so a single
   * import missing never reads as 100. Null with no imports to count.
   */
  percent: number | null;
  unresolved: UnresolvedImport[];
  /** Imports that reached a source file that wasn't read. */
  toUnread: ExcludedImport[];
  /** Files that might have been source but weren't read. */
  unreadFiles: SkippedFile[];
  /**
   * Where the parser would have looked, but never written to disk for it to
   * see. An entry inside a folder the walk doesn't go into (a hidden one,
   * node_modules) would never have been read either way, so it isn't a gap.
   */
  notExtracted: NotExtracted[];
  /** Anything at all missing. */
  partial: boolean;
}

export function findGaps(coverage: Coverage, notExtracted: readonly NotExtracted[]): Gaps {
  let inside = 0;
  for (const kind of EDGE_KINDS) {
    const counts = coverage.imports[kind];
    inside += counts.seen - counts.external;
  }
  const toUnread = coverage.excluded.filter((e) => UNREAD.includes(e.reason));
  const followed = inside - coverage.unresolved.length - toUnread.length;
  const unreadFiles = coverage.skippedFiles.filter((s) => s.reason !== "not-source");
  // The parser's own list of where it didn't go, not a second copy of its rules.
  const notEntered = coverage.directoriesNotEntered.map((d) => `${d.path}/`);
  const missed = notExtracted.filter((n) => !notEntered.some((dir) => n.path.startsWith(dir)));
  return {
    inside,
    followed,
    percent: inside === 0 ? null : Math.floor((followed / inside) * 100),
    unresolved: coverage.unresolved,
    toUnread,
    unreadFiles,
    notExtracted: missed,
    partial: followed < inside || unreadFiles.length > 0 || missed.length > 0,
  };
}
