"use client";

import { useMemo, useState } from "react";
import { EXTRACTS_ROUTES, type Framework } from "@/parser/adapters/taxonomy";
import type { Coverage, Edge, ParsedFile, Route } from "@/parser/contract";
import { categoryOf, countCategories, swatchClass, type CategoryId } from "@/lib/map/categories";
import { findGaps } from "@/lib/map/coverage";
import { neighbourIndex } from "@/lib/map/details";
import { foldFolders } from "@/lib/map/fold";
import { placeChanges, reachOfChanges } from "@/lib/map/pull-request";
import {
  buildView,
  groupFans,
  groupIndex,
  hovers,
  linkedEndpoint,
  pageOf,
  type Hover,
  type Marked,
  type Selection,
} from "@/lib/map/view";
import type { PullRequest } from "@/lib/pull-request/github";
import type { Labelling } from "@/lib/labels";
import type { NotExtracted } from "@/lib/pipeline/archive";
import { RerunButton } from "@/components/analyses/rerun-button";
import { CHOICE, CHOICE_OFF, CHOICE_ON, TRAY } from "@/components/button";
import { PAGE, PAGE_BAR } from "@/components/page";
import { CoverageBanner } from "./coverage-banner";
import { DependencyMap } from "./dependency-map";
import type { ShownTurn } from "@/lib/agent/conversation";
import { DetailPane } from "./detail-pane";
import { Legend } from "./legend";
import { PullRequestField } from "./pull-request";
import type { MapActions } from "./nodes";
import { Rail } from "./rail";
import { RouteTable } from "./route-table";

/** What the centre column shows. */
type Centre = "map" | "routes";

/** A pull request on the map, and how the map was before it, to put back when it's left. */
interface Shown {
  pullRequest: PullRequest;
  before: { open: ReadonlyMap<string, number>; selection: Selection; lens: CategoryId | null; centre: Centre };
}

export interface ExplorerProps {
  analysisId: string;
  /** The run that drew this map. */
  runId: string;
  /** The commit the map was read from. */
  commit: string;
  /** owner/name. */
  repository: string;
  /** Whose conventions named the files and read the routes; "none" when no framework was recognised. */
  adapter: Framework;
  files: ParsedFile[];
  edges: Edge[];
  routes: Route[];
  coverage: Coverage;
  /** Entries of the repository's archive that never reached the parser. */
  notExtracted: NotExtracted[];
  /** Files whose role is the model's label rather than a convention's. */
  labelled: string[];
  /** Null for a map stored before files were labelled. */
  labelling: Labelling | null;
  /** Whether model calls are being traced. */
  tracing: boolean;
  /** This person's conversation about this map so far. */
  askedBefore: ShownTurn[];
}

// The analysis screen. In the app's bar, what was read and at which commit,
// there whatever is selected. Under it three fixed columns: a rail of file
// categories, the map, and a detail pane. They share a selection, a pointer and
// a lens, so one component holds all three.
export function Explorer({
  analysisId,
  runId,
  commit,
  repository,
  adapter,
  files,
  edges,
  routes,
  coverage,
  notExtracted,
  labelled,
  labelling,
  tracing,
  askedBefore,
}: ExplorerProps) {
  const gaps = useMemo(() => findGaps(coverage, notExtracted), [coverage, notExtracted]);
  const folding = useMemo(() => foldFolders(files), [files]);
  const fans = useMemo(() => groupFans(folding, edges), [folding, edges]);
  const groupOf = useMemo(() => groupIndex(folding), [folding]);
  // Which folder and page show each file as a row of its own.
  const rowOf = useMemo(
    () =>
      new Map(
        folding.groups.flatMap((g) =>
          g.files.map((path, i) => [path, { folder: g.folder, page: pageOf(g.files.length, i) }] as const),
        ),
      ),
    [folding],
  );

  // Each open folder, and which page of its files it's showing.
  const [open, setOpen] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [selection, setSelection] = useState<Selection>(null);
  const [hover, setHover] = useState<Hover>(null);

  const view = useMemo(() => buildView(files, edges, folding, fans, open), [files, edges, folding, fans, open]);

  // A pull request's files, placed by the functions the server uses for its
  // explanation and for Ask, over the same stored graph.
  const [shown, setShown] = useState<Shown | null>(null);
  const neighbours = useMemo(() => neighbourIndex(files, edges), [files, edges]);
  const placed = useMemo(
    () => (shown === null ? null : placeChanges(files, coverage, notExtracted, shown.pullRequest.changes)),
    [shown, files, coverage, notExtracted],
  );
  const reached = useMemo(
    () =>
      placed === null
        ? null
        : reachOfChanges(
            neighbours,
            placed.drawn.map((d) => d.path),
          ),
    [placed, neighbours],
  );
  const marked = useMemo<Marked | null>(
    () =>
      placed === null || reached === null
        ? null
        : { changed: new Set(placed.drawn.map((d) => d.path)), reached: new Map(reached.map((r) => [r.path, r.steps])) },
    [placed, reached],
  );

  const categories = useMemo(() => countCategories(adapter, files.map((f) => f.role), true), [adapter, files]);
  const roleOf = useMemo(() => new Map(files.map((f) => [f.path, f.role])), [files]);
  const [centre, setCentre] = useState<Centre>("map");
  const [lens, setLens] = useState<CategoryId | null>(null);
  // The lens's files, and how many of each group's files it holds: every
  // file is in one group, so those counts add up to the rail's.
  const lensFiles = useMemo(
    () => (lens === null ? null : new Set(files.filter((f) => categoryOf(f.role) === lens).map((f) => f.path))),
    [files, lens],
  );
  const matched = useMemo(
    () =>
      lensFiles === null
        ? null
        : new Map(folding.groups.map((g) => [g.folder, g.files.filter((path) => lensFiles.has(path)).length])),
    [folding, lensFiles],
  );

  // Every action clears the pointer. Whatever it was on may be about to
  // unmount, which fires no pointerleave, and it would stay lit.
  const actions = useMemo<MapActions>(
    () => ({
      open(folder) {
        setHover(null);
        setOpen((current) => new Map(current).set(folder, 0));
        setSelection({ kind: "folder", folder });
      },
      close(folder) {
        setHover(null);
        setOpen((current) => {
          const next = new Map(current);
          next.delete(folder);
          return next;
        });
        // A row that's about to disappear hands the selection to its folder.
        setSelection((current) =>
          current?.kind === "file" && groupOf.get(current.path) === folder ? { kind: "folder", folder } : current,
        );
      },
      showPage(folder, page) {
        setHover(null);
        setOpen((current) => (current.has(folder) ? new Map(current).set(folder, page) : current));
      },
      // A file is always selected as its own row, opening its folder or
      // turning to its page if need be. Selected inside a folded node, it
      // would light every line of every file in that folder, and draw it as
      // connected to files it doesn't import.
      selectFile(path) {
        const row = rowOf.get(path);
        if (row === undefined) throw new Error(`${path} is in no group`);
        setHover(null);
        setOpen((current) => (current.get(row.folder) === row.page ? current : new Map(current).set(row.folder, row.page)));
        setSelection({ kind: "file", path });
      },
      deselect() {
        setSelection(null);
      },
      hover: setHover,
    }),
    [groupOf, rowOf],
  );

  // Showing a pull request lets go of the selection, so the map shows the
  // pull request. Leaving puts back exactly what was there when the first
  // one was shown: open folders, pages, selection, lens and tab.
  const showPullRequest = (pullRequest: PullRequest) => {
    setHover(null);
    setShown((current) => ({ pullRequest, before: current?.before ?? { open, selection, lens, centre } }));
    setSelection(null);
    setCentre("map");
  };
  const leavePullRequest = () => {
    if (shown === null) return;
    const { before } = shown;
    setHover(null);
    setOpen(before.open);
    setSelection(before.selection);
    setLens(before.lens);
    setCentre(before.centre);
    setShown(null);
  };

  return (
    <>
      <div className={PAGE_BAR}>
        <h1 className="min-w-0 truncate font-mono text-[13px] font-medium max-md:basis-full" title={repository}>
          {repository}
        </h1>
        <span className="shrink-0 font-mono text-[12px] text-ink-muted" title={commit}>
          {commit.slice(0, 7)}
        </span>
        <CentreTabs centre={centre} show={setCentre} routes={EXTRACTS_ROUTES[adapter] ? routes.length : null} />
        <PullRequestField
          analysisId={analysisId}
          commit={commit}
          shown={shown?.pullRequest.number ?? null}
          onShow={showPullRequest}
          onLeave={leavePullRequest}
        />
        <div className="ml-auto shrink-0">
          <RerunButton analysisId={analysisId} runId={runId} />
        </div>
      </div>
      <main className={`${PAGE} grid grid-cols-[208px_minmax(0,1fr)_336px] max-md:grid-cols-[minmax(0,1fr)] max-md:grid-rows-[auto_minmax(0,1fr)_minmax(0,0.8fr)]`}>
        <Rail
          framework={adapter}
          files={files.length}
          categories={categories}
          lens={lens}
          pick={(id) => setLens((current) => (current === id ? null : id))}
        />
        <div className="relative min-h-0 min-w-0">
          {/* The map stays mounted under the table, so going back to it finds
              it where it was left. Inert while covered. */}
          <div inert={centre !== "map"} className="grid h-full min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)]">
            {/* The banner takes its own row, so it never covers part of the map. */}
            <CoverageBanner gaps={gaps} />
            {/* The second row whether or not there's a banner in the first. */}
            <div className="relative row-start-2 min-h-0 min-w-0">
              <DependencyMap
                framework={adapter}
                view={view}
                selection={selection}
                groupOf={groupOf}
                lens={lensFiles}
                matched={matched}
                actions={actions}
                linked={linkedEndpoint(hover, view)}
                marked={marked}
              />
              <Legend />
            </div>
          </div>
          {centre === "routes" && (
            <div className="absolute inset-0 overflow-y-auto bg-canvas">
              <RouteTable
                adapter={adapter}
                routes={routes}
                gaps={coverage.routesNotExtracted}
                selected={selection?.kind === "file" ? selection.path : null}
                select={actions.selectFile}
                swatch={(path) => swatchClass(adapter, categoryOf(roleOf.get(path) ?? null))}
              />
            </div>
          )}
        </div>
        <DetailPane
          analysisId={analysisId}
          runId={runId}
          commit={commit}
          labelled={labelled}
          labelling={labelling}
          tracing={tracing}
          askedBefore={askedBefore}
          repository={repository}
          adapter={adapter}
          files={files}
          edges={edges}
          routes={routes}
          routesNotExtracted={coverage.routesNotExtracted}
          folding={folding}
          selection={selection}
          hovered={(path) => hovers(hover, path, view, groupOf)}
          select={actions.selectFile}
          openFolder={actions.open}
          hover={(path) => setHover(path === null ? null : { kind: "file", path })}
          pullRequest={
            shown === null || placed === null || reached === null
              ? null
              : { pullRequest: shown.pullRequest, placed, reached }
          }
        />
      </main>
    </>
  );
}

/** Map or Routes. The routes tab gives its count, or none where routes aren't read. */
function CentreTabs({ centre, show, routes }: { centre: Centre; show(centre: Centre): void; routes: number | null }) {
  const tabs = [
    { id: "map", name: "Map", count: null },
    { id: "routes", name: "Routes", count: routes },
  ] as const satisfies readonly { id: Centre; name: string; count: number | null }[];
  return (
    <div role="tablist" aria-label="Centre view" className={`${TRAY} ml-2 max-md:ml-0`}>
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={centre === t.id}
          onClick={() => show(t.id)}
          className={`${CHOICE} ${centre === t.id ? CHOICE_ON : CHOICE_OFF}`}
        >
          {t.name}
          {t.count !== null && <span className="font-normal text-ink-muted tabular-nums">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}
