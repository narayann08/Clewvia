import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { SOURCE_EXTENSIONS, type DirectoryNotEntered, type SkippedFile, type SkipReason } from "./contract";
import { compareStrings, folderOf } from "./paths";

// Past this a file is almost always generated or bundled output. It is still
// counted and reported as skipped, never dropped quietly.
const MAX_BYTES = 1024 * 1024;

export interface SourceText {
  path: string;
  folder: string;
  text: string;
  lines: number;
  hash: string;
}

export interface Walk {
  /** Every file the walk saw: sources.length + skipped.length. */
  found: number;
  sources: SourceText[];
  skipped: SkippedFile[];
  notEntered: DirectoryNotEntered[];
  /** Every directory entered, relative to the root, "." for the root itself. */
  directories: Set<string>;
  /** Relative paths of every package.json found. */
  packageJsons: string[];
}

// Selection is whole directories: every TypeScript or JavaScript file in the
// repository becomes a node, so an import between two of them can never point
// at a node that was left out. The only directories not entered are installed
// dependencies and hidden ones (version control, editor and tool state, build
// caches). A rule about the directory's name, not about any framework.
export function walkRepository(root: string): Walk {
  const walk: Walk = {
    found: 0,
    sources: [],
    skipped: [],
    notEntered: [],
    directories: new Set(),
    packageJsons: [],
  };

  const skip = (rel: string, reason: SkipReason, detail: string) => {
    walk.skipped.push({ path: rel, reason, detail });
  };

  const visit = (relDir: string) => {
    walk.directories.add(relDir);
    const absDir = relDir === "." ? root : `${root}/${relDir}`;
    const entries = readdirSync(absDir, { withFileTypes: true }).sort((a, b) =>
      compareStrings(a.name, b.name),
    );

    for (const entry of entries) {
      const rel = relDir === "." ? entry.name : `${relDir}/${entry.name}`;
      const abs = `${root}/${rel}`;

      // Links are never followed: they can loop, or lead out of the repository.
      if (entry.isSymbolicLink()) {
        if (pointsAtDirectory(abs)) {
          walk.notEntered.push({ path: rel, reason: "symlink" });
        } else {
          walk.found++;
          skip(rel, "symlink", "symbolic link, not followed");
        }
        continue;
      }

      if (entry.isDirectory()) {
        if (entry.name === "node_modules") {
          walk.notEntered.push({ path: rel, reason: "dependencies" });
        } else if (entry.name.startsWith(".")) {
          walk.notEntered.push({ path: rel, reason: "hidden" });
        } else {
          visit(rel);
        }
        continue;
      }

      walk.found++;
      if (entry.name === "package.json") walk.packageJsons.push(rel);

      if (!entry.isFile()) {
        skip(rel, "not-source", "not a regular file");
        continue;
      }

      const extension = path.extname(entry.name);
      if (!SOURCE_EXTENSIONS.includes(extension)) {
        skip(rel, "not-source", extension === "" ? "no extension" : `${extension} file`);
        continue;
      }

      let bytes: Buffer;
      try {
        const size = statSync(abs).size;
        if (size > MAX_BYTES) {
          skip(rel, "too-large", `${(size / 1024 / 1024).toFixed(1)} MiB, over the 1 MiB limit`);
          continue;
        }
        bytes = readFileSync(abs);
      } catch (error) {
        skip(rel, "unreadable", error instanceof Error ? error.message : String(error));
        continue;
      }

      const text = decode(bytes);
      walk.sources.push({
        path: rel,
        folder: folderOf(rel),
        text,
        lines: countLines(text),
        hash: createHash("sha256").update(bytes).digest("hex"),
      });
    }
  };

  visit(".");
  walk.sources.sort((a, b) => compareStrings(a.path, b.path));
  walk.skipped.sort((a, b) => compareStrings(a.path, b.path));
  walk.notEntered.sort((a, b) => compareStrings(a.path, b.path));
  walk.packageJsons.sort(compareStrings);
  return walk;
}

/** UTF-8, unless the file opens with the mark of UTF-16, as some Windows editors save it. */
function decode(bytes: Buffer): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  return bytes.toString("utf8");
}

function pointsAtDirectory(abs: string): boolean {
  try {
    return statSync(abs).isDirectory();
  } catch {
    // A broken link points at nothing; it's reported as a skipped file.
    return false;
  }
}

// A trailing newline ends the last line rather than starting a new one.
function countLines(text: string): number {
  if (text.length === 0) return 0;
  let newlines = 0;
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) newlines++;
  return text.endsWith("\n") ? newlines : newlines + 1;
}
