import { closeSync, mkdirSync, openSync, writeSync } from "node:fs";
import path from "node:path";
import { ArchiveError, openTar, type TarEntry } from "./tar";

// Writes the files of the archive GitHub serves for a repository to disk, so
// the parser can be pointed at a directory like any other. The archive is read
// as it arrives and never kept: the host's disk is small, and an archive
// beside its own files would take twice the room.
//
// The archive comes from a stranger's repository, so this decides what may be
// written: nothing outside the directory, and no links. And nothing is dropped
// quietly. Every entry that isn't written is listed with the reason, and the
// map says so.

export const NOT_EXTRACTED_REASONS = ["link", "name", "case-collision", "unsupported"] as const;
export type NotExtractedReason = (typeof NOT_EXTRACTED_REASONS)[number];

/** An entry in the archive that never reached the disk, so the parser never saw it. */
export interface NotExtracted {
  /** Relative to the repository root, as the archive spells it. */
  path: string;
  reason: NotExtractedReason;
  detail: string;
}

export interface Extracted {
  /** The commit the archive was made from, as the archive itself records it. */
  commit: string;
  /** Files written. */
  files: number;
  notExtracted: NotExtracted[];
}

/**
 * Writes the files of a tar archive under directory, which must already exist
 * and be empty. GitHub puts everything under one top folder named after the
 * repository and the ref; that folder becomes directory.
 */
export async function extractArchive(archive: AsyncIterable<Uint8Array>, directory: string): Promise<Extracted> {
  const tar = openTar(archive);
  const names = createNameGuard();
  const notExtracted: NotExtracted[] = [];
  let files = 0;
  let top: string | null = null;

  for await (const entry of tar.entries()) {
    const [first, ...rel] = entry.name.split("/").filter((part) => part !== "");
    if (first === undefined) throw new ArchiveError("The archive has an entry with no name.");
    top ??= first;
    if (first !== top) throw new ArchiveError(`The archive holds ${entry.name} outside its one top folder, ${top}/.`);
    if (rel.length === 0) continue; // The top folder itself.
    if (rel.some((part) => part === "." || part === "..")) {
      throw new ArchiveError(`The archive names a path that climbs out of the repository: ${entry.name}.`);
    }

    const leaveOut = (reason: NotExtractedReason, detail: string) =>
      notExtracted.push({ path: rel.join("/"), reason, detail });

    const refused = names.check(rel, entry.kind === "directory");
    if (refused !== null) {
      leaveOut(refused.reason, refused.detail);
      continue;
    }

    const target = path.join(directory, ...rel);
    switch (entry.kind) {
      case "directory":
        mkdirSync(target, { recursive: true });
        break;
      case "file":
        mkdirSync(path.dirname(target), { recursive: true });
        await copyOut(entry, target);
        files++;
        break;
      // Links aren't recreated. The parser never follows one, so the map is
      // the same either way; leaving them out keeps the result the same on
      // every machine, including ones that can't make a link without a
      // privilege.
      case "symbolic link":
      case "hard link":
        leaveOut("link", `${entry.kind}, not recreated`);
        break;
      case "other":
        leaveOut("unsupported", `tar entry of type '${entry.type}'`);
    }
  }

  const commit = tar.commit();
  if (commit === null) throw new ArchiveError("The archive doesn't record which commit it was made from.");
  return { commit, files, notExtracted };
}

async function copyOut(entry: TarEntry, target: string) {
  const out = openSync(target, "w");
  try {
    await entry.read((piece) => {
      // A write may take only part of what it's given.
      for (let done = 0; done < piece.length; ) done += writeSync(out, piece, done);
    });
  } finally {
    closeSync(out);
  }
}

// Windows and macOS file systems ignore letter case by default, so on those a
// second spelling of an existing path would land on top of the first, and the
// parser would see one file under a name it doesn't have. Windows also refuses
// some names outright. Either way the entry is left out and listed, never
// written somewhere it doesn't belong.
const CASE_BLIND = process.platform === "win32" || process.platform === "darwin";
const WINDOWS_FORBIDDEN = /[<>:"|?*\\\x00-\x1f]|[. ]$|^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

function createNameGuard() {
  // Every path written so far, keyed the way the file system compares them.
  const spelled = new Map<string, string>();
  return {
    check(rel: readonly string[], isDirectory: boolean): { reason: NotExtractedReason; detail: string } | null {
      if (process.platform === "win32") {
        const bad = rel.find((part) => WINDOWS_FORBIDDEN.test(part));
        if (bad !== undefined) return { reason: "name", detail: `"${bad}" isn't a name Windows can hold` };
      }
      if (!CASE_BLIND) return null;
      // Each folder on the way down, then the entry itself.
      for (let depth = 1; depth <= rel.length; depth++) {
        const prefix = rel.slice(0, depth).join("/");
        const key = prefix.toLowerCase();
        const existing = spelled.get(key);
        const isLast = depth === rel.length;
        if (existing === undefined) {
          spelled.set(key, prefix);
        } else if (existing !== prefix || (isLast && !isDirectory)) {
          return {
            reason: "case-collision",
            detail: `${existing} is already here, and this file system can't tell the two apart`,
          };
        }
      }
      return null;
    },
  };
}

/** The list as stored with an analysis, checked rather than trusted. */
export function readNotExtracted(value: unknown): NotExtracted[] {
  if (!Array.isArray(value)) throw new Error("not_extracted isn't a list");
  return value.map((entry: unknown, i) => {
    const at = `not_extracted[${i}]`;
    if (typeof entry !== "object" || entry === null) throw new Error(`${at} isn't an object`);
    const path: unknown = Reflect.get(entry, "path");
    const detail: unknown = Reflect.get(entry, "detail");
    const reason = NOT_EXTRACTED_REASONS.find((r) => r === Reflect.get(entry, "reason"));
    if (typeof path !== "string" || typeof detail !== "string" || reason === undefined) {
      throw new Error(`${at} isn't an entry that wasn't extracted`);
    }
    return { path, reason, detail };
  });
}
