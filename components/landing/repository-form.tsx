"use client";

import { useId, useState } from "react";
import { ArrowIcon, CheckIcon, RepositoryIcon } from "@/components/ui/icons";
import { parseRepositoryAddress } from "@/lib/repository-address";

const FACTS = ["Any public repository", "TypeScript and JavaScript", "Sign in, then run it"];

// An ordinary form that goes to /start, so the repository travels in the URL
// through sign-in. A mistake is caught here, before anyone is asked to sign in.
// It's on the page twice, so its ids are its own.
export function RepositoryForm({ centred = false }: { centred?: boolean }) {
  const id = useId();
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
      <label htmlFor={`${id}-address`} className="sr-only">
        Public repository
      </label>
      <div className="relative">
        <RepositoryIcon className="pointer-events-none absolute top-5 left-4.5 size-4 text-ink-muted" />
        {/* 16px on a phone, where iOS zooms the page into anything smaller. */}
        <input
          id={`${id}-address`}
          name="repository"
          placeholder="github.com/owner/name"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          required
          aria-invalid={error !== null}
          aria-describedby={`${id}-note`}
          className="block h-14 w-full rounded-[14px] border border-line bg-panel pr-4 pl-11 font-mono text-base shadow-window aria-invalid:border-fail sm:pr-36 sm:text-sm"
        />
        <button
          type="submit"
          className="mt-2 flex h-12 w-full items-center justify-center gap-2 rounded-[14px] bg-accent font-medium text-on-accent hover:bg-accent/90 max-sm:text-base sm:absolute sm:top-1.5 sm:right-1.5 sm:mt-0 sm:h-11 sm:w-auto sm:rounded-lg sm:px-5"
        >
          Analyse
          <ArrowIcon />
        </button>
      </div>
      {/* One place that changes, so a mistake doesn't move the page. */}
      <div id={`${id}-note`} aria-live="polite" className="min-h-6 pt-4 text-sm leading-6">
        {error === null ? (
          <ul className={`flex flex-wrap gap-x-5 gap-y-1 text-ink-muted ${centred ? "justify-center" : ""}`}>
            {FACTS.map((fact) => (
              <li key={fact} className="flex items-center gap-1.5">
                <CheckIcon />
                {fact}
              </li>
            ))}
          </ul>
        ) : (
          <p className={`font-medium wrap-anywhere text-fail ${centred ? "text-center" : ""}`}>{error}</p>
        )}
      </div>
    </form>
  );
}
