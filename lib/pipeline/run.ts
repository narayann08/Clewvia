import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ParseResult } from "@/parser/contract";
import type { Json } from "@/types/database";
import { parseSelection, selectFiles } from "@/parser/index";
import type { Stage } from "../progress";
import { ArchiveError, extractArchive, type NotExtracted } from "./archive";
import { downloadArchive, FetchError, type RepositoryName } from "./github";
import { createRunWriter, type RunWriter } from "./writer";

// One run: fetch the archive, select the files, parse them, store the graph.
// Each stage is written to the analysis as it's entered, and the database
// publishes it from there. Nothing here talks to the browser.

export interface Run extends RepositoryName {
  analysisId: string;
  /** The run this is. If the analysis has been started again since, this one stops writing. */
  runId: string;
}

const count = new Intl.NumberFormat("en-US");

/**
 * Runs an analysis to the end, or to a failure that's written down. Never
 * throws: whatever goes wrong is recorded on the analysis, with the stage it
 * went wrong in. If even that write fails, the row is left running and the
 * dashboard shows it as stale once it's old enough.
 */
export async function runAnalysis(run: Run): Promise<void> {
  const writer = createRunWriter();
  const work = mkdtempSync(path.join(tmpdir(), "clewvia-"));
  try {
    await stages(writer, run, work);
  } catch (error) {
    if (error instanceof Superseded) return;
    console.error(`Analysis ${run.analysisId} (${run.owner}/${run.name}) failed:`, error);
    try {
      await fail(writer, run, describe(error));
    } catch (writeError) {
      console.error(`Analysis ${run.analysisId}: couldn't record the failure, so it will show as stale:`, writeError);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

async function stages(writer: RunWriter, run: Run, work: string) {
  await enter(writer, run, "fetch", `Downloading github.com/${run.owner}/${run.name}`);
  const tarPath = path.join(work, "archive.tar");
  const root = path.join(work, "repository");
  mkdirSync(root);
  const { bytes } = await downloadArchive(run, tarPath);
  const archive = extractArchive(tarPath, root);
  rmSync(tarPath);

  await enter(
    writer,
    run,
    "select",
    `Choosing files among ${count.format(archive.files)} at ${archive.commit.slice(0, 7)} (${megabytes(bytes)} downloaded)`,
    { commit_sha: archive.commit },
  );
  const selection = selectFiles(root);

  await enter(writer, run, "parse", `Reading the imports of ${count.format(selection.walk.sources.length)} files`);
  const result = parseSelection(selection);

  await enter(
    writer,
    run,
    "store",
    `Saving ${count.format(result.files.length)} files and ${count.format(result.edges.length)} edges`,
  );
  await store(writer, run, result, archive.notExtracted);
}

/** A run that has been replaced by a newer one, or set back by someone else. It stops without writing. */
class Superseded extends Error {}

async function enter(
  writer: RunWriter,
  run: Run,
  stage: Stage,
  message: string,
  extra: { commit_sha?: string } = {},
) {
  const { data, error } = await writer
    .from("analyses")
    .update({ stage, message, ...extra })
    .eq("id", run.analysisId)
    .eq("run_id", run.runId)
    .eq("status", "running")
    .select("id");
  if (error) throw new Error(`Recording the ${stage} stage failed: ${error.message}`);
  if (data.length === 0) throw new Superseded();
}

async function store(writer: RunWriter, run: Run, result: ParseResult, notExtracted: NotExtracted[]) {
  const { data, error } = await writer.rpc("store_analysis", {
    p_analysis_id: run.analysisId,
    p_run_id: run.runId,
    // Stored with the graph, so a graph an older parser wrote is known for one.
    p_format_version: result.formatVersion,
    p_adapter: result.adapter,
    p_coverage: toJson(result.coverage),
    p_not_extracted: toJson(notExtracted),
    // Fan counts aren't stored: they're counted again from the edges on the
    // way back out, so they can never disagree with them.
    p_files: toJson(
      result.files.map((f) => ({
        path: f.path,
        folder: f.folder,
        lines: f.lines,
        hash: f.hash,
        entry: f.entry,
        role: f.role,
      })),
    ),
    p_edges: toJson(result.edges),
    p_routes: toJson(result.routes),
    p_message: `Mapped ${count.format(result.files.length)} files and ${count.format(result.edges.length)} edges`,
  });
  if (error) throw new Error(`Saving the graph failed: ${error.message}`);
  if (!data) throw new Superseded();
}

async function fail(writer: RunWriter, run: Run, reason: string) {
  // The stage is left as it was, so it names the one that failed.
  const { error } = await writer
    .from("analyses")
    .update({ status: "failed", error: reason })
    .eq("id", run.analysisId)
    .eq("run_id", run.runId)
    .eq("status", "running");
  if (error) throw new Error(error.message);
}

/** Known failures read as they are; anything else says it was unexpected. */
function describe(error: unknown): string {
  if (error instanceof FetchError || error instanceof ArchiveError) return error.message;
  const message = error instanceof Error ? error.message : String(error);
  return `Unexpected error: ${message}`;
}

function megabytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// The parser's output is plain data, but its interfaces don't carry the index
// signature supabase-js's Json type asks for. Walking it builds a value that
// genuinely is Json, with nothing asserted, and anything that isn't plain data
// fails here rather than arriving in the database as something else.
function toJson(value: unknown): Json {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map(toJson);
  if (typeof value === "object") {
    const out: { [key: string]: Json } = {};
    for (const [key, v] of Object.entries(value)) out[key] = toJson(v);
    return out;
  }
  throw new Error(`Can't store ${String(value)} as JSON`);
}
