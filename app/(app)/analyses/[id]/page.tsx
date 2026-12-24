import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { RerunButton } from "@/components/analyses/rerun-button";
import { RunView } from "@/components/analyses/run-view";
import { Explorer } from "@/components/map/explorer";
import { PAGE } from "@/components/ui/page";
import { isAnalysisId, openAnalysisForReading } from "@/lib/data/analyses";
import { isSignedIn } from "@/lib/data/database";
import { shown } from "@/lib/agent/conversation";
import { tracing } from "@/lib/ai/tracing";
import { readConversation } from "@/lib/data/conversations";
import { explainedInDemo, type Subject } from "@/lib/data/explanations";
import { isStale } from "@/lib/data/progress";

// Per-request, like the dashboard: there's nothing to show before the row is read.
export const instant = false;

/** What the address says is selected. Whether it's on the map is the map's to say. */
function linkedIn({ file, folder }: Awaited<PageProps<"/analyses/[id]">["searchParams"]>): Subject | null {
  if (typeof file === "string" && file !== "") return { kind: "file", path: file };
  if (typeof folder === "string" && folder !== "") return { kind: "folder", path: folder };
  return null;
}

/** Read once for a request, though both the tab's title and the page want it. */
const open = cache(openAnalysisForReading);

/** Several maps open in several tabs are told apart by their repositories. */
export async function generateMetadata({ params }: PageProps<"/analyses/[id]">): Promise<Metadata> {
  const { id } = await params;
  const opened = isAnalysisId(id) ? await open(id) : null;
  if (opened === null) return { title: "No such page" };
  const { owner, name } = opened.read.analysis.project;
  return { title: `${owner}/${name}`, description: `The files and imports of github.com/${owner}/${name}, as a map.` };
}

// One analysis: its map once it has one, and its run until then.
//
// Signed out, this is how the demo is seen: the proxy lets the address
// through, and the policies decide what it shows, which is the demo
// workspace's maps and nothing else. Any other one goes to sign-in, whether or
// not it exists: it may be a link to their own workspace's map.
export default async function AnalysisPage({ params, searchParams }: PageProps<"/analyses/[id]">) {
  const { id } = await params;
  if (!isAnalysisId(id)) notFound();
  const link = linkedIn(await searchParams);
  const opened = await open(id);
  if (opened === null) {
    if (await isSignedIn()) notFound();
    const back = link === null ? "" : `?${link.kind}=${encodeURIComponent(link.path)}`;
    redirect(`/sign-in?redirect_url=${encodeURIComponent(`/analyses/${id}${back}`)}`);
  }
  const { analysis, graph, readAt } = opened.read;
  const repository = `${analysis.project.owner}/${analysis.project.name}`;
  const demo = opened.demo ? { signedIn: await isSignedIn(), explained: await explainedInDemo(opened) } : null;

  if (graph !== null && analysis.commit_sha !== null) {
    // A demo visitor has no conversation; a conversation is one member's own.
    const askedBefore = demo !== null ? [] : (await readConversation(analysis.id, analysis.run_id)).turns.map(shown);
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
        demo={demo}
        askedBefore={askedBefore}
        link={link}
      />
    );
  }

  // Its progress is told over a channel only members may join, so a visitor
  // would watch a run that never moves.
  if (demo !== null) {
    return (
      <main className={`${PAGE} overflow-y-auto`}>
        <div className="mx-auto max-w-2xl px-6 pt-10 pb-12">
          <h1 className="font-mono text-xl leading-7 font-medium wrap-anywhere">{repository}</h1>
          <p className="max-w-[60ch] pt-2 leading-6 text-ink-muted">
            This demo analysis has no map to show right now.
          </p>
        </div>
      </main>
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
