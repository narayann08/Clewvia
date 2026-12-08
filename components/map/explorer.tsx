"use client";

import { useMemo, useState } from "react";
import type { Coverage, Edge, ParsedFile } from "@/parser/contract";
import { categoryOf, countCategories, type CategoryId } from "@/lib/map/categories";
import { findGaps } from "@/lib/map/coverage";
import { foldFolders } from "@/lib/map/fold";
import {
  buildView,
  groupFans,
  groupIndex,
  hovers,
  linkedEndpoint,
  pageOf,
  type Hover,
  type Selection,
} from "@/lib/map/view";
import type { NotExtracted } from "@/lib/pipeline/archive";
import { CoverageBanner } from "./coverage-banner";
import { DependencyMap } from "./dependency-map";
import { DetailPane } from "./detail-pane";
import type { MapActions } from "./nodes";
import { Rail } from "./rail";

export interface ExplorerProps {
  /** owner/name. */
  repository: string;
  /** The parser's adapter name, "none" when no framework was recognised. */
  adapter: string;
  files: ParsedFile[];
  edges: Edge[];
  coverage: Coverage;
  /** Entries of the repository's archive that never reached the parser. */
  notExtracted: NotExtracted[];
}

// The rail, the map and the detail pane, which share a selection, a pointer
// and a lens, so one component holds all three. Renders the shell's three
// cells.
export function Explorer({ repository, adapter, files, edges, coverage, notExtracted }: ExplorerProps) {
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

  const categories = useMemo(() => countCategories(files.map((f) => f.path)), [files]);
  const [lens, setLens] = useState<CategoryId | null>(null);
  // The lens's files, and how many of each group's files it holds: every
  // file is in one group, so those counts add up to the rail's.
  const lensFiles = useMemo(
    () => (lens === null ? null : new Set(files.filter((f) => categoryOf(f.path) === lens).map((f) => f.path))),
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

  return (
    <>
      <Rail
        files={files.length}
        categories={categories}
        lens={lens}
        pick={(id) => setLens((current) => (current === id ? null : id))}
      />
      {/* The banner takes its own row, so it never covers part of the map. */}
      <div className="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)]">
        <CoverageBanner gaps={gaps} />
        {/* The second row whether or not there's a banner in the first. */}
        <div className="row-start-2 min-h-0 min-w-0">
          <DependencyMap
            view={view}
            selection={selection}
            groupOf={groupOf}
            lens={lensFiles}
            matched={matched}
            actions={actions}
            linked={linkedEndpoint(hover, view)}
          />
        </div>
      </div>
      <DetailPane
        repository={repository}
        adapter={adapter}
        notFollowed={gaps.unresolved.length + gaps.toUnread}
        files={files}
        edges={edges}
        folding={folding}
        selection={selection}
        hovered={(path) => hovers(hover, path, view, groupOf)}
        select={actions.selectFile}
        hover={(path) => setHover(path === null ? null : { kind: "file", path })}
      />
    </>
  );
}
