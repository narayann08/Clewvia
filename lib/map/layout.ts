import { Graph, layout, type EdgeLabel, type GraphLabel, type NodeLabel } from "@dagrejs/dagre";
import { compareStrings } from "./fold";
import type { MapNode, MapView } from "./view";

// Where everything sits. Sizes are computed here rather than measured from
// the DOM, so the layout is a pure function of the view and the same view
// always draws the same picture.

// Labels are monospace, so a label's width is its length times one advance.
// Geist Mono's advance is 0.6em.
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

/** Width follows the label so a long name doesn't read as an important file; height follows fan-in. */
export function nodeSize(node: MapNode): { width: number; height: number } {
  const m = METRICS;
  if (node.kind === "folder") {
    const width = node.label.length * advance(NODE_FONT) + 2 * (m.PAD_X + m.BORDER);
    // Log scale: a folder thirty files lean on is clearly taller than one
    // three files do, without pushing everything else off the screen.
    const height = m.NODE_MIN_HEIGHT + m.NODE_HEIGHT_STEP * Math.log2(1 + node.fanIn);
    return { width: clamp(Math.ceil(width), m.NODE_MIN_WIDTH, m.NODE_MAX_WIDTH), height: Math.round(height) };
  }
  const header = Math.max(node.label.length * advance(NODE_FONT), panelStats(node).length * advance(ROW_FONT));
  const rows = Math.max(0, ...node.rows.map((r) => r.label.length * advance(ROW_FONT) + m.ROW_INSET));
  const width = Math.max(header, rows) + 2 * (m.PAD_X + m.BORDER);
  const rowCount = node.rows.length + (node.hidden > 0 ? 1 : 0);
  return {
    width: clamp(Math.ceil(width), m.PANEL_MIN_WIDTH, m.PANEL_MAX_WIDTH),
    height: m.HEADER_HEIGHT + rowCount * m.ROW_HEIGHT + m.PANEL_BOTTOM,
  };
}

/** The panel header's second line. Here because its length sets the panel's width. */
export function panelStats(node: { fileCount: number; fanIn: number; fanOut: number }): string {
  return `${node.fileCount} files · fan-in ${node.fanIn} · fan-out ${node.fanOut}`;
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

  // Inserted in a fixed order: dagre breaks ties by insertion order.
  const nodes = [...view.nodes].sort((a, b) => compareStrings(a.id, b.id));
  for (const node of nodes) g.setNode(node.id, nodeSize(node));

  // One weighted pair per two nodes, however many rows the lines start from.
  const pairs = new Map<string, { source: string; target: string; files: number }>();
  for (const e of view.edges) {
    if (e.internal) continue;
    const key = JSON.stringify([e.source.node, e.target.node]);
    const pair = pairs.get(key) ?? { source: e.source.node, target: e.target.node, files: 0 };
    pair.files += e.files;
    pairs.set(key, pair);
  }
  const sorted = [...pairs].sort((a, b) => compareStrings(a[0], b[0])).map(([, pair]) => pair);
  const column = cycleColumns(
    nodes.map((n) => n.id),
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
    const { x, y, width, height } = g.node(node.id);
    if (x === undefined || y === undefined) throw new Error(`Layout gave ${node.id} no position`);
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
