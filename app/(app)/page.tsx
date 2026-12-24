import { auth } from "@clerk/nextjs/server";
import { AnalysisTable } from "@/components/analyses/analysis-table";
import { StartForm } from "@/components/analyses/start-form";
import { ANALYSIS_LIST_LIMIT, listAnalyses } from "@/lib/data/analyses";
import { requestingOrgId } from "@/lib/data/database";
import { PAGE } from "@/components/ui/page";

// Reading the token and the rows is per-request, and there is no useful page
// without them, so this route renders on the server with the list already in
// the HTML rather than streaming a placeholder first.
export const instant = false;

export default async function DashboardPage({ searchParams }: PageProps<"/">) {
  // From /start: what somebody typed on the landing page, waiting for a press.
  const { repository } = await searchParams;
  const [{ analyses, readAt }, { sessionClaims }, orgId] = await Promise.all([
    listAnalyses(),
    auth(),
    requestingOrgId(),
  ]);
  // Absent until the org_name claim is configured in Clerk (see types/clerk.d.ts).
  const orgName = sessionClaims?.org_name;

  return (
    <main className={`${PAGE} overflow-y-auto`}>
      <AnalysisTable
        analyses={analyses}
        readAt={readAt}
        orgId={orgId}
        workspace={orgName ?? null}
        limited={analyses.length === ANALYSIS_LIST_LIMIT ? `Showing the ${ANALYSIS_LIST_LIMIT} most recent.` : null}
      >
        <StartForm address={typeof repository === "string" ? repository : ""} />
      </AnalysisTable>
    </main>
  );
}
