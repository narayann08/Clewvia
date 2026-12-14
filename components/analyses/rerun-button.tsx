"use client";

import { useActionState } from "react";
import { rerunAnalysis } from "@/app/(app)/actions";

// Running an analysis again is asked for here, from the analysis, never by
// pasting its address again.
export function RerunButton({ analysisId, label = "Run again" }: { analysisId: string; label?: string }) {
  const [error, action, pending] = useActionState(rerunAnalysis, null);
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="analysis" value={analysisId} />
      <button
        type="submit"
        disabled={pending}
        className="h-6 shrink-0 rounded-sm border border-line bg-raised px-2 text-xs disabled:text-ink-muted"
      >
        {pending ? "Starting…" : label}
      </button>
      {error !== null && <span className="text-xs text-fail">{error}</span>}
    </form>
  );
}
