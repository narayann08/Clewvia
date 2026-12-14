"use client";

import { useMemo, useState } from "react";
import { explainOnMap } from "@/app/(app)/actions";
import { RerunButton } from "@/components/analyses/rerun-button";
import { formatExplanation, type Inline, type Places } from "@/lib/explain/format";
import type { Freshness } from "@/lib/explain/github";
import type { Explained, Subject } from "@/lib/explanations";

/** What the pane has for one file or folder: its last answer, kept while another is on the way. */
export interface Held {
  explained: Explained | null;
  error: string | null;
  pending: boolean;
}

const NOTHING: Held = { explained: null, error: null, pending: false };

/**
 * Every answer fetched since the page was loaded. Held by the pane, above
 * whatever is selected, so moving away and back finds it still there, and one
 * still on its way lands wherever the selection has gone.
 */
export function useExplanations(analysisId: string, commit: string) {
  const [all, setAll] = useState<ReadonlyMap<string, Held>>(() => new Map());
  const keyOf = (subject: Subject) => `${subject.kind}:${subject.path}`;
  return {
    held: (subject: Subject) => all.get(keyOf(subject)) ?? NOTHING,
    async ask(subject: Subject) {
      const key = keyOf(subject);
      const update = (change: Partial<Held>) =>
        setAll((current) => new Map(current).set(key, { ...(current.get(key) ?? NOTHING), ...change }));
      update({ pending: true, error: null });
      try {
        const result = await explainOnMap(analysisId, commit, subject);
        update("error" in result ? { pending: false, error: result.error } : { pending: false, explained: result.explained });
      } catch {
        // The call itself didn't get through; the action returns its own failures.
        update({ pending: false, error: "Couldn't reach the server. Try again." });
      }
    },
  };
}

/** What a path in the model's words does: select it on the map, or light it there under the pointer. */
export interface MapLinks {
  hovered(path: string): boolean;
  select(path: string): void;
  hover(path: string | null): void;
  openFolder(folder: string): void;
}

export function Explanation({
  subject,
  held,
  ask,
  analysisId,
  places,
  links,
  tracing,
}: {
  subject: Subject;
  held: Held;
  ask(): void;
  analysisId: string;
  places: Places;
  links: MapLinks;
  tracing: boolean;
}) {
  const { explained, error, pending } = held;
  return (
    <div className="px-3 py-2 text-xs">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={ask}
          disabled={pending}
          className="h-6 shrink-0 rounded-sm border border-line bg-raised px-2 disabled:text-ink-muted"
        >
          {pending ? "Explaining…" : "Explain"}
        </button>
        {explained === null && !pending && error === null && (
          <span className="text-ink-muted">
            {subject.kind === "file" ? "What this file does among its neighbours." : "What's in here, and what uses it."}
          </span>
        )}
      </div>
      {error !== null && <p className="pt-2 break-words text-fail">{error}</p>}
      {explained !== null && (
        <>
          <Staleness freshness={explained.freshness} analysisId={analysisId} />
          <Body body={explained.body} places={places} links={links} />
          <p className="pt-2 text-[11px] leading-4 text-ink-muted">
            Written by <span className="font-mono">{explained.model}</span>
            {explained.cached ? ", read from the cache." : "."}
            {explained.notStored !== null && ` Not kept, so the next click asks again: ${explained.notStored}`}
          </p>
        </>
      )}
      {/* Said either way: a missing key otherwise looks like a working setup with no traffic. */}
      <p className="pt-2 text-[11px] leading-4 text-ink-muted">
        {tracing
          ? "Calls are traced in LangSmith."
          : "Calls aren't being traced. Set LANGSMITH_TRACING=true and LANGSMITH_API_KEY in .env.local, then restart."}
      </p>
    </div>
  );
}

/** Says when the repository has moved on from what was explained. Says nothing when it hasn't. */
function Staleness({ freshness, analysisId }: { freshness: Freshness; analysisId: string }) {
  if (freshness.state === "current") return null;
  if (freshness.state === "unknown") {
    return (
      <p className="pt-2 text-[11px] leading-4 text-ink-muted">
        Couldn&apos;t check whether the repository has changed since it was analysed: {freshness.reason}
      </p>
    );
  }
  const commit = <span className="font-mono">{freshness.head.slice(0, 7)}</span>;
  return (
    <div className="mt-2 border-l-2 border-ink-muted bg-raised px-2 py-1.5">
      <p className="pb-1.5">
        {freshness.file === "changed" && <>This explanation is stale: the file has changed since, as of {commit}.</>}
        {freshness.file === "gone" && <>This explanation is stale: the file is no longer there, as of {commit}.</>}
        {freshness.file === "same" && (
          <>The repository has moved on to {commit}. This file is the same, but its neighbours may not be.</>
        )}
        {freshness.file === null && (
          <>This explanation may be stale: the repository has moved on to {commit} since it was analysed.</>
        )}
      </p>
      <RerunButton analysisId={analysisId} label="Re-analyse" />
    </div>
  );
}

/** The model's words, with every path that's on the map made into a link to it. */
export function Body({ body, places, links }: { body: string; places: Places; links: MapLinks }) {
  const { files, folders } = places;
  const blocks = useMemo(() => formatExplanation(body, { files, folders }), [body, files, folders]);
  return (
    <div className="space-y-2 pt-2 leading-[18px] break-words">
      {blocks.map((block, i) =>
        block.kind === "paragraph" ? (
          <p key={i}>
            <Line content={block.content} links={links} />
          </p>
        ) : (
          <ul key={i} className="list-disc space-y-1 pl-4 marker:text-ink-muted">
            {block.items.map((item, j) => (
              <li key={j}>
                <Line content={item} links={links} />
              </li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}

function Line({ content, links }: { content: readonly Inline[]; links: MapLinks }) {
  return content.map((part, i) => {
    const weight = part.bold ? "font-semibold" : "";
    if (part.kind === "text") return part.bold ? <strong key={i} className={weight}>{part.text}</strong> : part.text;
    if (part.kind === "code") {
      return (
        <code key={i} className={`rounded-[2px] bg-raised px-0.5 font-mono text-[11px] ${weight}`}>
          {part.text}
        </code>
      );
    }
    const file = part.kind === "file";
    return (
      <button
        key={i}
        type="button"
        onClick={() => (file ? links.select(part.path) : links.openFolder(part.path))}
        onPointerEnter={file ? () => links.hover(part.path) : undefined}
        onPointerLeave={file ? () => links.hover(null) : undefined}
        className={`inline rounded-[2px] text-left font-mono text-[11px] break-all text-accent underline decoration-line underline-offset-2 hover:bg-raised ${weight} ${
          file && links.hovered(part.path) ? "bg-raised" : ""
        }`}
      >
        {part.text}
      </button>
    );
  });
}
