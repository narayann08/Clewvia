"use client";

import { useState } from "react";
import { explainPullRequestOnMap, showPullRequest } from "@/app/(app)/actions";
import { FILLED, OUTLINED } from "@/components/button";
import type { Places } from "@/lib/explain/format";
import type { PullRequest } from "@/lib/pull-request/github";
import type { ExplainedPullRequest } from "@/lib/pull-requests";
import { Body, type MapLinks } from "./explanation";

// A pull request on the map: the field that asks for one, and its
// explanation. Where it sits on the map is the explorer's; what's listed
// about it is the pane's.

/** In the app's bar: a pull request's number or address, or the one shown and a way out of it. */
export function PullRequestField({
  analysisId,
  commit,
  shown,
  onShow,
  onLeave,
}: {
  analysisId: string;
  commit: string;
  /** The number of the one on the map. */
  shown: number | null;
  onShow(pullRequest: PullRequest): void;
  onLeave(): void;
}) {
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (input.trim() === "" || pending) return;
    setPending(true);
    setError(null);
    try {
      const result = await showPullRequest(analysisId, commit, input);
      if ("error" in result) setError(result.error);
      else {
        setInput("");
        onShow(result.pullRequest);
      }
    } catch {
      setError("Couldn't reach the server. Try again.");
    } finally {
      setPending(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="flex min-w-0 items-center gap-2"
    >
      <input
        aria-label="Pull request"
        value={input}
        onChange={(e) => {
          setInput(e.target.value);
          setError(null);
        }}
        placeholder={shown === null ? "Pull request # or link" : "Another pull request"}
        className="h-8 w-44 min-w-0 rounded-lg border border-line bg-panel px-2 font-mono text-[12px] placeholder:font-sans placeholder:text-ink-muted"
      />
      <button type="submit" disabled={pending || input.trim() === ""} className={OUTLINED}>
        {pending ? "Reading…" : "Show"}
      </button>
      {shown !== null && (
        <button
          type="button"
          onClick={() => {
            setError(null);
            onLeave();
          }}
          className={OUTLINED}
          title="Put the map back as it was"
        >
          Leave <span className="font-mono">#{shown}</span>
        </button>
      )}
      {error !== null && (
        // Capped, so a long reason never squeezes the repository's name out of the bar. The whole of it is in the title.
        <span role="alert" className="max-w-80 min-w-0 truncate text-[12px] text-fail" title={error}>
          {error}
        </span>
      )}
    </form>
  );
}

interface Held {
  explained: ExplainedPullRequest | null;
  error: string | null;
  pending: boolean;
}

const NOTHING: Held = { explained: null, error: null, pending: false };

/**
 * Every pull request's last explanation since the page was loaded, by number.
 * Kept when the pull request moves on, so the old one can say it's out of date.
 */
export function usePullRequestExplanations(analysisId: string, commit: string) {
  const [all, setAll] = useState<ReadonlyMap<number, Held>>(() => new Map());
  return {
    held: (number: number) => all.get(number) ?? NOTHING,
    async ask(number: number, headSha: string) {
      const update = (change: Partial<Held>) =>
        setAll((current) => new Map(current).set(number, { ...(current.get(number) ?? NOTHING), ...change }));
      update({ pending: true, error: null });
      try {
        const result = await explainPullRequestOnMap(analysisId, commit, number, headSha);
        update("error" in result ? { pending: false, error: result.error } : { pending: false, explained: result.explained });
      } catch {
        update({ pending: false, error: "Couldn't reach the server. Try again." });
      }
    },
  };
}

export function PullRequestExplanation({
  held,
  headSha,
  ask,
  places,
  links,
  tracing,
}: {
  held: Held;
  /** The pull request's latest commit as the page has it. */
  headSha: string;
  ask(): void;
  places: Places;
  links: MapLinks;
  tracing: boolean;
}) {
  const { explained, error, pending } = held;
  const outOfDate = explained !== null && explained.headSha !== headSha;
  return (
    <div className="px-4 py-3 text-[13px]">
      <div className="flex items-center gap-3">
        <button type="button" onClick={ask} disabled={pending} className={FILLED}>
          {pending ? "Explaining…" : "Explain"}
        </button>
        {explained === null && !pending && error === null && (
          <span className="text-[12px] leading-4 text-ink-muted">What it changes, and what imports that.</span>
        )}
      </div>
      {error !== null && <p className="pt-3 break-words text-fail">{error}</p>}
      {explained !== null && (
        <>
          {outOfDate && (
            <p className="mt-3 rounded-lg bg-raised p-3 leading-5">
              Out of date: this was written for <span className="font-mono">{explained.headSha.slice(0, 7)}</span>, and
              the pull request is now at <span className="font-mono">{headSha.slice(0, 7)}</span>. Explain it again
              for the newer commit.
            </p>
          )}
          <Body body={explained.body} places={places} links={links} />
          <p className="pt-3 text-[12px] leading-4 text-ink-muted">
            Written by <span className="font-mono">{explained.model}</span> for{" "}
            <span className="font-mono">{explained.headSha.slice(0, 7)}</span>
            {explained.cached ? ", read from the cache." : "."}
            {explained.notStored !== null && ` Not kept, so the next click asks again: ${explained.notStored}`}
          </p>
        </>
      )}
      <p className="pt-3 text-[12px] leading-4 text-ink-muted">
        {tracing
          ? "Calls are traced in LangSmith."
          : "Calls aren't being traced. Set LANGSMITH_TRACING=true and LANGSMITH_API_KEY in .env.local, then restart."}
      </p>
    </div>
  );
}
