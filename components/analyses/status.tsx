import { STAGE_VERB, STAGES, type Stage, type Status } from "@/lib/data/progress";

// How a run's state looks, wherever it's shown. No hooks, so server and client
// components both use it.

/** A status, or a run still marked running that has stopped moving. */
export type RunState = Status | "stalled";

export function stateLabel(state: RunState, stage: Stage): string {
  switch (state) {
    case "running":
      return STAGE_VERB[stage];
    case "stalled":
      return `stalled while ${STAGE_VERB[stage]}`;
    case "complete":
      return "complete";
    case "failed":
      return `failed while ${STAGE_VERB[stage]}`;
  }
}

// Finished runs recede; the ones that need attention don't.
export const LABEL_TONE: Record<RunState, string> = {
  running: "text-ink",
  stalled: "text-fail",
  complete: "text-ink-muted",
  failed: "text-fail",
};

// The mark for each state, shared by the stage track and the dashboard's
// summary so the summary doubles as the track's legend. Hatched is work in
// progress; a stalled run is hatched in the failure colour, in progress and
// stopped.
export const STATE_MARK: Record<RunState, string> = {
  running: "hatched text-ink",
  stalled: "hatched text-fail",
  complete: "bg-ink-muted",
  failed: "bg-fail",
};

function segmentTone(state: RunState, index: number, reached: number): string {
  if (state === "complete" || index < reached) return STATE_MARK.complete;
  if (index > reached) return "bg-line";
  return STATE_MARK[state];
}

// One segment per stage, filled up to the one the run is in. The label beside
// it says the same thing in words, so this is hidden from screen readers.
export function StageTrack({ state, stage }: { state: RunState; stage: Stage }) {
  const reached = STAGES.indexOf(stage);
  return (
    <span aria-hidden className="flex gap-0.5">
      {STAGES.map((name, index) => (
        // A stage that finishes fills in rather than flipping.
        <span key={name} className={`h-1.5 w-4 rounded-xs transition-colors duration-300 ${segmentTone(state, index, reached)}`} />
      ))}
    </span>
  );
}

function ago(timestamp: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(timestamp)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/** Exact, in UTC, so the server's timezone never decides what the page says. */
export function exactTime(timestamp: string): string {
  return `${new Date(timestamp).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

// Relative on the page, exact on hover.
export function When({ timestamp, now }: { timestamp: string; now: number }) {
  return (
    <time dateTime={timestamp} title={exactTime(timestamp)}>
      {ago(timestamp, now)}
    </time>
  );
}

export function Absent() {
  return <span className="text-ink-muted">—</span>;
}
