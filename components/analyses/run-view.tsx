"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { readAnalysisProgress } from "@/app/(app)/actions";
import { connectionText, useProgressChannel } from "@/components/live/use-progress-channel";
import {
  analysisTopic,
  readProgress,
  STAGE_NAME,
  STAGE_VERB,
  STAGES,
  STALE_AFTER_MS,
  type Progress,
  type Stage,
} from "@/lib/progress";
import { RerunButton } from "./rerun-button";
import { exactTime, STATE_MARK, type RunState } from "./status";

// An analysis that isn't a map yet: its run going stage by stage, or stopped.
// Each stage the database publishes is shown as it arrives; a run that
// completes turns into its map.
export function RunView({
  analysisId,
  repository,
  initial,
  stale,
  startedAt,
}: {
  analysisId: string;
  /** owner/name. */
  repository: string;
  initial: Progress;
  /** Still running when read, and older than a run should take. */
  stale: boolean;
  startedAt: string;
}) {
  const router = useRouter();
  const [progress, setProgress] = useState(initial);
  // What each stage said while this page watched. Only the stage a run is in
  // is published, so earlier ones are known only if they were seen.
  const [said, setSaid] = useState<Partial<Record<Stage, string>>>(() =>
    initial.status === "running" && initial.message !== null ? { [initial.stage]: initial.message } : {},
  );
  const [heardLive, setHeardLive] = useState(false);
  const [catchUpFailure, setCatchUpFailure] = useState<string | null>(null);
  const arrivals = useRef(0);

  function apply(next: Progress) {
    setProgress(next);
    if (next.status === "running" && next.message !== null) {
      const message = next.message;
      // Back at the first stage is a new run: what the last one said is gone.
      setSaid((current) => (next.stage === "fetch" ? { fetch: message } : { ...current, [next.stage]: message }));
    }
    // The server renders the map in place of this.
    if (next.status === "complete") router.refresh();
  }

  const connection = useProgressChannel(
    analysisTopic(analysisId),
    (payload) => {
      const next = readProgress(payload);
      if (next === null) return;
      arrivals.current += 1;
      setHeardLive(true);
      apply(next);
    },
    () => {
      // Anything heard while this was on its way is newer than what it says.
      const before = arrivals.current;
      readAnalysisProgress(analysisId).then(
        (now) => {
          setCatchUpFailure(null);
          if (now !== null && arrivals.current === before) apply(now);
        },
        (error: unknown) => setCatchUpFailure(error instanceof Error ? error.message : String(error)),
      );
    },
  );

  // A message from the run is the evidence it hasn't stopped.
  const state: RunState = progress.status === "running" && stale && !heardLive ? "stale" : progress.status;
  const reached = STAGES.indexOf(progress.stage);

  return (
    <div className="max-w-2xl px-3 py-3">
      <h1 className="font-mono text-sm font-semibold">{repository}</h1>
      <p className="text-xs text-ink-muted">Started {exactTime(startedAt)}</p>

      <ol className="mt-3 rounded-sm border border-line">
        {STAGES.map((stage, index) => {
          const done = state === "complete" || index < reached;
          const current = !done && index === reached;
          return (
            <li key={stage} className="flex min-h-7 items-baseline gap-2.5 border-b border-line px-2 py-1 last:border-b-0">
              <span
                aria-hidden
                className={`h-1.5 w-4 shrink-0 self-center rounded-[1px] ${
                  done ? STATE_MARK.complete : current ? STATE_MARK[state] : "bg-line"
                }`}
              />
              <span className={`w-12 shrink-0 ${done || current ? "text-ink" : "text-ink-muted"}`}>
                {STAGE_NAME[stage]}
              </span>
              <span className="min-w-0 text-xs break-words text-ink-muted">
                {said[stage] ?? (current && state === "running" ? `${STAGE_VERB[stage]}…` : null)}
              </span>
            </li>
          );
        })}
      </ol>

      {state === "failed" && (
        <p className="mt-3 text-fail">
          Failed while {STAGE_VERB[progress.stage]}: {progress.message ?? "no reason was recorded."}
        </p>
      )}
      {state === "stale" && (
        <p className="mt-3 text-fail">
          Still marked {STAGE_VERB[progress.stage]} more than {STALE_AFTER_MS / 60_000} minutes after it started. A
          run that size takes less, so the process running it has most likely stopped.
        </p>
      )}
      {(state === "failed" || state === "stale") && (
        <div className="mt-2">
          <RerunButton analysisId={analysisId} />
        </div>
      )}

      <p className={`mt-3 text-xs ${connection.state === "down" ? "text-fail" : "text-ink-muted"}`}>
        {connectionText(connection)}
      </p>
      {catchUpFailure !== null && (
        <p className="text-xs text-fail">Couldn&apos;t read where the run is now: {catchUpFailure}</p>
      )}
    </div>
  );
}
