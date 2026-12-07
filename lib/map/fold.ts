// Folding: how a repository's directories collapse into a number of boxes a
// person can read. Pure: a file list in, groups out.

/** Code-point order, so every machine and locale lays the map out the same. */
export function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Past this many nodes the map stops being readable. */
export const READABLE_NODES = 24;

/** "Fewer than a couple of files": the first pass folds only single-file directories. */
const FIRST_THRESHOLD = 2;

export interface FolderGroup {
  /** The directory the group is named for, "." at the root. */
  folder: string;
  /** Its own files plus everything folded into it, sorted by path. */
  files: string[];
}

export interface Folding {
  /** A directory holding fewer files than this was folded into its parent. */
  threshold: number;
  /** Sorted by folder. Every file is in exactly one. */
  groups: FolderGroup[];
}

export function parentOf(folder: string): string | null {
  if (folder === ".") return null;
  const slash = folder.lastIndexOf("/");
  return slash === -1 ? "." : folder.slice(0, slash);
}

function depthOf(folder: string): number {
  return folder === "." ? 0 : folder.split("/").length;
}

/**
 * Every directory starts as a node. The lowest threshold that leaves no more
 * than READABLE_NODES wins, so the repository's own shape decides how deep
 * the map goes. Terminates: once the threshold exceeds the file count,
 * everything has folded into the root.
 */
export function foldFolders(files: readonly { path: string; folder: string }[]): Folding {
  let threshold = FIRST_THRESHOLD;
  for (;;) {
    const groups = foldAt(files, threshold);
    if (groups.length <= READABLE_NODES || threshold > files.length) return { threshold, groups };
    threshold++;
  }
}

function foldAt(files: readonly { path: string; folder: string }[], threshold: number): FolderGroup[] {
  // Directories with no files of their own still exist, as something to fold into.
  const held = new Map<string, string[]>();
  for (const file of files) {
    for (let d: string | null = file.folder; d !== null && !held.has(d); d = parentOf(d)) held.set(d, []);
    held.get(file.folder)?.push(file.path);
  }

  const deepest = Math.max(0, ...[...held.keys()].map(depthOf));
  for (let depth = deepest; depth > 0; depth--) {
    // Decide the whole depth before moving anything, so no merge at this depth
    // changes what another one at the same depth sees.
    const folding = [...held]
      .filter(([folder, own]) => depthOf(folder) === depth && own.length > 0 && own.length < threshold)
      .map(([folder]) => folder);
    for (const folder of folding) {
      const parent = parentOf(folder);
      if (parent === null) continue;
      held.get(parent)?.push(...(held.get(folder) ?? []));
      held.set(folder, []);
    }
  }

  return [...held]
    .filter(([, own]) => own.length > 0)
    .map(([folder, own]) => ({ folder, files: own.sort(compareStrings) }))
    .sort((a, b) => compareStrings(a.folder, b.folder));
}
