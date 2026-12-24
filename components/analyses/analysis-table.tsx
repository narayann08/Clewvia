"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { connectionText, useProgressChannel } from "@/components/live/use-progress-channel";
import type { AnalysisListItem } from "@/lib/data/analyses";
import { isDeletion, isStale, organizationTopic, readOrganizationProgress, type Progress } from "@/lib/data/progress";
import { DeleteAnalysis } from "./delete-analysis";
import { StartExample } from "./start-form";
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

// Somewhere to start, for a workspace with nothing in it: the ones in the
// demo, each showing a different framework's conventions.
const EXAMPLES = [
  { repository: "shadcn-ui/taxonomy", framework: "Next.js" },
  { repository: "pmndrs/zustand", framework: "React" },
  { repository: "hagopj13/node-express-boilerplate", framework: "Express" },
] as const;

const STATE_ORDER: readonly RunState[] = ["running", "stalled", "complete", "failed"];

// The dashboard's rows, kept current by the organization's channel. A stage
// moving inside a run the page already shows is written straight into its
// row. Anything the rows as read can't hold (a run starting, a run ending,
// an analysis the page hasn't seen, one deleted) reads the rows again, once.
export function AnalysisTable({
  analyses,
  readAt,
  orgId,
  workspace,
  limited,
  children,
}: {
  analyses: AnalysisListItem[];
  readAt: number;
  orgId: string;
  /** The organization's name, when the session says. */
  workspace: string | null;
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
  // Rows that weren't there the last time the rows were read, which fade in.
  // None on first load: the page arrives whole.
  const [arrived, setArrived] = useState<ReadonlySet<string>>(() => new Set());
  if (rowsSeen !== analyses) {
    const before = new Set(rowsSeen.map((a) => a.id));
    setArrived(new Set(analyses.filter((a) => !before.has(a.id)).map((a) => a.id)));
    setRowsSeen(analyses);
    setHeard((current) => new Map([...current].filter(([, h]) => h.n > askedAfter)));
  }
  // The last message heard about each analysis, kept past a reread so the row
  // it lit finishes fading. Its parity picks the animation's name, so each new
  // message restarts it.
  const [lastHeard, setLastHeard] = useState<ReadonlyMap<string, number>>(() => new Map());

  /** The repository last deleted from here, said under the rows. */
  const [deleted, setDeleted] = useState<string | null>(null);

  function readRowsAgain() {
    setAskedAfter(arrivals.current);
    router.refresh();
  }

  const connection = useProgressChannel(
    organizationTopic(orgId),
    (payload) => {
      if (isDeletion(payload)) return readRowsAgain();
      const message = readOrganizationProgress(payload);
      if (message === null) return;
      const { analysis, ...progress } = message;
      arrivals.current += 1;
      const n = arrivals.current;
      setHeard((current) => new Map(current).set(analysis, { progress, n }));
      setLastHeard((current) => new Map(current).set(analysis, n));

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
    const state = live === undefined && isStale(item.status, item.started_at, readAt) ? "stalled" : progress.status;
    return { item, progress, state };
  });

  function motionOf(id: string): string {
    if (arrived.has(id)) return "arrive";
    const n = lastHeard.get(id);
    return n === undefined ? "" : n % 2 === 0 ? "changed-a" : "changed-b";
  }

  const counts = new Map<RunState, number>();
  for (const { state } of rows) counts.set(state, (counts.get(state) ?? 0) + 1);

  return (
    <div className="mx-auto max-w-[1080px] px-6 pt-10 pb-12 max-md:px-4 max-md:pt-6">
      <div className="grid items-start gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,1fr)_32rem]">
        <header>
          <h1 className="text-[28px] leading-8 font-semibold tracking-[-0.015em]">Analyses</h1>
          <p className="pt-1 leading-6 text-ink-muted tabular-nums">
            {analyses.length} {analyses.length === 1 ? "repository" : "repositories"}
            {workspace !== null && <> in {workspace}</>}
          </p>
        </header>
        {children}
      </div>

      {/* The frame stays the same with or without rows, so switching
          organization changes the rows and nothing else. */}
      <div className="mt-8 overflow-x-auto rounded-xl border border-line bg-panel">
        <table className="w-full border-collapse text-left leading-5 md:min-w-2xl">
          <thead>
            <tr className="border-b border-line text-[13px] text-ink-muted">
              {/* Under half, so the state stays near the name it belongs to. */}
              <th className="h-10 w-[42%] px-5 font-normal max-md:w-[58%] max-md:px-3">Repository</th>
              <th className="h-10 px-5 font-normal max-md:px-3">State</th>
              <th className="h-10 px-5 font-normal max-md:hidden">Commit</th>
              <th className="h-10 px-5 text-right font-normal max-md:hidden">Started</th>
              <th className="h-10 px-5 text-right font-normal max-md:hidden">Finished</th>
              <th className="h-10 w-12">
                <span className="sr-only">Delete</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-5 py-10 text-ink-muted max-md:px-3">
                  <p>Nothing here yet. Paste a public repository above, or start with one of these:</p>
                  <ul className="flex flex-col items-start gap-1 pt-3">
                    {EXAMPLES.map(({ repository, framework }) => (
                      <li key={repository} className="wrap-anywhere">
                        <StartExample repository={repository} />{" "}
                        <span className="pl-1 text-[13px]">{framework}</span>
                      </li>
                    ))}
                  </ul>
                </td>
              </tr>
            ) : (
              rows.map(({ item, progress, state }) => (
                <tr key={item.id} className={`align-top transition-colors hover:bg-raised/50 ${motionOf(item.id)}`}>
                  <td className="px-5 py-3 wrap-anywhere max-md:px-3">
                    <Link href={`/analyses/${item.id}`} className="rounded-sm font-mono text-[13px] hover:text-accent">
                      <span className="text-ink-muted">{item.project.owner}/</span>
                      <span className="font-medium">{item.project.name}</span>
                    </Link>
                    {/* What a running stage is doing, or why a run failed. */}
                    {progress.status !== "complete" && progress.message !== null && (
                      <p className="pt-0.5 text-[13px] text-ink-muted">{progress.message}</p>
                    )}
                  </td>
                  <td className="px-5 py-3 whitespace-nowrap max-md:px-3 max-md:whitespace-normal">
                    <span className="flex items-center gap-3 max-md:flex-col max-md:items-start max-md:gap-1.5">
                      <StageTrack state={state} stage={progress.stage} />
                      <span className={`transition-colors duration-300 ${LABEL_TONE[state]}`}>{stateLabel(state, progress.stage)}</span>
                    </span>
                  </td>
                  <td className="px-5 py-3 font-mono text-[12px] text-ink-muted max-md:hidden">
                    {item.commit_sha ? <span title={item.commit_sha}>{item.commit_sha.slice(0, 7)}</span> : <Absent />}
                  </td>
                  <td className="px-5 py-3 text-right whitespace-nowrap text-ink-muted tabular-nums max-md:hidden">
                    <When timestamp={item.started_at} now={readAt} />
                  </td>
                  <td className="px-5 py-3 text-right whitespace-nowrap text-ink-muted tabular-nums max-md:hidden">
                    {item.finished_at ? <When timestamp={item.finished_at} now={readAt} /> : <Absent />}
                  </td>
                  <td className="py-1.5 pr-2">
                    <DeleteAnalysis
                      analysisId={item.id}
                      repository={`${item.project.owner}/${item.project.name}`}
                      running={state === "running"}
                      onDeleted={() => setDeleted(`${item.project.owner}/${item.project.name}`)}
                    />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 pt-4 text-[13px] text-ink-muted">
        <p className={connection.state === "down" ? "text-fail" : ""}>
          {limited !== null && <>{limited} </>}
          {connectionText(connection)}
          <span role="status">{deleted !== null && <> · Deleted {deleted}</>}</span>
        </p>
        {/* The track's own key, and how many rows are in each state. */}
        <ul className="flex items-center gap-5">
          {STATE_ORDER.filter((state) => counts.has(state)).map((state) => (
            <li key={state} className="flex items-center gap-2">
              <span aria-hidden className={`h-1.5 w-4 rounded-xs ${STATE_MARK[state]}`} />
              <span>
                <span className="tabular-nums">{counts.get(state)}</span> {state}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
