import { Graph, layout, type EdgeLabel, type GraphLabel, type NodeLabel } from "@dagrejs/dagre";
import { compareStrings } from "./fold";
import { nextPage, pageSpan, PANEL_ROWS, type MapNode, type MapView, type PanelNode, type Selection } from "./view";

// Where everything sits. Sizes are computed here rather than measured from
// the DOM, so the layout is a pure function of the view and the same view
// always draws the same picture.

// Labels are monospace, so a label's width is its length times one advance.
// JetBrains Mono's advance is 0.6em.
const NODE_FONT = 12;
const ROW_FONT = 11;
const advance = (px: number) => px * 0.6;

export const METRICS = {
  NODE_FONT,
  ROW_FONT,
  PAD_X: 10,
  BORDER: 1,
  /** A folded node with nothing depending on it. */
  NODE_MIN_HEIGHT: 40,
  /** Extra height per doubling of fan-in. */
  NODE_HEIGHT_STEP: 8,
  NODE_MIN_WIDTH: 88,
  NODE_MAX_WIDTH: 280,
  HEADER_HEIGHT: 40,
  ROW_HEIGHT: 20,
  /** Space in a row before the label: the category swatch and its gap. */
  ROW_INSET: 14,
  PANEL_MIN_WIDTH: 200,
  PANEL_MAX_WIDTH: 360,
  PANEL_BOTTOM: 4,
} as const;

/**
 * Width follows the label so a long name doesn't read as an important file;
 * height follows fan-in. Room is kept for the longest count a lens can put on
 * the second line, so picking a category in the rail never moves anything.
 */
export function nodeSize(node: MapNode): { width: number; height: number } {
  const m = METRICS;
  if (node.kind === "folder") {
    const text = Math.max(
      node.label.length * advance(NODE_FONT),
      statsText(node, node.fileCount).length * advance(ROW_FONT),
    );
    const width = text + 2 * (m.PAD_X + m.BORDER);
    // Log scale: a folder thirty files lean on is clearly taller than one
    // three files do, without pushing everything else off the screen.
    const height = m.NODE_MIN_HEIGHT + m.NODE_HEIGHT_STEP * Math.log2(1 + node.fanIn);
    return { width: clamp(Math.ceil(width), m.NODE_MIN_WIDTH, m.NODE_MAX_WIDTH), height: Math.round(height) };
  }
  const header = Math.max(
    node.label.length * advance(NODE_FONT),
    statsText(node, node.fileCount).length * advance(ROW_FONT),
  );
  // Every page's rows and count line are measured, not just this page's, so
  // turning a page leaves the panel exactly where and how big it was.
  const pages = Array.from({ length: node.pages }, (_, page) => page);
  const rows = node.widestLabel * advance(ROW_FONT) + m.ROW_INSET;
  const more = node.pages > 1 ? Math.max(...pages.map((page) => moreLabel(node, page).length)) : 0;
  const width = Math.max(header, rows, more * advance(ROW_FONT) + m.ROW_INSET) + 2 * (m.PAD_X + m.BORDER);
  const rowCount = node.pages > 1 ? PANEL_ROWS : node.rows.length;
  return {
    width: clamp(Math.ceil(width), m.PANEL_MIN_WIDTH, m.PANEL_MAX_WIDTH),
    height: m.HEADER_HEIGHT + rowCount * m.ROW_HEIGHT + m.PANEL_BOTTOM,
  };
}

/**
 * The start of a node's second line, folded or open: its file count, or with
 * a lens on, how many of its files the lens holds. Here because its length
 * sets the node's width.
 */
export function folderStats(node: { fileCount: number }, matched: number | null): string {
  return matched === null ? `${node.fileCount} files` : `${matched} of ${node.fileCount} files`;
}

const count = new Intl.NumberFormat("en-US");

/**
 * A count of files importing something, and of files it imports, wherever
 * either is shown. The arrows point the way lines run on the map: in on the
 * left, out on the right.
 */
export function incomingLabel(n: number): string {
  return `←${count.format(n)}`;
}

export function outgoingLabel(n: number): string {
  return `${count.format(n)}→`;
}

/** The whole second line as drawn, with the folder's counts both ways after the files, for measuring. */
function statsText(node: { fileCount: number; fanIn: number; fanOut: number }, matched: number | null): string {
  return `${folderStats(node, matched)}  ${incomingLabel(node.fanIn)} ${outgoingLabel(node.fanOut)}`;
}

/**
 * The last row of a panel with more files than fit, on a given page: how many
 * aren't showing, and which ones a click shows next. Here for the same reason.
 */
export function moreLabel(node: Pick<PanelNode, "fileCount" | "pages">, page: number): string {
  const [start, end] = pageSpan(node.fileCount, page);
  const [nextStart, nextEnd] = pageSpan(node.fileCount, nextPage(node, page));
  return `${node.fileCount - (end - start)} more · show ${nextStart + 1}–${nextEnd}`;
}

export interface Placed {
  node: MapNode;
  /** Top-left corner, in canvas coordinates. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MapLayout {
  placed: Placed[];
  bounds: { x: number; y: number; width: number; height: number };
}

/**
 * The middle of what's selected, and how wide it is, in canvas coordinates: a
 * file's row, a folder's name. Null when nothing is, or when it's a file on a page of its
 * folder that isn't showing.
 */
export function selectedPoint({ placed }: MapLayout, selection: Selection): { x: number; y: number; width: number } | null {
  if (selection === null) return null;
  const m = METRICS;
  for (const { node, x, y, width, height } of placed) {
    if (selection.kind === "folder") {
      if (node.folder !== selection.folder) continue;
      return { x: x + width / 2, width, y: y + (node.kind === "panel" ? m.HEADER_HEIGHT : height) / 2 };
    }
    if (node.kind !== "panel") continue;
    const at = node.rows.findIndex((r) => r.path === selection.path);
    if (at !== -1) return { x: x + width / 2, width, y: y + m.HEADER_HEIGHT + (at + 0.5) * m.ROW_HEIGHT };
  }
  return null;
}

/** The most folders in one import cycle that share a column. */
const CYCLE_COLUMN = 5;

/**
 * Left to right, importers before what they import, so every line leaves a
 * node on its right and arrives on the left. Rows carry their handles on
 * those same sides.
 *
 * Every line is drawn, but not every line steers the layout. Folders in an
 * import cycle have no first or last, and left to itself dagre breaks the
 * cycle at an arbitrary edge and strings the members out into a chain far
 * wider than the screen. So members are ordered by net import flow, split into
 * columns of at most CYCLE_COLUMN, and only the real edges running forward
 * between those columns position them.
 */
export function layoutView(view: MapView): MapLayout {
  const g = new Graph<GraphLabel, NodeLabel, EdgeLabel>();
  g.setGraph({ rankdir: "LR", nodesep: 10, ranksep: 52, edgesep: 1, marginx: 0, marginy: 0 });
  g.setDefaultEdgeLabel(() => ({}));

  // Inserted in a fixed order: dagre breaks ties by insertion order. Named by
  // folder, not node id, because a panel's id changes with its page and
  // turning a page mustn't reorder the map.
  const nodes = [...view.nodes].sort((a, b) => compareStrings(a.folder, b.folder));
  for (const node of nodes) g.setNode(node.folder, nodeSize(node));
  const folders = new Map(nodes.map((n) => [n.id, n.folder]));
  const folderOf = (id: string) => {
    const folder = folders.get(id);
    if (folder === undefined) throw new Error(`An edge ends at ${id}, which isn't on the map`);
    return folder;
  };

  // One weighted pair per two nodes, however many rows the lines start from.
  const pairs = new Map<string, { source: string; target: string; files: number }>();
  for (const e of view.edges) {
    if (e.internal) continue;
    const source = folderOf(e.source.node);
    const target = folderOf(e.target.node);
    const key = JSON.stringify([source, target]);
    const pair = pairs.get(key) ?? { source, target, files: 0 };
    pair.files += e.files;
    pairs.set(key, pair);
  }
  const sorted = [...pairs].sort((a, b) => compareStrings(a[0], b[0])).map(([, pair]) => pair);
  const column = cycleColumns(
    nodes.map((n) => n.folder),
    sorted,
  );

  for (const { source, target } of sorted) {
    const from = column.get(source);
    const to = column.get(target);
    if (from === undefined || to === undefined || from.cycle !== to.cycle) g.setEdge(source, target);
    else if (to.column > from.column) g.setEdge(source, target, { minlen: to.column - from.column });
  }

  layout(g);

  const placed = nodes.map((node) => {
    const { x, y, width, height } = g.node(node.folder);
    if (x === undefined || y === undefined) throw new Error(`Layout gave ${node.folder} no position`);
    // dagre reports centres; the canvas positions by the top-left corner.
    return { node, x: x - width / 2, y: y - height / 2, width, height };
  });

  const left = Math.min(...placed.map((p) => p.x));
  const top = Math.min(...placed.map((p) => p.y));
  const right = Math.max(...placed.map((p) => p.x + p.width));
  const bottom = Math.max(...placed.map((p) => p.y + p.height));
  return { placed, bounds: { x: left, y: top, width: right - left, height: bottom - top } };
}

/**
 * For each node in an import cycle, which cycle and which column within it.
 * Nodes in no cycle are absent. A handful of nodes are on screen at once, so
 * cycles are found by plain reachability: two nodes share one when each
 * reaches the other.
 */
function cycleColumns(
  nodes: readonly string[],
  pairs: readonly { source: string; target: string; files: number }[],
): Map<string, { cycle: string; column: number }> {
  const out = new Map<string, string[]>();
  for (const { source, target } of pairs) out.set(source, [...(out.get(source) ?? []), target]);
  const reach = new Map(nodes.map((n) => [n, reachableFrom(n, out)]));
  const sharesCycle = (a: string, b: string) => Boolean(reach.get(a)?.has(b) && reach.get(b)?.has(a));

  const result = new Map<string, { cycle: string; column: number }>();
  for (const node of nodes) {
    if (result.has(node)) continue;
    const members = nodes.filter((n) => n === node || sharesCycle(node, n));
    if (members.length < 2) continue;

    // Net flow inside the cycle: what a member imports from the others less
    // what they import from it. Importers sit left, what they lean on right.
    const flow = new Map(members.map((m) => [m, 0]));
    for (const { source, target, files } of pairs) {
      if (!flow.has(source) || !flow.has(target)) continue;
      flow.set(source, (flow.get(source) ?? 0) + files);
      flow.set(target, (flow.get(target) ?? 0) - files);
    }
    const order = [...members].sort((a, b) => (flow.get(b) ?? 0) - (flow.get(a) ?? 0) || compareStrings(a, b));
    const perColumn = Math.ceil(members.length / Math.ceil(members.length / CYCLE_COLUMN));
    order.forEach((m, i) => result.set(m, { cycle: node, column: Math.floor(i / perColumn) }));
  }
  return result;
}

function reachableFrom(start: string, out: ReadonlyMap<string, readonly string[]>): Set<string> {
  const seen = new Set<string>();
  const stack = [...(out.get(start) ?? [])];
  for (let n = stack.pop(); n !== undefined; n = stack.pop()) {
    if (seen.has(n)) continue;
    seen.add(n);
    stack.push(...(out.get(n) ?? []));
  }
  return seen;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}
