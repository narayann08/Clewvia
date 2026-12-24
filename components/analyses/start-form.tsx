"use client";

import { useActionState } from "react";
import { startAnalysis } from "@/app/(app)/actions";
import { FILLED } from "@/components/ui/button";
import { RepositoryIcon } from "@/components/ui/icons";
import { RefusalNote } from "@/components/ui/refusal";

// Paste a repository, land on its analysis: a new one that starts running,
// or the one it already has.
//
// Coming from the landing page, the repository is already in the field and
// waits for a press. A link can bring somebody this far, and no further.
export function StartForm({ address }: { address: string }) {
  const [state, action, pending] = useActionState(startAnalysis, { address, error: null, refused: null });
  const waiting = address !== "" && state.error === null && state.refused === null;
  return (
    <form action={action}>
      <label htmlFor="repository" className="sr-only">
        Public repository
      </label>
      <div className="relative">
        <RepositoryIcon className="pointer-events-none absolute top-3.5 left-4 size-4 text-ink-muted" />
        <input
          id="repository"
          name="repository"
          defaultValue={state.address}
          placeholder="github.com/owner/name"
          autoComplete="off"
          spellCheck={false}
          required
          aria-invalid={state.error !== null}
          aria-describedby={state.error !== null || state.refused !== null ? "repository-error" : undefined}
          className="h-11 w-full rounded-xl border border-line bg-panel pr-28 pl-10 font-mono text-[13px] max-md:pr-24 max-md:pl-9 max-md:text-base aria-invalid:border-fail"
        />
        <button type="submit" disabled={pending} className={`${FILLED} absolute top-1.5 right-1.5`}>
          {pending ? "Opening…" : "Analyse"}
        </button>
      </div>
      {waiting && <p className="pt-2 leading-5 text-ink-muted">Press Analyse to draw its map.</p>}
      {state.error !== null && (
        <p id="repository-error" className="arrive pt-2 leading-5 text-fail">
          {state.error}
        </p>
      )}
      {state.refused !== null && (
        <div id="repository-error">
          <RefusalNote refusal={state.refused} doing="Starting an analysis" className="pt-2 leading-5" />
        </div>
      )}
    </form>
  );
}

/** One press on a suggested repository, for a dashboard with nothing on it. */
export function StartExample({ repository }: { repository: string }) {
  const [state, action, pending] = useActionState(startAnalysis, { address: "", error: null, refused: null });
  return (
    <form action={action} className="inline">
      <input type="hidden" name="repository" value={repository} />
      <button type="submit" disabled={pending} className="rounded-sm font-mono text-[13px] text-accent hover:underline">
        {repository}
      </button>
      {state.error !== null && <p className="pt-1 leading-5 text-fail">{state.error}</p>}
      {state.refused !== null && (
        <RefusalNote refusal={state.refused} doing="Starting an analysis" className="pt-1 leading-5" />
      )}
    </form>
  );
}
