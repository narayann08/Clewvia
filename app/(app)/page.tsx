import { auth } from "@clerk/nextjs/server";
import { ANALYSIS_LIST_LIMIT, listAnalyses, type AnalysisListItem } from "@/lib/analyses";
import type { Enums } from "@/types/database";

// Reading the token and the rows is per-request, and there is no useful page
// without them, so this route renders on the server with the list already in
// the HTML rather than streaming a placeholder first.
export const instant = false;

const STAGE_VERB: Record<Enums<"analysis_stage">, string> = {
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

// UTC, so the server's timezone never decides what the page says.
function startedAt(timestamp: string): string {
  return new Date(timestamp).toISOString().slice(0, 16).replace("T", " ");
}

export default async function DashboardPage() {
  const [analyses, { sessionClaims }] = await Promise.all([listAnalyses(), auth()]);
  // Absent until the org_name claim is configured in Clerk (see types/clerk.d.ts).
  const orgName = sessionClaims?.org_name;

  return (
    <div className="p-4">
      <h1 className="mb-3 text-[13px] font-semibold">
        Analyses
        {analyses.length > 0 && (
          <span className="ml-2 font-normal text-ink-muted">{analyses.length}</span>
        )}
      </h1>

      {analyses.length === 0 ? (
        <p className="text-ink-muted">
          {orgName ? `Nobody in ${orgName} has` : "Nobody in this organization has"} analysed a
          repository yet.
        </p>
      ) : (
        <table className="w-full max-w-4xl border-collapse text-left">
          <thead className="text-ink-muted">
            <tr className="border-b border-line">
              <th className="h-7 pr-6 font-normal">Repository</th>
              <th className="h-7 pr-6 font-normal">State</th>
              <th className="h-7 font-normal">Started (UTC)</th>
            </tr>
          </thead>
          <tbody>
            {analyses.map((analysis) => (
              <tr key={analysis.id} className="border-b border-line align-top">
                <td className="py-1.5 pr-6 font-mono text-xs">
                  {analysis.project.owner}/{analysis.project.name}
                </td>
                <td className="py-1.5 pr-6">
                  {stateLabel(analysis)}
                  {analysis.error && <p className="text-ink-muted">{analysis.error}</p>}
                </td>
                <td className="py-1.5 font-mono text-xs whitespace-nowrap text-ink-muted">
                  <time dateTime={analysis.created_at}>{startedAt(analysis.created_at)}</time>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {analyses.length === ANALYSIS_LIST_LIMIT && (
        <p className="mt-2 text-ink-muted">Showing the {ANALYSIS_LIST_LIMIT} most recent.</p>
      )}
    </div>
  );
}
