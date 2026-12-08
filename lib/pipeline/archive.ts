import { closeSync, mkdirSync, openSync, readSync, writeSync } from "node:fs";
import path from "node:path";

// Reads the tar archive GitHub serves for a repository and writes its files
// to disk, so the parser can be pointed at a directory like any other.
//
// Written here rather than taken from a package because the archive is narrow
// and fixed: one generator (git archive), a handful of entry types. What
// matters is that nothing is dropped quietly. Every entry that isn't written
// is listed with the reason, and the map says so.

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

const BLOCK = 512;

/** A failure the person who started the run should read as it is. */
export class ArchiveError extends Error {}

/**
 * Writes the files of the tar archive at tarPath under directory, which must
 * already exist and be empty. GitHub puts everything under one top folder
 * named after the repository and the ref; that folder becomes directory.
 */
export function extractArchive(tarPath: string, directory: string): Extracted {
  const fd = openSync(tarPath, "r");
  try {
    return extract(fd, directory);
  } finally {
    closeSync(fd);
  }
}

function extract(fd: number, directory: string): Extracted {
  const header = Buffer.alloc(BLOCK);
  const notExtracted: NotExtracted[] = [];
  const names = createNameGuard();
  let offset = 0;
  let commit: string | null = null;
  let top: string | null = null;
  let files = 0;

  // An extended header names or sizes the entry after it, and only that one.
  let pending: { path?: string; linkpath?: string } = {};

  for (;;) {
    if (!readBlock(fd, header, offset)) throw new ArchiveError("The archive ends before its end marker.");
    offset += BLOCK;
    if (header.every((byte) => byte === 0)) break;
    checkChecksum(header, offset - BLOCK);

    const size = octal(header, 124, 12, "size");
    const type = header[156] === 0 ? "0" : String.fromCharCode(header[156]);
    const dataAt = offset;
    offset += Math.ceil(size / BLOCK) * BLOCK;

    if (type === "g" || type === "x") {
      const records = paxRecords(readData(fd, dataAt, size));
      if (type === "g") {
        // git archive records the commit it was made from here.
        const comment = records.get("comment");
        if (comment !== undefined && /^[0-9a-f]{40}$/.test(comment)) commit = comment;
      } else {
        pending = { path: records.get("path"), linkpath: records.get("linkpath") };
      }
      continue;
    }
    if (type === "L") {
      pending = { ...pending, path: cString(readData(fd, dataAt, size)) };
      continue;
    }
    if (type === "K") {
      pending = { ...pending, linkpath: cString(readData(fd, dataAt, size)) };
      continue;
    }

    const fullName = pending.path ?? ustarName(header);
    pending = {};

    // The one top folder, then everything relative to it.
    const parts = fullName.split("/").filter((part) => part !== "");
    if (parts.length === 0) throw new ArchiveError(`The archive has an entry with no name.`);
    if (top === null) top = parts[0];
    if (parts[0] !== top) {
      throw new ArchiveError(`The archive holds ${fullName} outside its one top folder, ${top}/.`);
    }
    const rel = parts.slice(1);
    if (rel.length === 0) continue;
    const relPath = rel.join("/");
    if (rel.some((part) => part === "." || part === "..")) {
      throw new ArchiveError(`The archive names a path that climbs out of the repository: ${fullName}.`);
    }

    const refused = names.check(rel, type === "5");
    if (refused !== null) {
      notExtracted.push({ path: relPath, ...refused });
      continue;
    }

    switch (type) {
      case "5":
        mkdirSync(path.join(directory, ...rel), { recursive: true });
        break;
      case "0":
      case "7":
        mkdirSync(path.join(directory, ...rel.slice(0, -1)), { recursive: true });
        copyOut(fd, dataAt, size, path.join(directory, ...rel));
        files++;
        break;
      // Links aren't recreated. The parser never follows one, so the map is
      // the same either way; leaving them out keeps the result the same on
      // every machine, including ones that can't make a link without a
      // privilege.
      case "1":
      case "2":
        notExtracted.push({
          path: relPath,
          reason: "link",
          detail: `${type === "2" ? "symbolic" : "hard"} link, not recreated`,
        });
        break;
      default:
        notExtracted.push({ path: relPath, reason: "unsupported", detail: `tar entry of type '${type}'` });
    }
  }

  if (commit === null) {
    throw new ArchiveError("The archive doesn't record which commit it was made from.");
  }
  return { commit, files, notExtracted };
}

function readBlock(fd: number, into: Buffer, at: number): boolean {
  return readSync(fd, into, 0, BLOCK, at) === BLOCK;
}

function readData(fd: number, at: number, size: number): Buffer {
  const data = Buffer.alloc(size);
  if (readSync(fd, data, 0, size, at) !== size) throw new ArchiveError("The archive ends inside an entry.");
  return data;
}

const CHUNK = 1024 * 1024;

function copyOut(fd: number, at: number, size: number, target: string) {
  const out = openSync(target, "w");
  try {
    const chunk = Buffer.alloc(Math.min(CHUNK, Math.max(size, 1)));
    for (let done = 0; done < size; ) {
      const want = Math.min(chunk.length, size - done);
      const got = readSync(fd, chunk, 0, want, at + done);
      if (got !== want) throw new ArchiveError(`The archive ends inside ${target}.`);
      writeSync(out, chunk, 0, got);
      done += got;
    }
  } finally {
    closeSync(out);
  }
}

function cString(bytes: Buffer, start = 0, length = bytes.length): string {
  const end = bytes.indexOf(0, start);
  return bytes.toString("utf8", start, end === -1 || end > start + length ? start + length : end);
}

function octal(header: Buffer, start: number, length: number, field: string): number {
  // The high bit set means a binary number, which only appears past 8 GiB.
  if (header[start] & 0x80) throw new ArchiveError(`The archive has an entry whose ${field} is too large to read.`);
  const text = cString(header, start, length).trim();
  const value = text === "" ? 0 : Number.parseInt(text, 8);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ArchiveError(`The archive has an entry with an unreadable ${field}: "${text}".`);
  }
  return value;
}

function checkChecksum(header: Buffer, at: number) {
  const recorded = octal(header, 148, 8, "checksum");
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 0x20 : header[i];
  if (sum !== recorded) throw new ArchiveError(`The archive is damaged: a header at byte ${at} fails its checksum.`);
}

function ustarName(header: Buffer): string {
  const name = cString(header, 0, 100);
  const isUstar = header.toString("latin1", 257, 263) === "ustar\0";
  const prefix = isUstar ? cString(header, 345, 155) : "";
  return prefix === "" ? name : `${prefix}/${name}`;
}

/** "<length> <key>=<value>\n" records. Lengths count bytes, not characters. */
function paxRecords(data: Buffer): Map<string, string> {
  const records = new Map<string, string>();
  let at = 0;
  while (at < data.length) {
    const space = data.indexOf(0x20, at);
    if (space === -1) break;
    const length = Number.parseInt(data.toString("latin1", at, space), 10);
    if (!Number.isSafeInteger(length) || length <= 0 || at + length > data.length) {
      throw new ArchiveError("The archive has an unreadable extended header.");
    }
    const record = data.toString("utf8", space + 1, at + length - 1);
    const equals = record.indexOf("=");
    if (equals !== -1) records.set(record.slice(0, equals), record.slice(equals + 1));
    at += length;
  }
  return records;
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
