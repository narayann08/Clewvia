import type { ParseResult } from "@/parser/contract";
import type { Json } from "@/types/database";
import type { Label, Labelling } from "../data/labels";
import type { Stage } from "../data/progress";
import type { NotExtracted } from "./archive";
import type { Run } from "./run";
import type { ServerWriter } from "./writer";

// What a run writes to its analysis: the stage it's in, then its graph or why
// it failed. The database publishes each change to whoever is watching, from a
// trigger on the row, so nothing here talks to the browser.
//
// Every write asks for the row by the analysis and the run. Starting an
// analysis again gives it a new run id, so a run that has been replaced matches
// no row and can't write over the one that replaced it.

/** The run has been replaced by a newer one, or its analysis deleted. It stops without writing. */
export class Superseded extends Error {}

export interface RunRecord {
  /** Moves the analysis to a stage, and says what the stage is doing. */
  enter(stage: Stage, message: string, extra?: { commit_sha?: string }): Promise<void>;
  /** Whether the analysis has been started again since this run began. */
  isReplaced(): Promise<boolean>;
  /** Saves the graph and marks the analysis complete, together or not at all. */
  store(graph: Graph, message: string): Promise<void>;
  /** Marks the analysis failed. Its stage is left as it was, so it names the one that failed. */
  fail(reason: string): Promise<void>;
}

export interface Graph {
  result: ParseResult;
  labels: Label[];
  labelling: Labelling;
  notExtracted: NotExtracted[];
}

export function recordOf(writer: ServerWriter, run: Run): RunRecord {
  return {
    async enter(stage, message, extra = {}) {
      const { data, error } = await writer
        .from("analyses")
        .update({ stage, message, ...extra })
        .eq("id", run.analysisId)
        .eq("run_id", run.runId)
        .eq("status", "running")
        .select("id");
      if (error) throw new Error(`Recording the ${stage} stage failed: ${error.message}`);
      if (data.length === 0) throw new Superseded();
    },

    // A check that fails says no: the run carries on, and storing still
    // refuses one that isn't current.
    async isReplaced() {
      const { data, error } = await writer
        .from("analyses")
        .select("id")
        .eq("id", run.analysisId)
        .eq("run_id", run.runId)
        .eq("status", "running")
        .maybeSingle();
      if (error) {
        console.error(`Analysis ${run.analysisId}: couldn't check whether this run was replaced:`, error);
        return false;
      }
      return data === null;
    },

    async store({ result, labels, labelling, notExtracted }, message) {
      // One database function, so it's one transaction. It returns false, and
      // writes nothing, for a run that isn't current.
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
        p_labels: toJson(labels),
        p_labelling: toJson(labelling),
        p_message: message,
      });
      if (error) throw new Error(`Saving the graph failed: ${error.message}`);
      if (!data) throw new Superseded();
    },

    async fail(reason) {
      const { error } = await writer
        .from("analyses")
        .update({ status: "failed", error: reason })
        .eq("id", run.analysisId)
        .eq("run_id", run.runId)
        .eq("status", "running");
      if (error) throw new Error(error.message);
    },
  };
}

/**
 * Postgres refuses a NUL character and half of a surrogate pair, and one import
 * of "\0virtual" would lose the whole map. The first is kept as it's written in
 * code, and the second becomes the replacement character.
 */
function storable(text: string): string {
  return text.toWellFormed().replaceAll("\u0000", "\\0");
}

// The parser's output is plain data, but its interfaces don't carry the index
// signature supabase-js's Json type asks for. Walking it builds a value that
// genuinely is Json, with nothing asserted, and anything that isn't plain data
// fails here rather than arriving in the database as something else.
function toJson(value: unknown): Json {
  if (typeof value === "string") return storable(value);
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map(toJson);
  if (typeof value === "object") {
    const out: { [key: string]: Json } = {};
    for (const [key, v] of Object.entries(value)) out[key] = toJson(v);
    return out;
  }
  throw new Error(`Can't store ${String(value)} as JSON`);
}
