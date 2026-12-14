"use client";

import { useState } from "react";
import { parseRepositoryAddress } from "@/lib/repository-address";

// An ordinary form that goes to /start, so the repository travels in the URL
// through sign-in. A mistake is caught here, before anyone is asked to sign in.
export function RepositoryForm() {
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      action="/start"
      method="get"
      onSubmit={(event) => {
        const address = new FormData(event.currentTarget).get("repository");
        const repository = parseRepositoryAddress(typeof address === "string" ? address : "");
        if (!("error" in repository)) return setError(null);
        event.preventDefault();
        setError(repository.error);
      }}
    >
      <label htmlFor="repository" className="block pb-2 text-sm text-ink-muted">
        Public repository
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        {/* 16px on a phone, where iOS zooms the page into anything smaller. */}
        <input
          id="repository"
          name="repository"
          placeholder="github.com/owner/name"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          required
          aria-invalid={error !== null}
          aria-describedby="repository-note"
          className="h-11 w-full min-w-0 rounded-sm border border-line bg-panel px-3 font-mono text-base outline-none focus:border-accent sm:text-sm"
        />
        <button type="submit" className="h-11 shrink-0 rounded-sm bg-ink px-5 text-sm font-medium text-canvas">
          Analyse
        </button>
      </div>
      {/* One line that changes, so a mistake doesn't move the page. */}
      <p
        id="repository-note"
        aria-live="polite"
        className={`pt-3 text-sm leading-normal wrap-anywhere ${error === null ? "text-ink-muted" : "text-fail"}`}
      >
        {error ?? "You'll sign in first, then go straight to the analysis."}
      </p>
    </form>
  );
}
