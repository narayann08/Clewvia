import { auth } from "@clerk/nextjs/server";
import { ANALYSIS_LIST_LIMIT, listAnalyses, type AnalysisListItem } from "@/lib/analyses";
import { Constants, type Enums } from "@/types/database";

// Reading the token and the rows is per-request, and there is no useful page
// without them, so this route renders on the server with the list already in
// the HTML rather than streaming a placeholder first.
export const instant = false;

type Stage = Enums<"analysis_stage">;
type Status = Enums<"analysis_status">;

// Both in the database enums' order: stages in the order a run moves through
// them, statuses in lifecycle order.
const STAGES = Constants.public.Enums.analysis_stage;
const STATUSES = Constants.public.Enums.analysis_status;

const STAGE_VERB: Record<Stage, string> = {
  fetch: "fetching",
  select: "selecting files",
  parse: "parsing",
  store: "storing",
};

function stateLabel({ status, stage }: AnalysisListItem): string {
  switch (status) {
    case "running":
      return STAGE_VERB[stage];
    case "complete":
      return "complete";
    case "failed":
      return `failed while ${STAGE_VERB[stage]}`;
  }
}

// Finished runs recede; the ones that need attention don't.
const LABEL_TONE: Record<Status, string> = {
  running: "text-ink",
  complete: "text-ink-muted",
  failed: "text-fail",
};

// The mark for each status, shared by the stage track and the header summary
// so the summary doubles as the track's legend.
const STATUS_MARK: Record<Status, string> = {
  running: "hatched text-ink",
  complete: "bg-ink-muted",
  failed: "bg-fail",
};

function segmentTone(status: Status, index: number, reached: number): string {
  if (status === "complete" || index < reached) return STATUS_MARK.complete;
  if (index > reached) return "bg-line";
  return STATUS_MARK[status];
}

// One segment per stage, filled up to the one the run is in. The label beside
// it says the same thing in words, so this is hidden from screen readers.
function StageTrack({ status, stage }: { status: Status; stage: Stage }) {
  const reached = STAGES.indexOf(stage);
  return (
    <span aria-hidden className="flex gap-0.5">
      {STAGES.map((name, index) => (
        <span key={name} className={`h-1.5 w-4 rounded-[1px] ${segmentTone(status, index, reached)}`} />
      ))}
    </span>
  );
}

function countByStatus(analyses: AnalysisListItem[]): Record<Status, number> {
  const counts: Record<Status, number> = { running: 0, complete: 0, failed: 0 };
  for (const { status } of analyses) counts[status] += 1;
  return counts;
}

function ago(timestamp: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(timestamp)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

// Relative on the page, exact on hover. UTC, so the server's timezone never
// decides what the page says.
function When({ timestamp, now }: { timestamp: string; now: number }) {
  const exact = `${new Date(timestamp).toISOString().slice(0, 16).replace("T", " ")} UTC`;
  return (
    <time dateTime={timestamp} title={exact}>
      {ago(timestamp, now)}
    </time>
  );
}

function Absent() {
  return <span className="text-ink-muted">—</span>;
}

export default async function DashboardPage() {
  const [{ analyses, readAt }, { sessionClaims }] = await Promise.all([listAnalyses(), auth()]);
  // Absent until the org_name claim is configured in Clerk (see types/clerk.d.ts).
  const orgName = sessionClaims?.org_name;
  const counts = countByStatus(analyses);

  return (
    <div>
      {/* px-3 throughout lines everything up with the wordmark in the top bar. */}
      <header className="flex h-10 items-center gap-3 border-b border-line px-3">
        <h1 className="text-sm font-semibold">{orgName ?? "Analyses"}</h1>
        <span className="text-ink-muted tabular-nums">
          {analyses.length} {analyses.length === 1 ? "analysis" : "analyses"}
        </span>
        <ul className="ml-auto hidden items-center gap-4 text-ink-muted sm:flex">
          {STATUSES.filter((status) => counts[status] > 0).map((status) => (
            <li key={status} className="flex items-center gap-1.5">
              <span aria-hidden className={`h-1.5 w-3 rounded-[1px] ${STATUS_MARK[status]}`} />
              <span className="tabular-nums">{counts[status]}</span> {status}
            </li>
          ))}
        </ul>
      </header>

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
            {analyses.length === 0 ? (
              <tr className="border-b border-line">
                <td colSpan={5} className="px-3 py-6 text-ink-muted">
                  Nobody in this organization has analysed a repository yet.
                </td>
              </tr>
            ) : (
              analyses.map((analysis) => (
                <tr key={analysis.id} className="border-b border-line align-top">
                  <td className="px-3 py-1.5">
                    <span className="font-mono text-xs">
                      <span className="text-ink-muted">{analysis.project.owner}/</span>
                      {analysis.project.name}
                    </span>
                    {analysis.error && <p className="text-ink-muted">{analysis.error}</p>}
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    <span className="flex items-center gap-2.5">
                      <StageTrack status={analysis.status} stage={analysis.stage} />
                      <span className={LABEL_TONE[analysis.status]}>{stateLabel(analysis)}</span>
                    </span>
                  </td>
                  <td className="px-3 py-1.5 font-mono text-xs text-ink-muted">
                    {analysis.commit_sha ? (
                      <span title={analysis.commit_sha}>{analysis.commit_sha.slice(0, 7)}</span>
                    ) : (
                      <Absent />
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-right whitespace-nowrap text-ink-muted tabular-nums">
                    <When timestamp={analysis.created_at} now={readAt} />
                  </td>
                  <td className="px-3 py-1.5 text-right whitespace-nowrap text-ink-muted tabular-nums">
                    {analysis.finished_at ? (
                      <When timestamp={analysis.finished_at} now={readAt} />
                    ) : (
                      <Absent />
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {analyses.length === ANALYSIS_LIST_LIMIT && (
        <p className="px-3 py-2 text-ink-muted">Showing the {ANALYSIS_LIST_LIMIT} most recent.</p>
      )}
    </div>
  );
}
