import { notFound } from "next/navigation";
import { RerunButton } from "@/components/analyses/rerun-button";
import { RunView } from "@/components/analyses/run-view";
import { Explorer } from "@/components/map/explorer";
import { PAGE } from "@/components/page";
import { isAnalysisId, readAnalysis } from "@/lib/analyses";
import { shown } from "@/lib/agent/conversation";
import { tracing } from "@/lib/ai/tracing";
import { readConversation } from "@/lib/conversations";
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
    const askedBefore = (await readConversation(analysis.id, analysis.run_id)).map(shown);
    return (
      <Explorer
        analysisId={analysis.id}
        runId={analysis.run_id}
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
        askedBefore={askedBefore}
      />
    );
  }

  if (analysis.status === "complete") {
    return (
      <main className={`${PAGE} overflow-y-auto`}>
        <div className="mx-auto max-w-2xl px-6 pt-10 pb-12">
          <h1 className="font-mono text-xl leading-7 font-medium wrap-anywhere">{repository}</h1>
          <p className="max-w-[60ch] pt-2 pb-5 leading-6 text-ink-muted">
            This analysis was stored before roles and routes were read, so it has no map this version can show. Run it
            again to read the repository now.
          </p>
          <RerunButton analysisId={analysis.id} runId={analysis.run_id} />
        </div>
      </main>
    );
  }

  return (
    // Keyed by run, so a run started again begins with a clean slate.
    <main key={analysis.run_id} className={`${PAGE} overflow-y-auto`}>
      <RunView
        analysisId={analysis.id}
        runId={analysis.run_id}
        repository={repository}
        initial={{
          status: analysis.status,
          stage: analysis.stage,
          message: analysis.status === "failed" ? analysis.error : analysis.message,
        }}
        stale={isStale(analysis.status, analysis.started_at, readAt)}
        startedAt={analysis.started_at}
      />
    </main>
  );
}
