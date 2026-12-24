"use client";

import { useEffect, useRef, useState } from "react";
import {
  MOST_QUESTION_CHARS,
  NDJSON,
  type AskBody,
  type AskEvent,
  type LookupStep,
} from "@/lib/agent/events";
import { startConversationAgain } from "@/app/(app)/actions";
import type { ShownTurn } from "@/lib/agent/conversation";
import type { Places } from "@/lib/explain/format";
import { FILLED, OUTLINED } from "@/components/ui/button";
import type { Refusal } from "@/lib/refusal";
import { RefusalNote } from "@/components/ui/refusal";
import { Body, type MapLinks } from "./explanation";

// Asking the agent about this map. Every lookup it makes is listed as it
// happens, above the answer it led to, so an answer can always be checked
// against what was looked up for it.

interface Step extends LookupStep {
  /** Null until it comes back. */
  result: { ok: boolean; note: string } | null;
}

interface Turn {
  id: number;
  question: string;
  selected: AskBody["selected"];
  steps: Step[];
  /** The answer as far as it's written, and which of the agent's messages that is. */
  draft: { message: string; text: string } | null;
  answer: string | null;
  /** Why there's no answer. */
  ended: { text: string; failed: boolean } | null;
  /** It wasn't asked at all. */
  refused: Refusal | null;
}

const isRunning = (turn: Turn) => turn.answer === null && turn.ended === null && turn.refused === null;

/**
 * The conversation about this map. Held by the pane, above which side of it is
 * showing, so leaving and coming back finds it there and a question still
 * being answered carries on. It starts as the server kept it, and the server
 * keeps each answered question, so a reload finds it as it was.
 */
export function useConversation(analysisId: string, commit: string, askedBefore: ShownTurn[]) {
  const [turns, setTurns] = useState<Turn[]>(() =>
    askedBefore.map((turn, i) => ({ ...turn, id: i - askedBefore.length, draft: null, ended: null, refused: null })),
  );
  /** Why "New conversation" didn't clear what the server kept. */
  const [notCleared, setNotCleared] = useState<string | null>(null);
  const [writing, setWriting] = useState("");
  // The request, not the answer: the answer arrives a moment before the request closes.
  const [asking, setAsking] = useState(false);
  // Not drawn: how to stop the question in hand.
  const running = useRef<AbortController | null>(null);

  useEffect(() => () => running.current?.abort(), []);

  return {
    turns,
    notCleared,
    writing,
    setWriting,
    running: asking,
    async ask(question: string, selected: AskBody["selected"], pullRequest: number | null) {
      if (running.current !== null) return;
      const stop = new AbortController();
      running.current = stop;
      setAsking(true);
      const id = Date.now();
      const update = (change: (turn: Turn) => Turn) =>
        setTurns((all) => all.map((turn) => (turn.id === id ? change(turn) : turn)));
      const end = (text: string, failed = true) =>
        update((turn) => (isRunning(turn) ? { ...turn, draft: null, ended: { text, failed } } : turn));
      setTurns((all) => [...all, { id, question, selected, steps: [], draft: null, answer: null, ended: null, refused: null }]);
      setWriting("");

      try {
        const body: AskBody = { analysisId, commit, question, selected, pullRequest };
        const response = await fetch("/api/ask", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
          signal: stop.signal,
        });
        // Signed out, the answer is the sign-in page.
        if (!response.ok || response.body === null || response.headers.get("content-type") !== NDJSON) {
          end("The question wasn't accepted. Reload the page and ask again.");
          return;
        }
        for await (const event of lines(response.body)) {
          if (stop.signal.aborted) return;
          update((turn) => heard(turn, event));
        }
        end("The connection closed before there was an answer. Ask again.");
      } catch {
        if (!stop.signal.aborted) end("Lost the connection to the server. Ask again.");
      } finally {
        if (running.current === stop) {
          running.current = null;
          setAsking(false);
        }
      }
    },
    stop() {
      running.current?.abort();
      running.current = null;
      setAsking(false);
      setTurns((all) =>
        all.map((turn) => (isRunning(turn) ? { ...turn, draft: null, ended: { text: "Stopped.", failed: false } } : turn)),
      );
    },
    async startAgain() {
      running.current?.abort();
      running.current = null;
      setAsking(false);
      setTurns([]);
      setNotCleared(null);
      const failed = await startConversationAgain(analysisId);
      setNotCleared(failed?.error ?? null);
    },
  };
}

export type Conversation = ReturnType<typeof useConversation>;

function heard(turn: Turn, event: AskEvent): Turn {
  switch (event.type) {
    case "lookup":
      // Anything written before another lookup was on the way to it, not the answer.
      return { ...turn, draft: null, steps: [...turn.steps, { ...event, result: null }] };
    case "result":
      return {
        ...turn,
        steps: turn.steps.map((s) => (s.id === event.id ? { ...s, result: { ok: event.ok, note: event.note } } : s)),
      };
    case "text": {
      const before = turn.draft?.message === event.message ? turn.draft.text : "";
      return { ...turn, draft: { message: event.message, text: before + event.text } };
    }
    case "answer":
      return { ...turn, draft: null, answer: event.text };
    case "error":
      return { ...turn, draft: null, ended: { text: event.error, failed: true } };
    case "refused":
      return { ...turn, draft: null, refused: event.refusal };
  }
}

/** The server's events, one a line. */
async function* lines(body: ReadableStream<Uint8Array>): AsyncGenerator<AskEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    text += decoder.decode(value, { stream: true });
    const whole = text.split("\n");
    text = whole.pop() ?? "";
    for (const line of whole) if (line !== "") yield JSON.parse(line);
  }
}

export function AskPanel({
  conversation,
  selected,
  pullRequest,
  places,
  links,
  demo,
}: {
  conversation: Conversation;
  /** In the demo nothing is asked: the panel says so in place of the question box. */
  demo: { signedIn: boolean } | null;
  selected: AskBody["selected"];
  /** The pull request shown on the map, which "this pull request" means. */
  pullRequest: number | null;
  places: Places;
  links: MapLinks;
}) {
  const { turns, notCleared, writing, setWriting, running } = conversation;
  const log = useRef<HTMLDivElement>(null);
  // Follows the answer down only for somebody already at the bottom.
  const atBottom = useRef(true);
  const counted = useRef(turns.length);
  useEffect(() => {
    const added = turns.length > counted.current;
    counted.current = turns.length;
    if (!atBottom.current || log.current === null) return;
    log.current.scrollTop = log.current.scrollHeight;
    // On a phone it's the page that scrolls. A new question is brought up, and
    // followed until its answer fills the screen or it's scrolled away from.
    const last = log.current.lastElementChild;
    if (last !== null && (added || last.getBoundingClientRect().top < window.innerHeight)) {
      last.scrollIntoView({ block: "nearest" });
    }
  }, [turns]);

  const question = writing.trim();
  const send = () => {
    if (question === "" || running) return;
    atBottom.current = true;
    void conversation.ask(question, selected, pullRequest);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={log}
        role="log"
        aria-label="Conversation"
        onScroll={(e) => {
          const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
          atBottom.current = scrollHeight - scrollTop - clientHeight < 24;
        }}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {notCleared !== null && <p className="px-4 pt-3 text-[13px] leading-5 text-fail">{notCleared}</p>}
        {turns.length === 0 && (
          <p className="px-4 py-3 text-[13px] leading-5 text-ink-muted">
            Ask where something is, what a file depends on, or what a change could reach. Answers come from this map:
            paths, roles, imports and routes. It doesn&apos;t know what the code inside a file does.
          </p>
        )}
        {turns.map((turn) => (
          <TurnView key={turn.id} turn={turn} places={places} links={links} />
        ))}
      </div>

      {demo !== null ? (
        <RefusalNote
          refusal={{ reason: "demo", signedIn: demo.signedIn }}
          doing="Asking about a map"
          className="shrink-0 border-t border-line px-4 py-3 text-[13px] leading-5"
        />
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
          // One line and its button beside it on a phone, always in reach.
          className="shrink-0 border-t border-line px-4 py-3 max-md:sticky max-md:bottom-0 max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-x-2 max-md:bg-panel"
        >
          <p className="truncate pb-2 max-md:col-span-2 text-[12px] leading-4 text-ink-muted" title={selected?.path}>
            {selected === null ? (
              "Nothing selected on the map."
            ) : (
              <>
                Selected: <span className="font-mono text-ink">{nameOf(selected)}</span>
              </>
            )}
            {pullRequest !== null && (
              <>
                {" "}
                Pull request <span className="font-mono text-ink">#{pullRequest}</span> shown.
              </>
            )}
          </p>
          <textarea
            aria-label="Question"
            value={writing}
            rows={3}
            maxLength={MOST_QUESTION_CHARS}
            placeholder="Where is authentication handled?"
            onChange={(e) => setWriting(e.target.value)}
            onKeyDown={(e) => {
              // Enter also picks a word in an input method; that isn't sending.
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              send();
            }}
            className="block w-full resize-none rounded-lg border border-line bg-canvas px-3 py-2 text-[13px] leading-5 max-md:field-sizing-content max-md:max-h-28 max-md:py-[5px] max-md:text-base"
          />
          <div className="flex items-center gap-2 pt-2 text-[13px] max-md:contents">
            {running ? (
              <button type="button" onClick={conversation.stop} className={OUTLINED}>
                Stop
              </button>
            ) : (
              <button type="submit" disabled={question === ""} className={FILLED}>
                Ask
              </button>
            )}
            {turns.length > 0 && (
              <button type="button" onClick={() => void conversation.startAgain()} className="ml-auto rounded-sm text-ink-muted hover:text-ink max-md:col-span-2 max-md:pt-2">
                New conversation
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}

function TurnView({ turn, places, links }: { turn: Turn; places: Places; links: MapLinks }) {
  const { steps, draft, answer, ended, refused } = turn;
  const said = answer ?? draft?.text ?? null;
  // Between one lookup coming back and the next thing the model says.
  const thinking = isRunning(turn) && said === null && steps.every((s) => s.result !== null);
  return (
    <section className="border-b border-line px-4 py-3 text-[13px] max-md:scroll-mt-12 max-md:scroll-mb-28">
      <p className="leading-5 font-medium break-words whitespace-pre-wrap">{turn.question}</p>
      {turn.selected !== null && (
        <p className="pt-1 text-[12px] leading-4 break-all text-ink-muted">
          with <span className="font-mono">{nameOf(turn.selected)}</span> selected
        </p>
      )}
      {(steps.length > 0 || thinking) && (
        <ol className="mt-2 space-y-1 border-l border-line pl-3 text-[12px] leading-4 text-ink-muted">
          {steps.map((step) => (
            <li key={step.id} className="break-words">
              <StepLabel step={step} places={places} links={links} />
              {step.result === null ? (
                <span>: looking…</span>
              ) : (
                step.result.note !== "" && (
                  <span className={step.result.ok ? "text-ink" : "text-fail"}>: {step.result.note}</span>
                )
              )}
            </li>
          ))}
          {thinking && <li>Working out what to look up…</li>}
        </ol>
      )}
      {said !== null && <Body body={said} places={places} links={links} />}
      {ended !== null && (
        <p className={`pt-3 break-words ${ended.failed ? "text-fail" : "text-ink-muted"}`}>{ended.text}</p>
      )}
      {refused !== null && <RefusalNote refusal={refused} doing="Asking" className="pt-3 leading-5" />}
    </section>
  );
}

/** What a lookup was, in words. A path it was about can be clicked like any other. */
function StepLabel({ step, places, links }: { step: Step; places: Places; links: MapLinks }) {
  const { lookup, about } = step;
  const path = places.files.has(about) ? (
    <button
      type="button"
      onClick={() => links.select(about)}
      onPointerEnter={() => links.hover(about)}
      onPointerLeave={() => links.hover(null)}
      className={`inline rounded-sm text-left font-mono break-all text-accent underline decoration-line underline-offset-2 hover:bg-raised ${
        links.hovered(about) ? "bg-raised" : ""
      }`}
    >
      {about}
    </button>
  ) : (
    <span className="font-mono break-all">{about}</span>
  );
  switch (lookup) {
    case "summarise_repository":
      return "Read the repository summary";
    case "find_files":
      return <>Searched paths for {path}</>;
    case "list_files_by_role":
      return <>Listed files with the role {path}</>;
    case "get_neighbours":
      return <>Read the direct imports of {path}</>;
    case "walk_imports":
      return step.direction === "dependencies" ? (
        <>Followed what {path} imports</>
      ) : (
        <>Followed what imports {path}</>
      );
    case "list_routes":
      return "Read the route table";
    case "pull_request_reach":
      return <>Placed pull request {path} on the map, and followed what imports its files</>;
  }
}

/** As the map writes it: a folder ends in a slash. */
function nameOf({ kind, path }: { kind: "file" | "folder"; path: string }): string {
  if (kind === "file") return path;
  return path === "." ? "./" : `${path}/`;
}
