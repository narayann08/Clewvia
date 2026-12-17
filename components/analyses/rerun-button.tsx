"use client";

import { useActionState } from "react";
import { rerunAnalysis } from "@/app/(app)/actions";
import { OUTLINED } from "@/components/button";

// Running an analysis again is asked for here, from the analysis, never by
// pasting its address again.
export function RerunButton({ analysisId, label = "Run again" }: { analysisId: string; label?: string }) {
  const [error, action, pending] = useActionState(rerunAnalysis, null);
  return (
    <form action={action} className="flex min-w-0 items-center gap-2">
      <input type="hidden" name="analysis" value={analysisId} />
      <button type="submit" disabled={pending} className={OUTLINED}>
        {pending ? "Starting…" : label}
      </button>
      {error !== null && <span className="text-[13px] leading-5 text-fail" title={error}>{error}</span>}
    </form>
  );
}
