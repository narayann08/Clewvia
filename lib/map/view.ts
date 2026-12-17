import type { Edge, ParsedFile } from "@/parser/contract";
import { categoryOf, type CategoryId } from "./categories";
import { compareStrings, type Folding } from "./fold";
import { shortestUniqueLabels } from "./labels";

// What's on the map for a given set of open folders: a node per folded group,
// a panel per open one, and the parser's edges redrawn between whatever now
// holds each end. Pure: nothing here knows React or the canvas.

/** A panel shows at most this many rows, the last of them a count of the rest. */
export const PANEL_ROWS = 20;

/** Files on one page of a panel with more than fit: every row but the count. */
const PAGE_ROWS = PANEL_ROWS - 1;

/** Which of a group's files a page shows, as 0-based [start, end). */
export function pageSpan(fileCount: number, page: number): [number, number] {
  if (fileCount <= PANEL_ROWS) return [0, fileCount];
  const start = page * PAGE_ROWS;
  return [start, Math.min(fileCount, start + PAGE_ROWS)];
}

function pageCount(fileCount: number): number {
  return fileCount <= PANEL_ROWS ? 1 : Math.ceil(fileCount / PAGE_ROWS);
}

/** The page that shows the file at this 0-based index of its group. */
export function pageOf(fileCount: number, index: number): number {
  return fileCount <= PANEL_ROWS ? 0 : Math.floor(index / PAGE_ROWS);
}

export interface GroupFans {
  /** Distinct files outside the group that import a file in it. */
  fanIn: number;
  /** Distinct files outside the group that a file in it imports. */
  fanOut: number;
}

export function groupFans(folding: Folding, edges: readonly Pick<Edge, "source" | "target">[]): Map<string, GroupFans> {
  const groupOf = groupIndex(folding);
  const importers = new Map<string, Set<string>>();
  const imported = new Map<string, Set<string>>();
  for (const edge of edges) {
    const from = groupOf.get(edge.source);
    const to = groupOf.get(edge.target);
    if (from === undefined || to === undefined || from === to) continue;
    importers.set(to, (importers.get(to) ?? new Set()).add(edge.source));
    imported.set(from, (imported.get(from) ?? new Set()).add(edge.target));
  }
  return new Map(
    folding.groups.map((g) => [
      g.folder,
      { fanIn: importers.get(g.folder)?.size ?? 0, fanOut: imported.get(g.folder)?.size ?? 0 },
    ]),
  );
}

/** File path to the folder of the group it was folded into. */
export function groupIndex(folding: Folding): Map<string, string> {
  return new Map(folding.groups.flatMap((g) => g.files.map((path) => [path, g.folder] as const)));
}

export interface FileRow {
  /** "file:<path>", or "more" for the row that counts what didn't fit. */
  row: string;
  path: string;
  label: string;
  category: CategoryId;
}

interface GroupNode extends GroupFans {
  id: string;
  folder: string;
  /** Shortest unique among the folders on screen, with a trailing slash. */
  label: string;
  fileCount: number;
}

export interface FolderNode extends GroupNode {
  kind: "folder";
}

export interface PanelNode extends GroupNode {
  kind: "panel";
  /** The files on the page showing. */
  rows: FileRow[];
  /** Files on other pages; their edges meet the "more" row. */
  hidden: number;
  /** 0-based. A panel whose files all fit has one page. */
  page: number;
  pages: number;
  /** The longest row label on any of its pages, in characters. */
  widestLabel: number;
}

/** The page after this one, wrapping back to the first. */
export function nextPage(node: Pick<PanelNode, "pages">, page: number): number {
  return (page + 1) % node.pages;
}

export type MapNode = FolderNode | PanelNode;

/** One end of an edge on screen: a folded node, or one row of a panel. */
export interface Endpoint {
  node: string;
  /** null for a folded node, otherwise a FileRow's row. */
  row: string | null;
}

export interface MapEdge {
  id: string;
  source: Endpoint;
  target: Endpoint;
  /** Distinct file-to-file imports drawn as this one line. */
  files: number;
  /** Those imports, as importer and imported. */
  pairs: (readonly [source: string, target: string])[];
  /** Both ends in the same panel. */
  internal: boolean;
}

export interface MapView {
  nodes: MapNode[];
  edges: MapEdge[];
  /** Which endpoint is showing each file. */
  endpointOf: Map<string, Endpoint>;
}

export const MORE_ROW = "more";
const fileRow = (path: string) => `file:${path}`;
export const folderNodeId = (folder: string) => `folder:${folder}`;
// Each page is its own node. React Flow measures a node's handles when it
// mounts or resizes, and turning a page does neither, so rows on the new page
// would have no handles for their lines to meet.
// The page goes first: it holds no colon, so the id can't be read two ways.
export const panelNodeId = (folder: string, page: number) => `panel:${page}:${folder}`;
// JSON rather than a separator, because a folder name can contain any separator.
export const endpointKey = (e: Endpoint) => JSON.stringify([e.node, e.row]);

/** The handle an edge leaves from or arrives at. Loops are edges inside one panel. */
export function handleId(direction: "in" | "out" | "loop", row: string | null): string {
  return row === null ? direction : `${direction}:${row}`;
}

/**
 * `open` holds each open folder and the page of its files on show. A folder
 * with more files than a panel has rows shows them a page at a time, the last
 * row counting the rest, so a panel never grows past PANEL_ROWS.
 */
export function buildView(
  files: readonly Pick<ParsedFile, "path" | "role">[],
  edges: readonly Pick<Edge, "source" | "target">[],
  folding: Folding,
  fans: ReadonlyMap<string, GroupFans>,
  open: ReadonlyMap<string, number>,
): MapView {
  const endpointOf = new Map<string, Endpoint>();
  const roleOf = new Map(files.map((f) => [f.path, f.role]));
  const rowsOf = new Map<string, { all: readonly string[]; shown: string[]; page: number; pages: number }>();

  for (const group of folding.groups) {
    const asked = open.get(group.folder);
    if (asked === undefined) {
      const node = folderNodeId(group.folder);
      for (const path of group.files) endpointOf.set(path, { node, row: null });
      continue;
    }
    const pages = pageCount(group.files.length);
    const page = Math.min(asked, pages - 1);
    const [start, end] = pageSpan(group.files.length, page);
    const node = panelNodeId(group.folder, page);
    group.files.forEach((path, i) =>
      endpointOf.set(path, { node, row: i >= start && i < end ? fileRow(path) : MORE_ROW }),
    );
    rowsOf.set(group.folder, { all: group.files, shown: group.files.slice(start, end), page, pages });
  }

  const folderLabels = shortestUniqueLabels(folding.groups.map((g) => g.folder));
  const onScreen = [...rowsOf.values()].flatMap((r) => r.shown);
  const rowLabels = shortestUniqueLabels(onScreen);
  if (files.length !== endpointOf.size) throw new Error("A file is in no group, or in two");

  // A panel is as wide as its widest label on any page, each page labelled
  // against what else is on screen, so turning a page never resizes it and
  // the map stays where it is.
  const widestLabel = new Map<string, number>();
  for (const [folder, r] of rowsOf) {
    const own = new Set(r.shown);
    const others = onScreen.filter((path) => !own.has(path));
    let widest = 0;
    for (let page = 0; page < r.pages; page++) {
      const [start, end] = pageSpan(r.all.length, page);
      const paths = r.all.slice(start, end);
      const labels = shortestUniqueLabels([...others, ...paths]);
      for (const path of paths) widest = Math.max(widest, (labels.get(path) ?? path).length);
    }
    widestLabel.set(folder, widest);
  }

  const nodes: MapNode[] = folding.groups.map((group) => {
    const base = {
      folder: group.folder,
      label: `${folderLabels.get(group.folder) ?? group.folder}/`,
      fileCount: group.files.length,
      ...(fans.get(group.folder) ?? { fanIn: 0, fanOut: 0 }),
    };
    const rows = rowsOf.get(group.folder);
    if (rows === undefined) return { ...base, kind: "folder", id: folderNodeId(group.folder) };
    return {
      ...base,
      kind: "panel",
      id: panelNodeId(group.folder, rows.page),
      rows: rows.shown.map((path) => ({
        row: fileRow(path),
        path,
        label: rowLabels.get(path) ?? path,
        category: categoryOf(roleOf.get(path) ?? null),
      })),
      hidden: rows.all.length - rows.shown.length,
      page: rows.page,
      pages: rows.pages,
      widestLabel: widestLabel.get(group.folder) ?? 0,
    };
  });

  // The parser's edges, each redrawn between whatever shows its two files.
  // Two files behind the same pair of endpoints share one line. A line from
  // an endpoint to itself isn't drawn: both files are inside one folded node,
  // or both are behind the same panel's "more" row.
  const merged = new Map<string, { source: Endpoint; target: Endpoint; pairs: Map<string, readonly [string, string]> }>();
  for (const edge of edges) {
    const source = endpointOf.get(edge.source);
    const target = endpointOf.get(edge.target);
    if (source === undefined || target === undefined) {
      throw new Error(`Edge ${edge.source} -> ${edge.target} names a file that isn't in the list`);
    }
    const s = endpointKey(source);
    const t = endpointKey(target);
    if (s === t) continue;
    const id = `${s}>${t}`;
    const line = merged.get(id) ?? { source, target, pairs: new Map<string, readonly [string, string]>() };
    line.pairs.set(`${edge.source}\0${edge.target}`, [edge.source, edge.target]);
    merged.set(id, line);
  }

  const mapEdges = [...merged]
    .map(([id, line]) => ({
      id,
      source: line.source,
      target: line.target,
      files: line.pairs.size,
      pairs: [...line.pairs.values()],
      internal: line.source.node === line.target.node,
    }))
    .sort((a, b) => compareStrings(a.id, b.id));

  return { nodes, edges: mapEdges, endpointOf };
}

export type Selection = { kind: "folder"; folder: string } | { kind: "file"; path: string } | null;

/**
 * What the pointer is on: a path in the detail pane, or on the map a folded
 * node or panel row (an endpoint) or a panel's header (its folder).
 */
export type Hover =
  | { kind: "file"; path: string }
  | { kind: "endpoint"; endpoint: Endpoint }
  | { kind: "folder"; folder: string }
  | null;

/** Whether the pointer is on this file, or on whatever shows it on the map. */
export function hovers(hover: Hover, path: string, view: MapView, groupOf: ReadonlyMap<string, string>): boolean {
  if (hover === null) return false;
  switch (hover.kind) {
    case "file":
      return hover.path === path;
    case "endpoint": {
      const e = view.endpointOf.get(path);
      return e !== undefined && endpointKey(e) === endpointKey(hover.endpoint);
    }
    case "folder":
      return groupOf.get(path) === hover.folder;
  }
}

/**
 * The endpoint on the map showing a path the pointer is on in the pane. Null
 * when the pointer is on the map itself, which shows its own hover.
 */
export function linkedEndpoint(hover: Hover, view: MapView): string | null {
  if (hover?.kind !== "file") return null;
  const e = view.endpointOf.get(hover.path);
  return e === undefined ? null : endpointKey(e);
}

/** "rest" is full strength with nothing selected; with a selection everything is selected, lit or dimmed. */
export type Tone = "rest" | "selected" | "lit" | "dim";

/** Which way a lit line runs relative to the selection. */
export type EdgeTone = "rest" | "into" | "out-of" | "within" | "dim";

export interface Lighting {
  endpoint(e: Endpoint): Tone;
  node(id: string): Tone;
  edge(id: string): EdgeTone;
}

/**
 * What stays at full strength. The selection lights itself, its lines and
 * whatever they reach. A lens (the files of one category, picked in the rail)
 * then dims everything it doesn't hold, on top of that: a node or row showing
 * none of its files, and a line carrying no import to or from one. Nothing is
 * removed, so the shape of the whole map stays on screen.
 */
export function lightUp(
  view: MapView,
  selection: Selection,
  groupOf: ReadonlyMap<string, string>,
  lens: ReadonlySet<string> | null,
  marked: Marked | null = null,
): Lighting {
  // A pull request's lighting is what the map rests on while it's shown; a
  // click on something shows that instead, until it's let go.
  const lit = selection === null && marked !== null ? lightMarked(view, marked) : lightSelection(view, selection, groupOf);
  if (lens === null) return lit;

  const endpoints = new Set<string>();
  const nodes = new Set<string>();
  for (const path of lens) {
    const e = view.endpointOf.get(path);
    if (e === undefined) continue;
    endpoints.add(endpointKey(e));
    nodes.add(e.node);
  }
  const edges = new Set(
    view.edges.filter((e) => e.pairs.some(([s, t]) => lens.has(s) || lens.has(t))).map((e) => e.id),
  );
  // A file someone clicked stays visible whatever the lens says. A selected
  // folder keeps its box, but its rows follow the lens like any others.
  return {
    endpoint: (e) => {
      const tone = lit.endpoint(e);
      return endpoints.has(endpointKey(e)) || (tone === "selected" && selection?.kind === "file") ? tone : "dim";
    },
    node: (id) => {
      const tone = lit.node(id);
      return nodes.has(id) || tone === "selected" ? tone : "dim";
    },
    edge: (id) => (edges.has(id) ? lit.edge(id) : "dim"),
  };
}

/** A pull request on the map: the files it changes, and the files that import them with how many steps away each is. */
export interface Marked {
  changed: ReadonlySet<string>;
  reached: ReadonlyMap<string, number>;
}

/**
 * The changed files are drawn the way a selection is, and every file in their
 * reach the way a selection's neighbours are. A line is lit when it's an
 * import the walk out from the changed files followed: into a changed file,
 * or into a file one step from one.
 */
function lightMarked(view: MapView, { changed, reached }: Marked): Lighting {
  const selected = new Set<string>();
  const selectedNodes = new Set<string>();
  const lit = new Set<string>();
  const litNodes = new Set<string>();
  for (const path of changed) {
    const e = view.endpointOf.get(path);
    if (e === undefined) continue;
    selected.add(endpointKey(e));
    litNodes.add(e.node);
    if (e.row === null) selectedNodes.add(e.node);
  }
  for (const path of reached.keys()) {
    const e = view.endpointOf.get(path);
    if (e === undefined) continue;
    lit.add(endpointKey(e));
    litNodes.add(e.node);
  }
  const walked = (source: string, target: string) =>
    (changed.has(source) || reached.has(source)) && (changed.has(target) || reached.get(target) === 1);
  const edges = new Set(view.edges.filter((e) => e.pairs.some(([s, t]) => walked(s, t))).map((e) => e.id));
  return {
    endpoint: (e) => {
      const key = endpointKey(e);
      return selected.has(key) ? "selected" : lit.has(key) ? "lit" : "dim";
    },
    node: (id) => (selectedNodes.has(id) ? "selected" : litNodes.has(id) ? "lit" : "dim"),
    // Every lit line runs from an importer into what it imports, towards the change.
    edge: (id) => (edges.has(id) ? "into" : "dim"),
  };
}

/**
 * The selection, its lines, and whatever those lines reach stay at full
 * strength; everything else dims. A selected folder that's open is every row
 * of its panel.
 */
function lightSelection(view: MapView, selection: Selection, groupOf: ReadonlyMap<string, string>): Lighting {
  if (selection === null) return { endpoint: () => "rest", node: () => "rest", edge: () => "rest" };

  const selected = new Set<string>();
  // Nodes holding something selected stay at full strength even with no lines.
  const litNodes = new Set<string>();
  // The node that reads as the selection itself: the folder's, or the folded
  // node a selected file is inside. A panel with one selected row isn't.
  const selectedNodes = new Set<string>();
  if (selection.kind === "file") {
    const e = view.endpointOf.get(selection.path);
    if (e) {
      selected.add(endpointKey(e));
      litNodes.add(e.node);
      if (e.row === null) selectedNodes.add(e.node);
    }
  } else {
    for (const [path, folder] of groupOf) {
      const e = view.endpointOf.get(path);
      if (folder !== selection.folder || e === undefined) continue;
      selected.add(endpointKey(e));
      selectedNodes.add(e.node);
    }
  }

  const lit = new Set<string>();
  const edgeTones = new Map<string, EdgeTone>();
  for (const edge of view.edges) {
    const fromSelected = selected.has(endpointKey(edge.source));
    const toSelected = selected.has(endpointKey(edge.target));
    if (!fromSelected && !toSelected) continue;
    edgeTones.set(edge.id, fromSelected && toSelected ? "within" : fromSelected ? "out-of" : "into");
    for (const e of [edge.source, edge.target]) {
      lit.add(endpointKey(e));
      litNodes.add(e.node);
    }
  }
  return {
    endpoint: (e) => {
      const key = endpointKey(e);
      return selected.has(key) ? "selected" : lit.has(key) ? "lit" : "dim";
    },
    // A panel stays at full strength while anything in it does; its rows dim
    // on their own.
    node: (id) => (selectedNodes.has(id) ? "selected" : litNodes.has(id) ? "lit" : "dim"),
    edge: (id) => edgeTones.get(id) ?? "dim",
  };
}
