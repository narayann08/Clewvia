import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { extractArchive, type NotExtracted } from "@/lib/pipeline/archive";
import { downloadArchive } from "@/lib/pipeline/github";
import type { RepositoryName } from "@/lib/repository-address";
import type { ParseResult } from "@/parser/contract";
import { parseSelection, selectFiles } from "@/parser/index";

/** A repository pinned to a commit, so every run of an eval is asked the same questions. */
export interface Pinned extends RepositoryName {
  commit: string;
}

export interface Parsed {
  result: ParseResult;
  textOf: ReadonlyMap<string, string>;
  notExtracted: NotExtracted[];
}

/** The app's own steps, from the archive to the parsed graph. */
export async function parsePinned(repository: Pinned): Promise<Parsed> {
  const work = mkdtempSync(path.join(tmpdir(), "clewvia-eval-"));
  try {
    const tarPath = path.join(work, "archive.tar");
    const root = path.join(work, "repository");
    mkdirSync(root);
    await downloadArchive(repository, tarPath, repository.commit);
    const { commit, notExtracted } = extractArchive(tarPath, root);
    if (commit !== repository.commit) throw new Error(`${repository.name}: asked for ${repository.commit}, got ${commit}`);
    const selection = selectFiles(root);
    const result = parseSelection(selection);
    return { result, textOf: new Map(selection.walk.sources.map((s) => [s.path, s.text])), notExtracted };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
