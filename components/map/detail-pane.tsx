"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { EXTRACTS_ROUTES, FRAMEWORK_NAME, type Framework } from "@/parser/adapters/taxonomy";
import type { Edge, ParsedFile, Route, RouteGap } from "@/parser/contract";
import { categoryName, categoryOf, countCategories, swatchClass } from "@/lib/map/categories";
import { neighbourIndex, summarise, type Neighbours } from "@/lib/map/details";
import type { Subject } from "@/lib/data/explanations";
import type { Folding } from "@/lib/map/fold";
import { findInsights, INSIGHT_SENTENCE, OVERSIZED_LINES, type ImportCycle, type Insights } from "@/lib/map/insights";
import type { Placed, Reached } from "@/lib/map/pull-request";
import { reach, REACH_DEPTH, type Direction } from "@/lib/map/reach";
import type { PullRequest } from "@/lib/pull-request/github";
import { describeNotDrawn, describeStatus } from "@/lib/pull-request/words";
import type { Selection } from "@/lib/map/view";
import type { Labelling } from "@/lib/data/labels";
import { CHOICE, CHOICE_OFF, CHOICE_ON, TRAY } from "@/components/ui/button";
import { ChevronIcon } from "@/components/ui/icons";
import { RefusalNote } from "@/components/ui/refusal";
import type { ShownTurn } from "@/lib/agent/conversation";
import { AskPanel, useConversation } from "./ask";
import { Explanation, useExplanations } from "./explanation";
import { FanCount } from "./fan-count";
import { PullRequestExplanation, usePullRequestExplanations } from "./pull-request";

// The right-hand column. With nothing selected it summarises the repository,
// which is the pane's resting state; with something selected it describes
// that. Everything under Structure is already in the browser; an explanation
// is fetched when it's asked for.

const TABS = [
  { id: "structure", name: "Structure" },
  { id: "explanation", name: "Explanation" },
] as const;
type Tab = (typeof TABS)[number]["id"];

// The two walks from a file. Each is a button; what it returns is a list.
const WALKS = [
  {
    id: "dependents",
    name: "Blast radius",
    note: `Files that import this one, up to ${REACH_DEPTH} imports away.`,
    empty: "No file in this repository imports this one.",
  },
  {
    id: "dependencies",
    name: "Dependency chain",
    note: `Files this one imports, up to ${REACH_DEPTH} imports away.`,
    empty: "This file imports no file in this repository.",
  },
] as const satisfies readonly { id: Direction; name: string; note: string; empty: string }[];

/** How many of a ranked list show before the rest are asked for. */
const FIRST_LISTED = 10;

// Fixed, so the server's render and the browser's agree whatever the locale.
const count = new Intl.NumberFormat("en-US");

/** What every file path in the pane does: select it on the map, and light it there under the pointer. */
interface PathLinks {
  /** The pointer is on this file, here or on the map. */
  hovered(path: string): boolean;
  select(path: string): void;
  hover(path: string | null): void;
}

interface PaneLinks extends PathLinks {
  /** The swatch class for a file's category. */
  swatch(path: string): string;
}

const PathLinksContext = createContext<PaneLinks | null>(null);

function usePathLinks(): PaneLinks {
  const links = useContext(PathLinksContext);
  if (links === null) throw new Error("Paths render inside the detail pane");
  return links;
}

/** The demo, seen by someone who can't change it. */
export interface Demo {
  signedIn: boolean;
  /** What already has an explanation, which is all of them a visitor can read. */
  explained: Subject[];
}

export interface DetailPaneProps extends PathLinks {
  analysisId: string;
  /** The run that drew the map. */
  runId: string;
  commit: string;
  labelled: string[];
  labelling: Labelling | null;
  /** Null in the demo. */
  tracing: boolean | null;
  /** Set when this is the demo: read only. */
  demo: Demo | null;
  /** This person's conversation about this map so far. */
  askedBefore: ShownTurn[];
  /** Opens a folder on the map and selects it. */
  openFolder(folder: string): void;
  /** owner/name. */
  repository: string;
  adapter: Framework;
  files: ParsedFile[];
  edges: Edge[];
  /** In the parser's order: by pattern, then method. */
  routes: Route[];
  routesNotExtracted: RouteGap[];
  folding: Folding;
  selection: Selection;
  /** What the address named, when it isn't on this map. */
  missing: string | null;
  /** The pull request on the map, placed, and its reach. */
  pullRequest: ShownPullRequest | null;
}

export interface ShownPullRequest {
  pullRequest: PullRequest;
  placed: Placed;
  reached: Reached[];
}

export function DetailPane({
  analysisId,
  runId,
  commit,
  labelled,
  labelling,
  tracing,
  demo,
  askedBefore,
  openFolder,
  repository,
  adapter,
  files,
  edges,
  routes,
  routesNotExtracted,
  folding,
  selection,
  missing,
  hovered,
  select,
  hover,
  pullRequest,
}: DetailPaneProps) {
  // Both held here rather than in what they show, so they outlast the
  // selection: someone comparing explanations across files keeps the tab.
  const [tab, setTab] = useState<Tab>("structure");
  const [allImported, setAllImported] = useState(false);
  const [allUnimported, setAllUnimported] = useState(false);
  // Likewise the walk on show, so stepping through files keeps showing it,
  // and whether the insights are open.
  const [walk, setWalk] = useState<Direction | null>(null);
  const [insightsOpen, setInsightsOpen] = useState(false);

  const explanations = useExplanations(analysisId, commit);
  const pullRequestExplanations = usePullRequestExplanations(analysisId, commit);
  const [allReached, setAllReached] = useState(false);

  // Asking is a mode of the whole pane rather than a tab: a question is about
  // the map, not about whatever happens to be selected.
  const [asking, setAsking] = useState(false);
  const conversation = useConversation(analysisId, commit, askedBefore);

  // On a phone the pane scrolls with the page, so a file picked from far down
  // it would leave its own heading out of sight above. Beside the map, never.
  const pane = useRef<HTMLElement>(null);
  useEffect(() => {
    const page = pane.current?.parentElement;
    if (asking || pane.current === null || page == null) return;
    if (pane.current.getBoundingClientRect().top < page.getBoundingClientRect().top) pane.current.scrollIntoView();
  }, [selection, asking]);

  const summary = useMemo(() => summarise(files), [files]);
  const byModel = useMemo(() => new Set(labelled), [labelled]);
  const folders = useMemo(() => new Set(folding.groups.map((g) => g.folder)), [folding]);
  const insights = useMemo(() => findInsights(files, edges), [files, edges]);
  const neighbours = useMemo(() => neighbourIndex(files, edges), [files, edges]);
  const fileAt = useMemo(() => new Map(files.map((f) => [f.path, f])), [files]);
  const routesOf = useMemo(() => byFile(routes), [routes]);
  const gapsOf = useMemo(() => byFile(routesNotExtracted), [routesNotExtracted]);
  const roleOf = (path: string) => {
    const file = fileAt.get(path);
    if (file === undefined) throw new Error(`${path} isn't in the file list`);
    return file.role;
  };
  const extractsRoutes = EXTRACTS_ROUTES[adapter];
  const places = { files: fileAt, folders };
  const mapLinks = { hovered, select, hover, openFolder };
  // One press from the list to the words: there's nothing to ask for, since
  // it's already written.
  const readExplained = (subject: Subject) => {
    setTab("explanation");
    if (subject.kind === "file") select(subject.path);
    else openFolder(subject.path);
    const { explained, pending } = explanations.held(subject);
    if (explained === null && !pending) void explanations.ask(subject);
  };
  const explained = demo !== null && demo.explained.length > 0 && (
    <Section title="Explained by AI" total={demo.explained.length}>
      <Note>Already written, so they open without an account.</Note>
      <ExplainedList subjects={demo.explained} read={readExplained} />
    </Section>
  );
  const explanation = (subject: Subject) =>
    // The server refuses it too. Said here so that nobody presses a button to find out.
    demo !== null && !demo.explained.some((e) => e.kind === subject.kind && e.path === subject.path) ? (
      <>
        <RefusalNote
          refusal={{ reason: "demo", signedIn: demo.signedIn }}
          doing={`This ${subject.kind} has no explanation in the demo. Writing a new one`}
          className="px-4 py-3 text-[13px] leading-5"
        />
        {explained}
      </>
    ) : (
      <Explanation
        subject={subject}
        held={explanations.held(subject)}
        ask={() => explanations.ask(subject)}
        analysisId={analysisId}
        runId={runId}
        places={places}
        links={mapLinks}
        tracing={tracing}
      />
    );

  let body: ReactNode;
  if (selection === null && pullRequest !== null) {
    const { number, headSha } = pullRequest.pullRequest;
    body = (
      <PullRequestBody
        shown={pullRequest}
        mapCommit={commit}
        tab={tab}
        onTab={setTab}
        allReached={allReached}
        onAllReached={() => setAllReached(true)}
        explanation={
          <PullRequestExplanation
            held={pullRequestExplanations.held(number)}
            headSha={headSha}
            ask={() => pullRequestExplanations.ask(number, headSha)}
            places={places}
            links={mapLinks}
            tracing={tracing}
          />
        }
      />
    );
  } else if (selection === null) {
    const imported = allImported ? summary.imported : summary.imported.slice(0, FIRST_LISTED);
    const unimported = allUnimported ? summary.unimported : summary.unimported.slice(0, FIRST_LISTED);
    body = (
      <>
        <header className="shrink-0 px-4 py-3">
          <h2 className="truncate font-mono text-sm leading-6 font-medium" title={repository}>
            {repository.slice(repository.indexOf("/") + 1)}
          </h2>
          <p className="text-[13px] leading-5 text-ink-muted">
            Framework <span className="text-ink">{FRAMEWORK_NAME[adapter]}</span>
          </p>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto pb-2">
          {missing !== null && (
            <p role="status" className="border-t border-line bg-raised px-4 py-3 text-[13px] leading-5">
              The link names <span className="font-mono text-[12px] break-all">{missing}</span>, which isn&apos;t on this
              map. It may have been moved or removed since.
            </p>
          )}
          <div className="grid grid-cols-3 border-y border-line">
            <Tile label="Files" value={count.format(summary.files)} />
            {/* Links between files, so no "not followed" here: what wasn't
                followed is counted in import statements, which the coverage
                banner gives, and the two side by side read as a contradiction. */}
            <Tile label="Imports" value={count.format(summary.imports)} />
            {/* A dash where routes weren't looked for: no route known isn't
                the same as there being none. */}
            {extractsRoutes ? (
              <Tile
                label="Routes"
                value={count.format(routes.length)}
                note={routesNotExtracted.length > 0 ? `${count.format(routesNotExtracted.length)} not extracted` : undefined}
              />
            ) : (
              <Tile label="Routes" value="—" note="not extracted" />
            )}
          </div>
          <Facts rows={[["Unclassified", count.format(summary.unclassified)]]} />
          {adapter === "none" && (
            <p className="px-4 pb-2 text-[12px] leading-4 text-ink-muted">
              No adapter recognised this repository&apos;s framework, so only tool conventions (config, tests, type
              declarations) identified files by name.
            </p>
          )}
          <LabellingNote labelling={labelling} canRun={demo === null} />
          {explained}
          <Section title="Most depended on" total={summary.imported.length} unit="imported by">
            <PathList
              paths={imported.map((f) => [f.path, f.fanIn])}
              way="in"
              empty="Nothing in this repository imports another file in it."
              more={summary.imported.length - imported.length}
              onMore={() => setAllImported(true)}
            />
          </Section>
          <Section title="Imported by nothing" total={summary.unimported.length} unit="imports">
            <Note>Where reading starts. The ones importing most reach furthest.</Note>
            <PathList
              paths={unimported.map((f) => [f.path, f.fanOut])}
              way="out"
              empty="Every file is imported by another."
              more={summary.unimported.length - unimported.length}
              onMore={() => setAllUnimported(true)}
            />
          </Section>
          {/* Last, and closed until asked for: this explains a codebase, it
              doesn't grade one. */}
          <section className="border-t border-line">
            <button
              type="button"
              aria-expanded={insightsOpen}
              onClick={() => setInsightsOpen((o) => !o)}
              className="ring-inside flex h-10 w-full items-center justify-between px-4 text-left text-[13px] hover:bg-raised"
            >
              <span className="font-medium">Insights</span>
              <span className="text-ink-muted">
                <ChevronIcon open={insightsOpen} />
              </span>
            </button>
            {insightsOpen && <InsightList insights={insights} adapter={adapter} />}
          </section>
        </div>
      </>
    );
  } else if (selection.kind === "file") {
    const file = fileAt.get(selection.path);
    const n = neighbours.get(selection.path);
    if (file === undefined || n === undefined) throw new Error(`${selection.path} isn't in the file list`);
    const fileRoutes = routesOf.get(file.path) ?? [];
    const fileGaps = gapsOf.get(file.path) ?? [];
    body = (
      <Selected
        heading={<FileHeading path={file.path} />}
        tab={tab}
        onTab={setTab}
        explanation={explanation({ kind: "file", path: file.path })}
        structure={
          <>
            <Facts
              rows={[
                ["Kind", categoryName(categoryOf(file.role)) + (byModel.has(file.path) ? ", labelled by AI" : "")],
                ["Lines", count.format(file.lines)],
              ]}
            />
            {(fileRoutes.length > 0 || fileGaps.length > 0) && (
              <Section title="Routes" total={fileRoutes.length} unit="line">
                <RouteList routes={fileRoutes} lines empty="None in the route table." />
                {fileGaps.map((g, i) => (
                  <Note key={i}>
                    Not extracted{g.line === null ? "" : `, line ${g.line}`}: {g.detail}
                  </Note>
                ))}
              </Section>
            )}
            <WalkButtons walk={walk} onWalk={setWalk} />
            {walk !== null && <Walk start={file.path} direction={walk} neighbours={neighbours} />}
            <Section title="Imports" total={n.imports.length} way="out">
              <PathList paths={n.imports.map((path) => [path])} empty="No files in this repository." />
            </Section>
            <Section title="Imported by" total={n.importedBy.length} way="in">
              <PathList paths={n.importedBy.map((path) => [path])} empty="No files in this repository." />
            </Section>
          </>
        }
      />
    );
  } else {
    const group = folding.groups.find((g) => g.folder === selection.folder);
    if (group === undefined) throw new Error(`${selection.folder} isn't a folded folder`);
    body = (
      <Selected
        heading={
          <h2 className="font-mono text-[13px] leading-5 font-medium break-all">
            {group.folder === "." ? "./" : `${group.folder}/`}
          </h2>
        }
        tab={tab}
        onTab={setTab}
        explanation={explanation({ kind: "folder", path: group.folder })}
        structure={
          <>
            <Facts rows={[["Files", count.format(group.files.length)]]} />
            <Section title="Kinds of file">
              <ul className="text-[13px]">
                {countCategories(adapter, group.files.map(roleOf)).map((c) => (
                  <li key={c.id} className="flex h-7 items-center gap-2 px-4">
                    <span aria-hidden className={`size-2 shrink-0 rounded-xs ${swatchClass(adapter, c.id)}`} />
                    {c.name}
                    <span className="ml-auto text-ink-muted tabular-nums">{count.format(c.count)}</span>
                  </li>
                ))}
              </ul>
            </Section>
          </>
        }
      />
    );
  }

  return (
    <aside
      ref={pane}
      aria-label="Details"
      className="flex min-h-0 flex-col overflow-hidden border-l border-line bg-panel max-md:min-h-[100cqh] max-md:overflow-visible max-md:border-t max-md:border-l-0"
    >
      <PathLinksContext
        value={{ hovered, select, hover, swatch: (path) => swatchClass(adapter, categoryOf(roleOf(path))) }}
      >
        <div className="flex h-12 shrink-0 items-center border-b border-line px-4 max-md:sticky max-md:top-0 max-md:z-10 max-md:bg-panel">
          <div role="group" aria-label="This pane shows" className={`${TRAY} w-full`}>
            {[
              { name: "Details", on: !asking },
              { name: "Ask", on: asking },
            ].map(({ name, on }) => (
              <button
                key={name}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  setAsking(name === "Ask");
                  // On a phone, a whole screen of it. Beside the map it's all in sight already.
                  pane.current?.scrollIntoView();
                }}
                className={`${CHOICE} flex-1 ${on ? CHOICE_ON : CHOICE_OFF}`}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
        {/* Both stay mounted, so going from one to the other finds each where it was left. */}
        <div className={asking ? "hidden" : "flex min-h-0 flex-1 flex-col"}>{body}</div>
        <div className={asking ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
          <AskPanel
            conversation={conversation}
            selected={
              selection === null
                ? null
                : selection.kind === "file"
                  ? selection
                  : { kind: "folder", path: selection.folder }
            }
            pullRequest={pullRequest?.pullRequest.number ?? null}
            places={places}
            links={mapLinks}
            demo={demo}
          />
        </div>
      </PathLinksContext>
    </aside>
  );
}

/** A selection's heading, then its two tabs. */
function Selected({
  heading,
  tab,
  onTab,
  explanation,
  structure,
}: {
  heading: ReactNode;
  tab: Tab;
  onTab(tab: Tab): void;
  explanation: ReactNode;
  structure: ReactNode;
}) {
  return (
    <>
      <header className="shrink-0 px-4 pt-3 pb-1">{heading}</header>
      <div role="tablist" aria-label="Detail" className="flex h-9 shrink-0 gap-4 border-b border-line px-4">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => onTab(t.id)}
            className={`ring-inside -mb-px border-b-2 pt-0.5 text-[13px] font-medium ${
              tab === t.id ? "border-accent text-ink" : "border-transparent text-ink-muted hover:text-ink"
            }`}
          >
            {t.name}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="min-h-0 flex-1 overflow-y-auto pb-2">
        {tab === "structure" ? structure : explanation}
      </div>
    </>
  );
}

/** Reached files listed before the rest are asked for. */
const FIRST_REACHED = 50;

/** A pull request: which commit, what it changes, what isn't drawn and why, and what imports the changes. */
function PullRequestBody({
  shown: { pullRequest, placed, reached },
  mapCommit,
  tab,
  onTab,
  allReached,
  onAllReached,
  explanation,
}: {
  shown: ShownPullRequest;
  mapCommit: string;
  tab: Tab;
  onTab(tab: Tab): void;
  allReached: boolean;
  onAllReached(): void;
  explanation: ReactNode;
}) {
  const { number, title, url, state, baseSha, total, changes } = pullRequest;
  const leftOut = total - changes.length;
  const listed = allReached ? reached : reached.slice(0, FIRST_REACHED);
  const short = (sha: string) => <span className="font-mono">{sha.slice(0, 7)}</span>;
  return (
    <Selected
      heading={
        <>
          <h2 className="text-[13px] leading-5 font-medium break-words">
            <a href={url} target="_blank" rel="noreferrer" className="font-mono text-accent hover:underline">
              #{number}
            </a>{" "}
            {title}
          </h2>
          <p className="pt-1 text-[12px] leading-4 text-ink-muted">
            {state === "open" ? "Open" : state === "merged" ? "Merged" : "Closed"}.{" "}
            {baseSha === mapCommit ? (
              <>Based on {short(baseSha)}, the commit the map was read from.</>
            ) : (
              <>
                The map is the repository at {short(mapCommit)}; this pull request is based on {short(baseSha)}. What
                it reaches is worked out on the map as analysed.
              </>
            )}
          </p>
        </>
      }
      tab={tab}
      onTab={onTab}
      explanation={explanation}
      structure={
        <>
          <Section title="Changed files" total={total}>
            {leftOut > 0 && (
              <Note>
                Only the first {count.format(changes.length)} are read, so {count.format(leftOut)} are left out of
                everything here.
              </Note>
            )}
            <ul className="text-[12px]">
              {placed.drawn.map(({ change, path }) => (
                <ChangedRow key={change.path} path={path} status={describeStatus(change, path)} />
              ))}
            </ul>
          </Section>
          {placed.notDrawn.length > 0 && (
            <Section title="Not on the map" total={placed.notDrawn.length}>
              <Note>Listed, not drawn, and not counted in what&apos;s reached.</Note>
              <ul className="text-[12px]">
                {placed.notDrawn.map(({ change, reason }) => (
                  <li key={change.path} className="px-4 py-1 leading-4">
                    <span className="font-mono break-all">{change.path}</span>
                    <span className="block text-ink-muted">
                      {describeStatus(change, change.path)}; {describeNotDrawn(reason)}
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          <Section title="Files importing the changed ones" total={reached.length} unit="steps">
            <Note>
              Every file that imports a changed file, up to {REACH_DEPTH} imports away, on the map as analysed. Changed
              files aren&apos;t counted again, and an import the pull request adds isn&apos;t on the map.
            </Note>
            <PathList
              paths={listed.map((r) => [r.path, r.steps])}
              empty="No file on the map imports a changed file."
              more={reached.length - listed.length}
              onMore={onAllReached}
            />
          </Section>
        </>
      }
    />
  );
}

/** A changed file on the map, and what happened to it. */
function ChangedRow({ path, status }: { path: string; status: string }) {
  const { hovered, select, hover, swatch } = usePathLinks();
  const slash = path.lastIndexOf("/");
  return (
    <li>
      <button
        type="button"
        title={path}
        onClick={() => select(path)}
        onPointerEnter={() => hover(path)}
        onPointerLeave={() => hover(null)}
        className={`ring-inside flex h-7 w-full items-center gap-2 px-4 text-left ${hovered(path) ? "bg-raised" : "hover:bg-raised"}`}
      >
        <span aria-hidden className={`size-2 shrink-0 rounded-xs ${swatch(path)}`} />
        <span className="flex min-w-0 font-mono">
          <span className="min-w-0 shrink-[100000] truncate text-ink-muted">{path.slice(0, slash + 1)}</span>
          <span className="min-w-0 truncate">{path.slice(slash + 1)}</span>
        </span>
        <span className="ml-auto min-w-0 shrink truncate pl-2 text-ink-muted" title={status}>
          {status}
        </span>
      </button>
    </li>
  );
}

/** What the model did about the files no convention names, and what it didn't. */
function LabellingNote({ labelling, canRun }: { labelling: Labelling | null; canRun: boolean }) {
  if (labelling === null) {
    return (
      <Note>
        This map was stored before AI labelled the files no convention names.{canRun && " Run it again to label them."}
      </Note>
    );
  }
  const { asked, labelled, declined, failure } = labelling;
  if (asked === 0) return null;
  const unanswered = asked - labelled - declined;
  return (
    <div className="pb-1">
      <Note>
        No convention names {count.format(asked)} of these files. AI labelled {count.format(labelled)} of them
        {declined > 0 && `, and said none of its labels fits ${count.format(declined)}`}.
      </Note>
      {unanswered > 0 && (
        <Note>
          {count.format(unanswered)} got no answer{failure === null ? "" : `: ${failure}`}.
          {canRun && " Run it again to ask about those."}
        </Note>
      )}
    </div>
  );
}

/** Blast radius and dependency chain. Pressing the one showing puts it away. */
function WalkButtons({ walk, onWalk }: { walk: Direction | null; onWalk(walk: Direction | null): void }) {
  return (
    <div className="flex gap-2 px-4 pb-3">
      {WALKS.map((w) => (
        <button
          key={w.id}
          type="button"
          aria-pressed={walk === w.id}
          onClick={() => onWalk(walk === w.id ? null : w.id)}
          className={`h-8 flex-1 rounded-lg border text-[13px] font-medium ${
            walk === w.id ? "border-accent bg-accent/15" : "border-line hover:bg-raised"
          }`}
        >
          {w.name}
        </button>
      ))}
    </div>
  );
}

/** A walk's result: arithmetic over the edge list already in the browser, so there's nothing to wait for. */
function Walk({
  start,
  direction,
  neighbours,
}: {
  start: string;
  direction: Direction;
  neighbours: ReadonlyMap<string, Neighbours>;
}) {
  const w = WALKS.find((x) => x.id === direction);
  if (w === undefined) throw new Error(`No walk ${direction}`);
  const reached = useMemo(() => reach(neighbours, start, direction), [neighbours, start, direction]);
  return (
    <Section title={w.name} total={reached.length} unit="steps">
      <Note>{w.note}</Note>
      <PathList paths={reached.map((r) => [r.path, r.steps])} empty={w.empty} />
    </Section>
  );
}

/** The four insights, in a fixed order, each described by its one fixed sentence. */
function InsightList({ insights, adapter }: { insights: Insights; adapter: Framework }) {
  const { unimported, loadedByConvention, heavilyImported, cycles, oversized } = insights;
  return (
    <>
      <Section title="Nothing imports or loads these" total={unimported.length}>
        <Note>{INSIGHT_SENTENCE.unimported}</Note>
        <PathList
          paths={unimported.map((f) => [f.path])}
          empty="Every file is imported by another, or loaded by convention."
        />
        {loadedByConvention > 0 && (
          <Note>
            {count.format(loadedByConvention)} more that nothing imports are left out, because a framework or tool
            loads them by convention.
          </Note>
        )}
        {adapter === "none" && <Note>No framework was recognised, so only tool conventions were checked.</Note>}
      </Section>
      <Section title="Heavily imported" total={heavilyImported.files.length} unit="imported by">
        <Note>{INSIGHT_SENTENCE.heavily_imported}</Note>
        {heavilyImported.threshold !== null && (
          <Note>Cut-off: more than {count.format(heavilyImported.threshold)}, from this repository&apos;s own spread.</Note>
        )}
        <PathList
          paths={heavilyImported.files.map((f) => [f.path, f.fanIn])}
          way="in"
          empty="No file has an unusual number of importers."
        />
      </Section>
      <Section title="Import cycles" total={cycles.length} unit="step">
        <Note>{INSIGHT_SENTENCE.cycle}</Note>
        {cycles.length === 0 ? (
          <p className="px-4 pt-1 pb-3 text-[13px] text-ink-muted">No import leads back to the file it started from.</p>
        ) : (
          cycles.map((cycle) => <Cycle key={cycle.loop[0]} cycle={cycle} />)
        )}
      </Section>
      <Section title="Long files" total={oversized.length} unit="lines">
        <Note>{INSIGHT_SENTENCE.oversized}</Note>
        <PathList
          paths={oversized.map((f) => [f.path, f.lines])}
          empty={`No file is over ${OVERSIZED_LINES} lines.`}
        />
      </Section>
    </>
  );
}

/** One loop, numbered in import order so it can be walked by hand. */
function Cycle({ cycle }: { cycle: ImportCycle }) {
  return (
    <div className="pb-1.5">
      <PathList paths={cycle.loop.map((path, i) => [path, i + 1])} empty="" />
      {cycle.members > cycle.loop.length && (
        <Note>
          One loop of several: {count.format(cycle.members)} files here can each reach all the others through
          imports.
        </Note>
      )}
    </div>
  );
}

/** A line of muted text under a heading or a list. */
function Note({ children }: { children: ReactNode }) {
  return <p className="px-4 pb-2 text-[12px] leading-4 text-ink-muted">{children}</p>;
}

/** One of the summary's three figures, with what qualifies it underneath. */
function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="border-l border-line px-4 py-3 first:border-l-0">
      <p className="text-[12px] leading-4 text-ink-muted">{label}</p>
      <p className="pt-1 text-[22px] leading-7 font-semibold tracking-[-0.01em] tabular-nums">{value}</p>
      {note !== undefined && <p className="pt-1 text-[12px] leading-4 text-ink-muted">{note}</p>}
    </div>
  );
}

function Facts({ rows }: { rows: readonly (readonly [string, string])[] }) {
  return (
    <dl className="px-4 py-2 text-[13px]">
      {rows.map(([term, value]) => (
        <div key={term} className="flex h-7 items-center justify-between gap-3">
          <dt className="text-ink-muted">{term}</dt>
          <dd className="tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Section({
  title,
  total,
  way,
  unit,
  children,
}: {
  title: string;
  /** How many there are in all, when the heading should say. */
  total?: number;
  /** Whether the total counts files importing ("in") or files imported ("out"): it takes that direction's arrow and colour. */
  way?: "in" | "out";
  /** What each row's number counts. */
  unit?: string;
  children: ReactNode;
}) {
  return (
    <section className="border-t border-line pb-2">
      <h3 className="flex h-10 items-center gap-2 px-4 text-[13px]">
        <span className="font-medium">{title}</span>
        {total !== undefined &&
          (way === undefined ? (
            <span className="text-ink-muted tabular-nums">{count.format(total)}</span>
          ) : (
            <FanCount way={way} n={total} />
          ))}
        {unit !== undefined && <span className="ml-auto text-[12px] text-ink-muted">{unit}</span>}
      </h3>
      {children}
    </section>
  );
}

/** Paths, each with the number its section counts if there is one. */
function PathList({
  paths,
  way,
  empty,
  more = 0,
  onMore,
}: {
  paths: readonly (readonly [path: string, n?: number])[];
  /** The numbers count files importing each path ("in") or that it imports ("out"). */
  way?: "in" | "out";
  empty: string;
  /** Rows not listed yet. */
  more?: number;
  onMore?(): void;
}) {
  if (paths.length === 0) return <p className="px-4 pt-1 pb-3 text-[13px] text-ink-muted">{empty}</p>;
  return (
    <ul className="text-[12px]">
      {paths.map(([path, n]) => (
        <PathRow key={path} path={path} n={n} way={way} />
      ))}
      {/* Lines up with the paths above, past where a swatch would be. */}
      {more > 0 && <MoreRow more={more} onMore={onMore} indent="pl-8" />}
    </ul>
  );
}

/** The last row of a cut-off list: how many aren't listed, and a way to list them. */
function MoreRow({ more, onMore, indent }: { more: number; onMore?(): void; indent: string }) {
  return (
    <li>
      <button
        type="button"
        onClick={onMore}
        className={`ring-inside flex h-7 w-full items-center pr-4 text-left text-ink-muted tabular-nums hover:bg-raised hover:text-ink ${indent}`}
      >
        {count.format(more)} more
      </button>
    </li>
  );
}

/** What a demo visitor can read an explanation of: folders, then files. */
function ExplainedList({ subjects, read }: { subjects: readonly Subject[]; read(subject: Subject): void }) {
  return (
    <ul className="text-[12px]">
      {subjects.map((subject) =>
        subject.kind === "file" ? (
          <PathRow key={subject.path} path={subject.path} open={() => read(subject)} />
        ) : (
          <li key={`${subject.path}/`}>
            <button
              type="button"
              onClick={() => read(subject)}
              className="ring-inside flex h-7 w-full items-center pr-4 pl-8 text-left hover:bg-raised"
            >
              <span className="min-w-0 truncate font-mono">{subject.path}/</span>
            </button>
          </li>
        ),
      )}
    </ul>
  );
}

function PathRow({
  path,
  n,
  way,
  open,
}: {
  path: string;
  n?: number;
  way?: "in" | "out";
  /** What a press does, when it's more than selecting the file. */
  open?(): void;
}) {
  const { hovered, select, hover, swatch } = usePathLinks();
  const slash = path.lastIndexOf("/");
  return (
    <li>
      <button
        type="button"
        title={path}
        onClick={open ?? (() => select(path))}
        onPointerEnter={() => hover(path)}
        onPointerLeave={() => hover(null)}
        className={`ring-inside flex h-7 w-full items-center gap-2 px-4 text-left ${hovered(path) ? "bg-raised" : "hover:bg-raised"}`}
      >
        <span aria-hidden className={`size-2 shrink-0 rounded-xs ${swatch(path)}`} />
        {/* The folder gives way before the file name does. By this much, because a name even a fraction of a pixel
            short loses its last letters to an ellipsis. */}
        <span className="flex min-w-0 font-mono">
          <span className="min-w-0 shrink-[100000] truncate text-ink-muted">{path.slice(0, slash + 1)}</span>
          <span className="min-w-0 truncate">{path.slice(slash + 1)}</span>
        </span>
        {n !== undefined && (
          <span className="ml-auto shrink-0 pl-2">
            {way === undefined ? (
              <span className="text-ink-muted tabular-nums">{count.format(n)}</span>
            ) : (
              <FanCount way={way} n={n} />
            )}
          </span>
        )}
      </button>
    </li>
  );
}

/** The selected file's own path. Clickable like any other: it brings the file's row back if its page was turned. */
function FileHeading({ path }: { path: string }) {
  const { hovered, select, hover, swatch } = usePathLinks();
  return (
    <button
      type="button"
      onClick={() => select(path)}
      onPointerEnter={() => hover(path)}
      onPointerLeave={() => hover(null)}
      className={`-mx-2 flex w-[calc(100%+1rem)] items-start gap-2 rounded-md px-2 py-1 text-left ${
        hovered(path) ? "bg-raised" : "hover:bg-raised"
      }`}
    >
      <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-xs ${swatch(path)}`} />
      <span className="font-mono text-[13px] leading-5 font-medium break-all">{path}</span>
    </button>
  );
}

function byFile<T extends { file: string }>(items: readonly T[]): Map<string, T[]> {
  const index = new Map<string, T[]>();
  for (const item of items) {
    const bucket = index.get(item.file);
    if (bucket) bucket.push(item);
    else index.set(item.file, [item]);
  }
  return index;
}

/** One file's routes, the method then the full pattern. Each row is a link to the file declaring it. */
function RouteList({
  routes,
  lines = false,
  empty,
}: {
  routes: readonly Route[];
  /** Show the line each is declared on, for routes all in one file. */
  lines?: boolean;
  empty: string;
}) {
  if (routes.length === 0) return <p className="px-4 pt-1 pb-3 text-[13px] text-ink-muted">{empty}</p>;
  return (
    <ul className="text-[12px]">
      {routes.map((r) => (
        <RouteRow key={`${r.file}:${r.line}:${r.method}:${r.pattern}`} route={r} line={lines} />
      ))}
    </ul>
  );
}

function RouteRow({ route, line }: { route: Route; line: boolean }) {
  const { hovered, select, hover } = usePathLinks();
  const at = route.line === null ? route.file : `${route.file}:${route.line}`;
  return (
    <li>
      <button
        type="button"
        title={`${route.method} ${route.pattern}
${at}`}
        onClick={() => select(route.file)}
        onPointerEnter={() => hover(route.file)}
        onPointerLeave={() => hover(null)}
        className={`ring-inside flex h-7 w-full items-center gap-2 px-4 text-left font-mono ${
          hovered(route.file) ? "bg-raised" : "hover:bg-raised"
        }`}
      >
        {/* Wide enough for OPTIONS, so the patterns line up. */}
        <span className="min-w-[7ch] shrink-0 text-ink-muted">{route.method}</span>
        <span className="min-w-0 truncate">{route.pattern}</span>
        {line && route.line !== null && (
          <span className="ml-auto shrink-0 pl-2 text-ink-muted tabular-nums">{route.line}</span>
        )}
      </button>
    </li>
  );
}

