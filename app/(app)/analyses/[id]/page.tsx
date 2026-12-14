import { notFound } from "next/navigation";
import { RerunButton } from "@/components/analyses/rerun-button";
import { RunView } from "@/components/analyses/run-view";
import { MapShell } from "@/components/map/shell";
import { isAnalysisId, readAnalysis } from "@/lib/analyses";
import { tracing } from "@/lib/ai/tracing";
import { isStale } from "@/lib/progress";

// Per-request, like the dashboard: there's nothing to show before the row is read.
export const instant = false;

// One analysis: its map once it has one, and its run until then.
export default async function AnalysisPage({ params }: PageProps<"/analyses/[id]">) {
  const { id } = await params;
  if (!isAnalysisId(id)) notFound();
  const read = await readAnalysis(id);
  if (read === null) notFound();
  const { analysis, graph, readAt } = read;
  const repository = `${analysis.project.owner}/${analysis.project.name}`;

  if (graph !== null && analysis.commit_sha !== null) {
    return (
      <MapShell
        analysisId={analysis.id}
        repository={repository}
        commit={analysis.commit_sha}
        adapter={graph.result.adapter}
        files={graph.result.files}
        edges={graph.result.edges}
        routes={graph.result.routes}
        coverage={graph.result.coverage}
        notExtracted={graph.notExtracted}
        labelled={graph.labelled}
        labelling={graph.labelling}
        tracing={tracing}
      />
    );
  }

  if (analysis.status === "complete") {
    return (
      <div className="max-w-2xl px-3 py-3">
        <h1 className="font-mono text-sm font-semibold">{repository}</h1>
        <p className="mt-2 text-ink-muted">
          This analysis was stored before roles and routes were read, so it has no map this version can show. Run it
          again to read the repository now.
        </p>
        <div className="mt-2">
          <RerunButton analysisId={analysis.id} />
        </div>
      </div>
    );
  }

  return (
    // Keyed by run, so a run started again begins with a clean slate.
    <RunView
      key={analysis.run_id}
      analysisId={analysis.id}
      repository={repository}
      initial={{
        status: analysis.status,
        stage: analysis.stage,
        message: analysis.status === "failed" ? analysis.error : analysis.message,
      }}
      stale={isStale(analysis.status, analysis.started_at, readAt)}
      startedAt={analysis.started_at}
    />
  );
}
