// The tar format: bytes in, entries out. Nothing here knows about repositories
// or writes to disk.
//
// A tar archive is a row of 512-byte blocks. Each entry is one header block
// (name, size, type), then its contents, padded to a whole number of blocks.
// A block of zeros ends it. A name too long for the header comes in an extra
// entry of its own, just before the one it names.
//
// Read here rather than by a package because this archive is narrow and fixed:
// one generator (git archive) and a handful of entry types.

const BLOCK = 512;

/** A failure the person who started the run should read as it is. */
export class ArchiveError extends Error {}

export interface TarEntry {
  /** As the archive spells it. */
  name: string;
  kind: "file" | "directory" | "symbolic link" | "hard link" | "other";
  /** The format's own one-character type, to report a kind that isn't known. */
  type: string;
  /** Hands over what the entry holds, piece by piece. An entry that isn't read is passed over. */
  read(take: (piece: Uint8Array) => void): Promise<void>;
}

const KINDS = new Map<string, TarEntry["kind"]>([
  ["0", "file"],
  ["7", "file"],
  ["1", "hard link"],
  ["2", "symbolic link"],
  ["5", "directory"],
]);

export interface Tar {
  /** Every entry in order, read as the archive arrives. */
  entries(): AsyncGenerator<TarEntry>;
  /** The commit git archive says it was made from. Known once the entries have been read. */
  commit(): string | null;
}

export function openTar(archive: AsyncIterable<Uint8Array>): Tar {
  const reader = createReader(archive);
  let commit: string | null = null;

  async function* entries(): AsyncGenerator<TarEntry> {
    let offset = 0;
    // A long name belongs to the entry after it, and only that one.
    let longName: string | undefined;

    for (;;) {
      // Past whatever the last entry held that wasn't taken, and its padding.
      if (!(await reader.passTo(offset))) throw new ArchiveError("The archive ends inside an entry.");
      const header = await reader.read(BLOCK);
      if (header === null) throw new ArchiveError("The archive ends before its end marker.");
      if (header.every((byte) => byte === 0)) break;
      checkChecksum(header, offset);

      const size = octal(header, 124, 12, "size");
      const type = header[156] === 0 ? "0" : String.fromCharCode(header[156]);
      offset += BLOCK + Math.ceil(size / BLOCK) * BLOCK;

      // Entries about other entries.
      switch (type) {
        case "g": {
          // git archive records the commit it was made from here.
          const comment = paxRecords(await contents(size)).get("comment");
          if (comment !== undefined && /^[0-9a-f]{40}$/.test(comment)) commit = comment;
          continue;
        }
        case "x":
          longName = paxRecords(await contents(size)).get("path");
          continue;
        case "L":
          longName = cString(await contents(size));
          continue;
        case "K": // Where a link points. Links aren't followed, so it isn't needed.
          continue;
      }

      const name = longName ?? ustarName(header);
      longName = undefined;
      yield {
        name,
        kind: KINDS.get(type) ?? "other",
        type,
        async read(take) {
          if (!(await reader.each(size, take))) throw new ArchiveError(`The archive ends inside ${name}.`);
        },
      };
    }

    // What follows the end marker is padding. It's read rather than left, so a
    // download that breaks off there is still noticed.
    await reader.passTo(Infinity);
  }

  async function contents(size: number): Promise<Buffer> {
    const bytes = await reader.read(size);
    if (bytes === null) throw new ArchiveError("The archive ends inside an entry.");
    return bytes;
  }

  return { entries, commit: () => commit };
}

interface Reader {
  /** Hands over the next length bytes in pieces, in order. False when the archive ends before them all. */
  each(length: number, take: (piece: Uint8Array) => void): Promise<boolean>;
  /** The next length bytes together. Null when the archive ends before them all. */
  read(length: number): Promise<Buffer | null>;
  /** Drops everything before this many bytes from the start. False when the archive ends before there. */
  passTo(offset: number): Promise<boolean>;
}

/** Reads the archive forwards, however it was cut up on its way here. */
function createReader(archive: AsyncIterable<Uint8Array>): Reader {
  const arriving = archive[Symbol.asyncIterator]();
  let held: Uint8Array = new Uint8Array(0);
  let taken = 0;

  const each: Reader["each"] = async (length, take) => {
    for (let left = length; left > 0; ) {
      if (held.length === 0) {
        const next = await arriving.next();
        if (next.done) return false;
        held = next.value;
        continue;
      }
      const piece = held.subarray(0, Math.min(left, held.length));
      held = held.subarray(piece.length);
      left -= piece.length;
      taken += piece.length;
      take(piece);
    }
    return true;
  };

  return {
    each,
    async read(length) {
      const pieces: Uint8Array[] = [];
      return (await each(length, (piece) => pieces.push(piece))) ? Buffer.concat(pieces) : null;
    },
    passTo: (offset) => each(offset - taken, () => {}),
  };
}

// The header's fields, each at a fixed place in its 512 bytes.

/** Text up to the first zero byte. */
function cString(bytes: Buffer, start = 0, length = bytes.length): string {
  const end = bytes.indexOf(0, start);
  return bytes.toString("utf8", start, end === -1 || end > start + length ? start + length : end);
}

/** Tar writes its numbers as text, in base 8. */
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

/** The sum of the header's bytes, with the checksum's own eight counted as spaces. */
function checkChecksum(header: Buffer, at: number) {
  const recorded = octal(header, 148, 8, "checksum");
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 0x20 : header[i];
  if (sum !== recorded) throw new ArchiveError(`The archive is damaged: a header at byte ${at} fails its checksum.`);
}

/** The name in the header: up to 100 bytes, with up to 155 more of folders before it. */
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
