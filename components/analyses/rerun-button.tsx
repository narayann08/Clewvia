"use client";

import { useRouter } from "next/navigation";
import { useActionState } from "react";
import { rerunAnalysis } from "@/app/(app)/actions";
import { OUTLINED } from "@/components/ui/button";
import { RefusalNote } from "@/components/ui/refusal";

// Running an analysis again is asked for here, from the analysis, never by
// pasting its address again. It names the run the page is showing, so a page
// left open can't restart a newer run someone else started since.
export function RerunButton({ analysisId, runId, label = "Run again" }: { analysisId: string; runId: string; label?: string }) {
  // Keyed by run, so what the last press said is gone once the page shows a newer one.
  return <RerunForm key={runId} analysisId={analysisId} runId={runId} label={label} />;
}

function RerunForm({ analysisId, runId, label }: { analysisId: string; runId: string; label: string }) {
  const [state, action, pending] = useActionState(rerunAnalysis, null);
  const router = useRouter();

  if (state !== null && "movedOn" in state) {
    return (
      <div className="flex min-w-0 items-center gap-2">
        <span className="text-[13px] leading-5 text-ink-muted">This analysis has been run again since this page loaded.</span>
        <button type="button" onClick={() => router.refresh()} className={OUTLINED}>
          Show the new run
        </button>
      </div>
    );
  }

  return (
    <form action={action} className="flex min-w-0 items-center gap-2">
      <input type="hidden" name="analysis" value={analysisId} />
      <input type="hidden" name="run" value={runId} />
      <button type="submit" disabled={pending} className={OUTLINED}>
        {pending ? "Starting…" : label}
      </button>
      {state !== null && "error" in state && (
        <span className="text-[13px] leading-5 text-fail" title={state.error}>
          {state.error}
        </span>
      )}
      {state !== null && "refused" in state && (
        <RefusalNote refusal={state.refused} doing="Running it again" className="max-w-96 text-[12px] leading-4" />
      )}
    </form>
  );
}
