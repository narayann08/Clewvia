import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ParseResult } from "@/parser/contract";
import { parseSelection, selectFiles } from "@/parser/index";
import { labelCache, type LabelCache } from "../ai/cache";
import { labelFiles, type UnnamedFile } from "../ai/label";
import type { RepositoryName } from "../repository-address";
import { downloadRepository, FetchError } from "./github";
import { recordOf, Superseded, type RunRecord } from "./record";
import { ArchiveError } from "./tar";
import { createServerWriter } from "./writer";

// One run: download the repository, choose its files, parse them, label the
// ones no convention names, store the graph. It happens after the response has
// been sent, in the same process. The stages here are the ones the page shows.

export interface Run extends RepositoryName {
  analysisId: string;
  /** The run this is. If the analysis has been started again since, this one stops writing. */
  runId: string;
  /** Whose run it is, for the cache of labels it reads and adds to. */
  orgId: string;
}

const count = new Intl.NumberFormat("en-US");

/**
 * Runs an analysis to the end, or to a failure that's written down. Never
 * throws: whatever goes wrong is recorded on the analysis, with the stage it
 * went wrong in. If even that write fails, the row is left running and the
 * dashboard shows it as stale once it's old enough.
 */
export async function runAnalysis(run: Run): Promise<void> {
  const writer = createServerWriter();
  const record = recordOf(writer, run);
  let work: string | null = null;
  try {
    work = mkdtempSync(path.join(tmpdir(), "clewvia-"));
    await runStages(run, record, labelCache(writer, run.orgId), work);
  } catch (error) {
    if (error instanceof Superseded) return;
    console.error(`Analysis ${run.analysisId} (${run.owner}/${run.name}) failed:`, error);
    try {
      await record.fail(describe(error));
    } catch (writeError) {
      console.error(`Analysis ${run.analysisId}: couldn't record the failure, so it will show as stale:`, writeError);
    }
  } finally {
    if (work !== null) rmSync(work, { recursive: true, force: true });
  }
}

async function runStages(run: Run, record: RunRecord, labels: LabelCache, work: string) {
  await record.enter("fetch", `Downloading github.com/${run.owner}/${run.name}`);
  const root = path.join(work, "repository");
  mkdirSync(root);
  const archive = await downloadRepository(run, root);

  await record.enter(
    "select",
    `Choosing files among ${count.format(archive.files)} at ${archive.commit.slice(0, 7)} (${megabytes(archive.bytes)} downloaded)`,
    { commit_sha: archive.commit },
  );
  const selection = selectFiles(root);
  const { sources } = selection.walk;

  await record.enter("parse", `Reading the imports of ${count.format(sources.length)} files`);
  const result = parseSelection(selection);

  // The map is complete without labels, so a model that fails costs the labels
  // and not the run: what went unanswered, and why, is stored with the graph
  // and shown beside it.
  const unnamed = filesWithoutRole(result, sources);
  if (unnamed.length > 0) {
    await record.enter("parse", `Labelling ${count.format(unnamed.length)} files no convention names`);
  }
  const labelled = await labelFiles(result.adapter, unnamed, labels, record.isReplaced);

  const size = `${count.format(result.files.length)} files and ${count.format(result.edges.length)} edges`;
  await record.enter("store", `Saving ${size}`);
  await record.store({ result, ...labelled, notExtracted: archive.notExtracted }, `Mapped ${size}`);
}

/** The files no convention named, with their text: the only ones the model is asked about. */
function filesWithoutRole(result: ParseResult, sources: readonly { path: string; text: string }[]): UnnamedFile[] {
  const textOf = new Map(sources.map((s) => [s.path, s.text]));
  return result.files
    .filter((f) => f.role === null)
    .map((f) => {
      const text = textOf.get(f.path);
      if (text === undefined) throw new Error(`${f.path} was parsed but has no source`);
      return { path: f.path, hash: f.hash, text };
    });
}

/** Known failures read as they are. Anything else is in the log, and isn't for a member to read. */
function describe(error: unknown): string {
  if (error instanceof FetchError || error instanceof ArchiveError) return error.message;
  return "Something went wrong on the server, so this run stopped. Run it again.";
}

function megabytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
