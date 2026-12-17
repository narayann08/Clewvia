"use client";

import { useActionState } from "react";
import { startAnalysis, type StartState } from "@/app/(app)/actions";
import { FILLED } from "@/components/button";
import { RepositoryIcon } from "@/components/icons";

const INITIAL: StartState = { address: "", error: null };

// Paste a repository, land on its analysis: a new one that starts running,
// or the one it already has.
export function StartForm() {
  const [state, action, pending] = useActionState(startAnalysis, INITIAL);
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
          aria-describedby={state.error === null ? undefined : "repository-error"}
          className="h-11 w-full rounded-xl border border-line bg-panel pr-28 pl-10 font-mono text-[13px] aria-invalid:border-fail"
        />
        <button type="submit" disabled={pending} className={`${FILLED} absolute top-1.5 right-1.5`}>
          {pending ? "Opening…" : "Analyse"}
        </button>
      </div>
      {state.error !== null && (
        <p id="repository-error" className="arrive pt-2 leading-5 text-fail">
          {state.error}
        </p>
      )}
    </form>
  );
}
