import { Constants, type Enums } from "@/types/database";

// What a run is doing, as both the server and the browser describe it. No
// server code in here: the progress page and the dashboard import it.

export type Stage = Enums<"analysis_stage">;
export type Status = Enums<"analysis_status">;

/** In the order a run moves through them. */
export const STAGES = Constants.public.Enums.analysis_stage;
export const STATUSES = Constants.public.Enums.analysis_status;

export const STAGE_NAME: Record<Stage, string> = {
  fetch: "Fetch",
  select: "Select",
  parse: "Parse",
  store: "Store",
};

export const STAGE_VERB: Record<Stage, string> = {
  fetch: "fetching",
  select: "selecting files",
  parse: "parsing",
  store: "storing",
};

/** What the database publishes each time a run's stage moves, and all it publishes. */
export interface Progress {
  status: Status;
  stage: Stage;
  /** What the stage is doing; for a failed run, why it failed. */
  message: string | null;
}

/** An analysis's channel. The database names it the same way (private.analysis_topic). */
export function analysisTopic(analysisId: string): string {
  return `analysis:${analysisId}`;
}

/** The event the database publishes on that channel. */
export const PROGRESS_EVENT = "progress";

/** A broadcast's payload, checked rather than trusted: it arrives over a socket. */
export function readProgress(payload: unknown): Progress | null {
  if (typeof payload !== "object" || payload === null) return null;
  const status = STATUSES.find((s) => s === Reflect.get(payload, "status"));
  const stage = STAGES.find((s) => s === Reflect.get(payload, "stage"));
  const message: unknown = Reflect.get(payload, "message");
  if (status === undefined || stage === undefined) return null;
  if (message !== null && typeof message !== "string") return null;
  return { status, stage, message };
}

// Nothing here has a queue or a timeout, so a process that stops mid-run
// leaves its row saying it's still going. Past this, an unfinished run is
// called stale. Well over what a repository inside the download limits takes.
export const STALE_AFTER_MS = 5 * 60 * 1000;

export function isStale(status: Status, startedAt: string, now: number): boolean {
  return status === "running" && now - Date.parse(startedAt) > STALE_AFTER_MS;
}

/** What the organization's channel publishes: the same, and which analysis it's about. */
export interface AnalysisProgress extends Progress {
  analysis: string;
}

/** The organization's channel, which the dashboard joins. The database names it the same way (private.organization_topic). */
export function organizationTopic(orgId: string): string {
  return `organization:${orgId}`;
}

/**
 * Whether a broadcast says an analysis was deleted: published once, on both
 * channels. It has no status, so readProgress takes it for nothing.
 */
export function isDeletion(payload: unknown): boolean {
  return typeof payload === "object" && payload !== null && Reflect.get(payload, "deleted") === true;
}

export function readOrganizationProgress(payload: unknown): AnalysisProgress | null {
  const progress = readProgress(payload);
  if (progress === null || typeof payload !== "object" || payload === null) return null;
  const analysis: unknown = Reflect.get(payload, "analysis");
  return typeof analysis === "string" ? { ...progress, analysis } : null;
}
