"use client";

import { useMemo, useState } from "react";
import { explainOnMap } from "@/app/(app)/actions";
import { RerunButton } from "@/components/analyses/rerun-button";
import { FILLED } from "@/components/ui/button";
import { formatExplanation, type Inline, type Places } from "@/lib/explain/format";
import type { Freshness } from "@/lib/explain/github";
import type { Explained, Subject } from "@/lib/data/explanations";
import type { Refusal } from "@/lib/refusal";
import { RefusalNote } from "@/components/ui/refusal";

/** What the pane has for one file or folder: its last answer, kept while another is on the way. */
export interface Held {
  explained: Explained | null;
  error: string | null;
  /** Not written: a daily limit, or the demo. */
  refused: Refusal | null;
  pending: boolean;
}

const NOTHING: Held = { explained: null, error: null, refused: null, pending: false };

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
      update({ pending: true, error: null, refused: null });
      try {
        const result = await explainOnMap(analysisId, commit, subject);
        update(
          "error" in result
            ? { pending: false, error: result.error }
            : "refused" in result
              ? { pending: false, refused: result.refused }
              : { pending: false, explained: result.explained },
        );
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
  runId,
  places,
  links,
  tracing,
}: {
  subject: Subject;
  held: Held;
  ask(): void;
  analysisId: string;
  runId: string;
  places: Places;
  links: MapLinks;
  /** Null in the demo. */
  tracing: boolean | null;
}) {
  const { explained, error, refused, pending } = held;
  return (
    <div className="px-4 py-3 text-[13px]">
      <div className="flex items-center gap-3">
        <button type="button" onClick={ask} disabled={pending} className={FILLED}>
          {pending ? "Explaining…" : "Explain"}
        </button>
        {explained === null && !pending && error === null && refused === null && (
          <span className="text-[12px] leading-4 text-ink-muted">
            {subject.kind === "file" ? "What this file does among its neighbours." : "What's in here, and what uses it."}
          </span>
        )}
      </div>
      {error !== null && <p className="pt-3 break-words text-fail">{error}</p>}
      {refused !== null && <RefusalNote refusal={refused} doing="Explaining something new" className="pt-3 leading-5" />}
      {explained !== null && (
        <>
          <Staleness freshness={explained.freshness} analysisId={analysisId} runId={runId} />
          <Body body={explained.body} places={places} links={links} />
          <p className="pt-3 text-[12px] leading-4 text-ink-muted">
            Written by <span className="font-mono">{explained.model}</span>
            {explained.cached ? ", read from the cache." : "."}
            {!explained.stored && " It couldn't be kept, so the next click asks again."}
          </p>
        </>
      )}
      {/* Said either way: a missing key otherwise looks like a working setup with no traffic. */}
      {tracing !== null && <TracingNote tracing={tracing} />}
    </div>
  );
}

/** Whether model calls are traced. Null in the demo, where no call is made and it isn't the visitor's to set up. */
export function TracingNote({ tracing }: { tracing: boolean }) {
  return (
    <p className="pt-3 text-[12px] leading-4 text-ink-muted">
      {tracing
        ? "Requests to the AI are recorded in LangSmith."
        : "Requests to the AI aren't being recorded: LangSmith is off, or its key isn't set."}
    </p>
  );
}

/**
 * Says when the repository has moved on from what was explained. Says nothing
 * when it hasn't, or when it wasn't checked, as in the demo.
 */
function Staleness({ freshness, analysisId, runId }: { freshness: Freshness | null; analysisId: string; runId: string }) {
  if (freshness === null || freshness.state === "current") return null;
  if (freshness.state === "unknown") {
    return (
      <p className="pt-3 text-[12px] leading-4 text-ink-muted">
        Couldn&apos;t check whether the repository has changed since it was analysed: {freshness.reason}
      </p>
    );
  }
  const commit = <span className="font-mono">{freshness.head.slice(0, 7)}</span>;
  return (
    <div className="mt-3 rounded-lg bg-raised p-3 leading-5">
      <p className="pb-3">
        {freshness.file === "changed" && <>This explanation is out of date: the file has changed since, as of {commit}.</>}
        {freshness.file === "gone" && <>This explanation is out of date: the file is no longer there, as of {commit}.</>}
        {freshness.file === "same" && (
          <>The repository has moved on to {commit}. This file is the same, but its neighbours may not be.</>
        )}
        {freshness.file === null && (
          <>This explanation may be out of date: the repository has moved on to {commit} since it was analysed.</>
        )}
      </p>
      <RerunButton analysisId={analysisId} runId={runId} label="Re-analyse" />
    </div>
  );
}

/** The model's words, with every path that's on the map made into a link to it. */
export function Body({ body, places, links }: { body: string; places: Places; links: MapLinks }) {
  const { files, folders } = places;
  const blocks = useMemo(() => formatExplanation(body, { files, folders }), [body, files, folders]);
  return (
    <div className="space-y-3 pt-3 leading-5 break-words">
      {blocks.map((block, i) =>
        block.kind === "paragraph" ? (
          <p key={i}>
            <Line content={block.content} links={links} />
          </p>
        ) : (
          // A path is a button, which would sit its last line beside the bullet when it wraps.
          <ul key={i} className="list-disc space-y-1 pl-4 marker:text-ink-muted [&_button]:align-top">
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
        <code key={i} className={`rounded-sm bg-raised px-1 font-mono text-[12px] ${weight}`}>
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
        className={`inline rounded-sm text-left font-mono text-[12px] break-all text-accent underline decoration-line underline-offset-2 hover:bg-raised ${weight} ${
          file && links.hovered(part.path) ? "bg-raised" : ""
        }`}
      >
        {part.text}
      </button>
    );
  });
}
