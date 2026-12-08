"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { connectionText, useProgressChannel } from "@/components/live/use-progress-channel";
import type { AnalysisListItem } from "@/lib/analyses";
import { isStale, organizationTopic, readOrganizationProgress, type Progress } from "@/lib/progress";
import { Absent, LABEL_TONE, STATE_MARK, StageTrack, stateLabel, When, type RunState } from "./status";

/** What a row says now: as read, or as its organization's channel has since said. */
interface Row {
  item: AnalysisListItem;
  progress: Progress;
  state: RunState;
}

/** Heard on the channel, numbered in the order it arrived. */
interface Heard {
  progress: Progress;
  n: number;
}

const STATE_ORDER: readonly RunState[] = ["running", "stale", "complete", "failed"];

// The dashboard's rows, kept current by the organization's channel. A stage
// moving inside a run the page already shows is written straight into its
// row. Anything the rows as read can't hold (a run starting, a run ending,
// an analysis the page hasn't seen) reads the rows again, once.
export function AnalysisTable({
  analyses,
  readAt,
  orgId,
  title,
  limited,
  children,
}: {
  analyses: AnalysisListItem[];
  readAt: number;
  orgId: string;
  title: string;
  /** The list was cut off at the most recent. */
  limited: string | null;
  /** Between the heading and the rows: the form that adds one. */
  children: ReactNode;
}) {
  const router = useRouter();
  const arrivals = useRef(0);
  const [heard, setHeard] = useState<ReadonlyMap<string, Heard>>(() => new Map());
  // The last message heard when the rows were last asked for. Rows read after
  // that already say what it said.
  const [askedAfter, setAskedAfter] = useState(0);
  const [rowsSeen, setRowsSeen] = useState(analyses);
  if (rowsSeen !== analyses) {
    setRowsSeen(analyses);
    setHeard((current) => new Map([...current].filter(([, h]) => h.n > askedAfter)));
  }

  function readRowsAgain() {
    setAskedAfter(arrivals.current);
    router.refresh();
  }

  const connection = useProgressChannel(
    organizationTopic(orgId),
    (payload) => {
      const message = readOrganizationProgress(payload);
      if (message === null) return;
      const { analysis, ...progress } = message;
      arrivals.current += 1;
      const n = arrivals.current;
      setHeard((current) => new Map(current).set(analysis, { progress, n }));

      const shown = analyses.find((a) => a.id === analysis);
      const sameRun = shown !== undefined && shown.status === "running" && progress.status === "running" && progress.stage !== "fetch";
      if (!sameRun) readRowsAgain();
    },
    // Whatever moved between the server reading these rows and the channel
    // being joined was published to nobody.
    readRowsAgain,
  );

  const rows: Row[] = analyses.map((item) => {
    const live = heard.get(item.id)?.progress;
    const progress = live ?? {
      status: item.status,
      stage: item.stage,
      message: item.status === "failed" ? item.error : item.message,
    };
    // Heard from since it was read, so not stopped, whatever its age.
    const state = live === undefined && isStale(item.status, item.started_at, readAt) ? "stale" : progress.status;
    return { item, progress, state };
  });

  const counts = new Map<RunState, number>();
  for (const { state } of rows) counts.set(state, (counts.get(state) ?? 0) + 1);

  return (
    <>
      {/* px-3 throughout lines everything up with the wordmark in the top bar. */}
      <header className="flex h-10 items-center gap-3 border-b border-line px-3">
        <h1 className="text-sm font-semibold">{title}</h1>
        <span className="text-ink-muted tabular-nums">
          {analyses.length} {analyses.length === 1 ? "analysis" : "analyses"}
        </span>
        <ul className="ml-auto hidden items-center gap-4 text-ink-muted sm:flex">
          {STATE_ORDER.filter((state) => counts.has(state)).map((state) => (
            <li key={state} className="flex items-center gap-1.5">
              <span aria-hidden className={`h-1.5 w-3 rounded-[1px] ${STATE_MARK[state]}`} />
              <span className="tabular-nums">{counts.get(state)}</span> {state}
            </li>
          ))}
        </ul>
      </header>

      {children}

      {/* The frame stays the same with or without rows, so switching
          organization changes the rows and nothing else. */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-2xl border-collapse text-left leading-5">
          <thead>
            <tr className="border-b border-line text-xs text-ink-muted">
              <th className="h-8 w-full px-3 font-normal">Repository</th>
              <th className="h-8 px-3 font-normal">State</th>
              <th className="h-8 px-3 font-normal">Commit</th>
              <th className="h-8 px-3 text-right font-normal">Started</th>
              <th className="h-8 px-3 text-right font-normal">Finished</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr className="border-b border-line">
                <td colSpan={5} className="px-3 py-6 text-ink-muted">
                  Nobody in this organization has analysed a repository yet.
                </td>
              </tr>
            ) : (
              rows.map(({ item, progress, state }) => (
                <tr key={item.id} className="border-b border-line align-top">
                  <td className="px-3 py-1.5">
                    <Link href={`/analyses/${item.id}`} className="font-mono text-xs hover:text-accent">
                      <span className="text-ink-muted">{item.project.owner}/</span>
                      {item.project.name}
                    </Link>
                    {/* What a running stage is doing, or why a run failed. */}
                    {progress.status !== "complete" && progress.message !== null && (
                      <p className="text-xs text-ink-muted">{progress.message}</p>
                    )}
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    <span className="flex items-center gap-2.5">
                      <StageTrack state={state} stage={progress.stage} />
                      <span className={LABEL_TONE[state]}>{stateLabel(state, progress.stage)}</span>
                    </span>
                  </td>
                  <td className="px-3 py-1.5 font-mono text-xs text-ink-muted">
                    {item.commit_sha ? <span title={item.commit_sha}>{item.commit_sha.slice(0, 7)}</span> : <Absent />}
                  </td>
                  <td className="px-3 py-1.5 text-right whitespace-nowrap text-ink-muted tabular-nums">
                    <When timestamp={item.started_at} now={readAt} />
                  </td>
                  <td className="px-3 py-1.5 text-right whitespace-nowrap text-ink-muted tabular-nums">
                    {item.finished_at ? <When timestamp={item.finished_at} now={readAt} /> : <Absent />}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <p className={`px-3 py-2 text-xs ${connection.state === "down" ? "text-fail" : "text-ink-muted"}`}>
        {limited !== null && <>{limited} </>}
        {connectionText(connection)}
      </p>
    </>
  );
}
