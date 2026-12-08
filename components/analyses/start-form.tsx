"use client";

import { useActionState } from "react";
import { startAnalysis, type StartState } from "@/app/(app)/actions";

const INITIAL: StartState = { address: "", error: null };

// Paste a repository, land on its analysis: a new one that starts running,
// or the one it already has.
export function StartForm() {
  const [state, action, pending] = useActionState(startAnalysis, INITIAL);
  return (
    <form action={action} className="border-b border-line px-3 py-2">
      <div className="flex items-center gap-2">
        <label htmlFor="repository" className="shrink-0 text-ink-muted">
          Public repository
        </label>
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
          className="h-7 w-full max-w-md rounded-sm border border-line bg-panel px-2 font-mono text-xs outline-none focus:border-accent"
        />
        <button
          type="submit"
          disabled={pending}
          className="h-7 shrink-0 rounded-sm border border-line bg-raised px-3 text-xs disabled:text-ink-muted"
        >
          {pending ? "Opening…" : "Analyse"}
        </button>
      </div>
      {state.error !== null && (
        <p id="repository-error" className="pt-1.5 text-xs text-fail">
          {state.error}
        </p>
      )}
    </form>
  );
}
