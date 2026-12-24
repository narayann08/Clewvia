import { io } from "next/cache";
import { FORMAT_VERSION, type ParseResult } from "@/parser/contract";
import { assembleParseResult } from "@/parser/validate";
import type { Json } from "@/types/database";
import { createDatabaseClient, createVisitorClient, isSignedIn, type Db } from "./database";
import { applyLabels, readLabelling, type Labelling } from "./labels";
import { readNotExtracted, type NotExtracted } from "../pipeline/archive";
import type { Progress } from "./progress";

// No organization filter anywhere here: the policies return only the caller's
// organization's rows. If another organization's row ever appears, the bug is
// the policy.

// The dashboard lists the most recent runs and says so when it's cut off here.
export const ANALYSIS_LIST_LIMIT = 100;

export async function listAnalyses() {
  const db = await createDatabaseClient();
  const { data, error } = await db
    .from("analyses")
    .select("id, status, stage, message, error, commit_sha, started_at, finished_at, project:projects(owner, name)")
    .order("started_at", { ascending: false })
    .limit(ANALYSIS_LIST_LIMIT);
  if (error) throw new Error(`Listing analyses failed: ${error.message}`);

  // Relative times on the page are measured from the moment the rows were
  // read. io() keeps that clock read out of any prerender.
  await io();
  return { analyses: data, readAt: Date.now() };
}

export type AnalysisListItem = Awaited<ReturnType<typeof listAnalyses>>["analyses"][number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Anything else can't name an analysis, and the database would answer it with an error. */
export function isAnalysisId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/** What to say when a page asks about a commit that's no longer the one analysed. */
export const ANALYSED_AGAIN =
  "This repository has been analysed again since this page was loaded. Reload to see its map.";

export interface StoredGraph {
  /** As the parser left it, except that files no convention named carry the model's label. */
  result: ParseResult;
  /** The files whose role is the model's label. */
  labelled: string[];
  /** Null for a graph stored before files were labelled. */
  labelling: Labelling | null;
  notExtracted: NotExtracted[];
}

/** The model's labels, apart from what the parser wrote, which is checked against the parser's contract alone. */
function splitLabels(stored: Json): { labels: Json | undefined; parsed: Json } {
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) {
    throw new Error("The stored graph isn't an object");
  }
  const { labels, ...parsed } = stored;
  return { labels, parsed: Object.fromEntries(Object.entries(parsed)) };
}

/** The columns that say whether a row has a graph this version can read, and what the graph doesn't hold itself. */
interface GraphRow {
  id: string;
  status: string;
  format_version: number | null;
  not_extracted: Json | null;
  labelling: Json | null;
}

async function readGraph(db: Db, analysis: GraphRow): Promise<StoredGraph | null> {
  // A graph an older parser stored is missing what this one reads, such as
  // roles and routes. Drawn anyway, it would show every file unclassified and
  // no routes, which is wrong rather than missing, so it's treated as no graph
  // and the run is offered again. That includes the seeded demo rows, which
  // were never stored at all.
  if (analysis.status !== "complete" || analysis.format_version !== FORMAT_VERSION) return null;
  const { data, error } = await db.rpc("analysis_graph", { p_analysis_id: analysis.id });
  if (error) throw new Error(`Reading the graph failed: ${error.message}`);
  if (data === null) return null;
  // Checked against the parser's contract on the way out, the same check its
  // own output passes, so a stored graph that has drifted fails here rather
  // than somewhere in the canvas.
  const { labels, parsed } = splitLabels(data);
  const result = assembleParseResult(parsed);
  const { files, labelled } = applyLabels(result.files, labels);
  return {
    result: { ...result, files },
    labelled,
    labelling: readLabelling(analysis.labelling),
    notExtracted: readNotExtracted(analysis.not_extracted),
  };
}

/** One analysis, and its graph when it has one stored. Null when there's no such analysis to see. */
export async function readAnalysis(id: string, db?: Db) {
  db ??= await createDatabaseClient();
  const { data: analysis, error } = await db
    .from("analyses")
    .select(
      "id, run_id, status, stage, message, error, commit_sha, started_at, finished_at, format_version, not_extracted, labelling, project:projects(owner, name)",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Reading the analysis failed: ${error.message}`);
  if (analysis === null) return null;

  const graph = await readGraph(db, analysis);

  await io();
  return { analysis, graph, readAt: Date.now() };
}

export type ReadAnalysis = NonNullable<Awaited<ReturnType<typeof readAnalysis>>>;

export interface Opened {
  read: ReadAnalysis;
  /**
   * Read through the demo's policy rather than as a member of its workspace:
   * a visitor's, read only. Nothing done for it may call a model or GitHub.
   */
  demo: boolean;
  /** The client it was read with, for anything else read alongside it. */
  db: Db;
}

/**
 * An analysis for a page or an action anybody may reach. A member reads it as
 * themselves; if that finds nothing, or nobody is signed in, it's read as a
 * visitor, which the policies allow for the demo workspace alone. Null when
 * neither may see it.
 */
export async function openAnalysisForReading(id: string): Promise<Opened | null> {
  if (await isSignedIn()) {
    const member = await createDatabaseClient();
    const read = await readAnalysis(id, member);
    if (read !== null) return { read, demo: false, db: member };
  }
  const visitor = createVisitorClient();
  const read = await readAnalysis(id, visitor);
  return read === null ? null : { read, demo: true, db: visitor };
}

/** Where a run is now, for a page catching up with what it missed before it was listening. */
export async function readProgressNow(id: string): Promise<Progress | null> {
  const db = await createDatabaseClient();
  const { data, error } = await db.from("analyses").select("status, stage, message, error").eq("id", id).maybeSingle();
  if (error) throw new Error(`Reading the analysis's progress failed: ${error.message}`);
  if (data === null) return null;
  return { status: data.status, stage: data.stage, message: data.status === "failed" ? data.error : data.message };
}
