import type { CSSProperties, ReactNode } from "react";
import { CHOICE, CHOICE_OFF, CHOICE_ON, OUTLINED, TRAY } from "@/components/button";
import { FanCount } from "@/components/map/fan-count";
import { Legend } from "@/components/map/legend";
import { categoryName, categoryOf, swatchClass } from "@/lib/map/categories";
import { folderStats, incomingLabel, layoutView, METRICS, outgoingLabel, type Placed } from "@/lib/map/layout";
import { tintClass } from "@/lib/map/tint";
import { buildView, groupIndex, lightUp, type EdgeTone, type Endpoint, type PanelNode } from "@/lib/map/view";
import { FRAMEWORK } from "./sample";
import { edges, files } from "./sample-graph";
import { around, fans, folding, roleOf, SELECTED, SELECTED_LINES } from "./sample-view";

// The app's map page, drawn by the app's own layout from the app's own stored
// result, with one folder open and one file selected. What's different is only
// who draws it: this is plain markup from the server, because nothing on it can
// be pressed and the landing page has no use for a canvas.

const OPEN = "src/services";

const view = buildView(files, edges, folding, fans, new Map([[OPEN, 0]]));
const { placed, bounds } = layoutView(view);
const lighting = lightUp(view, { kind: "file", path: SELECTED }, groupIndex(folding), null);
const { imports, importedBy } = around(SELECTED);

function boxOf(id: string): Placed {
  const box = placed.find((p) => p.node.id === id);
  if (box === undefined) throw new Error(`Nothing placed for ${id}`);
  return box;
}

/** The point on a node where a line meets it: a row's own edge, or the middle of a closed folder's. */
function meets({ node, row }: Endpoint, side: "left" | "right"): [x: number, y: number] {
  const box = boxOf(node);
  const x = side === "left" ? box.x : box.x + box.width;
  if (box.node.kind === "folder") return [x, box.y + box.height / 2];
  const index = box.node.rows.findIndex((r) => r.row === row);
  // The open folder fits on one page. One that didn't would need its count row drawn too.
  if (index === -1) throw new Error(`No row ${row} in ${box.node.folder}`);
  return [x, box.y + METRICS.BORDER + METRICS.HEADER_HEIGHT + (index + 0.5) * METRICS.ROW_HEIGHT];
}

/** The curves the app's canvas draws: out of the right of one thing and into the left of the next. */
function wire([sx, sy]: [number, number], [tx, ty]: [number, number]): string {
  const across = tx - sx;
  const reach = across >= 0 ? across / 2 : 6.25 * Math.sqrt(-across);
  return `M${sx} ${sy}C${sx + reach} ${sy} ${tx - reach} ${ty} ${tx} ${ty}`;
}

/** And the one between two rows of a folder, bowing out of its right edge. */
function loop([sx, sy]: [number, number], [tx, ty]: [number, number]): string {
  const bow = 10 + Math.min(40, Math.abs(ty - sy) * 0.25);
  return `M${sx} ${sy}C${sx + bow} ${sy} ${tx + bow} ${ty} ${tx} ${ty}`;
}

const STROKE: Record<EdgeTone, string> = {
  rest: "stroke-wire",
  into: "stroke-incoming",
  "out-of": "stroke-outgoing",
  within: "stroke-ink-muted",
  dim: "stroke-wire opacity-60",
};

const lines = view.edges
  .map((edge) => ({
    id: edge.id,
    tone: lighting.edge(edge.id),
    path: edge.internal
      ? loop(meets(edge.source, "right"), meets(edge.target, "right"))
      : wire(meets(edge.source, "right"), meets(edge.target, "left")),
  }))
  // The lit ones last, so they're drawn over the rest.
  .sort((a, b) => Number(a.tone !== "dim") - Number(b.tone !== "dim"));

const DIM = "opacity-80";

function Head({ node }: Pick<Placed, "node">) {
  return (
    <>
      <span className="truncate font-mono leading-4 font-medium" style={{ fontSize: METRICS.NODE_FONT }}>
        {node.label}
      </span>
      <span className="leading-4 text-ink/80 tabular-nums" style={{ fontSize: METRICS.ROW_FONT }}>
        {folderStats(node, null)}
        <span className="ml-1.5">
          {incomingLabel(node.fanIn)} {outgoingLabel(node.fanOut)}
        </span>
      </span>
    </>
  );
}

function Panel({ node }: { node: PanelNode }) {
  return (
    <>
      <div
        className={`flex flex-col justify-center ${tintClass(node.fanIn)} ${lighting.node(node.id) === "dim" ? DIM : ""}`}
        style={{ height: METRICS.HEADER_HEIGHT, paddingInline: METRICS.PAD_X }}
      >
        <Head node={node} />
      </div>
      {node.rows.map((row) => {
        const tone = lighting.endpoint({ node: node.id, row: row.row });
        const selected = tone === "selected";
        return (
          <div
            key={row.row}
            className={`flex items-center gap-2 font-mono ${selected ? "bg-accent text-on-accent" : ""} ${tone === "dim" ? DIM : ""}`}
            style={{ height: METRICS.ROW_HEIGHT, paddingInline: METRICS.PAD_X, fontSize: METRICS.ROW_FONT }}
          >
            <span
              className={`size-1.5 shrink-0 rounded-[1px] ${selected ? "bg-on-accent" : swatchClass(FRAMEWORK, row.category)}`}
            />
            <span className="truncate">{row.label}</span>
          </div>
        );
      })}
    </>
  );
}

// Where the map sits in the window: whole, a fifth smaller than life, wherever
// that fits. On anything narrower it's at its own size with the open folder in
// the middle, so the names stay readable on a phone.
const panel = placed.find((p) => p.node.kind === "panel");
if (panel === undefined) throw new Error(`${OPEN} isn't open`);
const POSITION = {
  width: bounds.width,
  height: bounds.height,
  "--middle": `${panel.x + panel.width / 2}px`,
  "--centre": `${panel.y + panel.height / 2}px`,
} as CSSProperties;

function SampleMap() {
  return (
    <div
      className="absolute top-[calc(50%-var(--centre))] left-[calc(50%-var(--middle))] origin-top-left lg:top-3 lg:left-1/2 lg:-translate-x-[40%] lg:scale-[0.8]"
      style={POSITION}
    >
      <svg width={bounds.width} height={bounds.height} fill="none" className="absolute inset-0 overflow-visible">
        {lines.map((line) => (
          <path key={line.id} d={line.path} className={STROKE[line.tone]} strokeWidth={line.tone === "dim" ? 0.75 : 1.75} />
        ))}
      </svg>
      {placed.map(({ node, x, y, width, height }) => {
        const at: CSSProperties = { left: x, top: y, width, height };
        return node.kind === "panel" ? (
          <div key={node.id} className="absolute overflow-hidden rounded-lg border border-ink/60 bg-panel" style={at}>
            <Panel node={node} />
          </div>
        ) : (
          <div
            key={node.id}
            className={`absolute flex flex-col justify-center rounded-lg border border-ink/15 ${tintClass(node.fanIn)} ${
              lighting.node(node.id) === "dim" ? DIM : ""
            }`}
            style={{ ...at, paddingInline: METRICS.PAD_X }}
          >
            <Head node={node} />
          </div>
        );
      })}
    </div>
  );
}

export function Swatch({ path }: { path: string }) {
  return <span className={`size-2 shrink-0 rounded-xs ${swatchClass(FRAMEWORK, categoryOf(roleOf(path)))}`} />;
}

/** A path as the app writes it: the folder quiet, the file's name not. */
export function Path({ path }: { path: string }) {
  const slash = path.lastIndexOf("/") + 1;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Swatch path={path} />
      <span className="flex min-w-0 font-mono text-[12px]">
        <span className="min-w-0 shrink-[1000] truncate text-ink-muted">{path.slice(0, slash)}</span>
        <span className="min-w-0 truncate">{path.slice(slash)}</span>
      </span>
    </span>
  );
}

function Neighbours({ title, way, paths }: { title: string; way: "in" | "out"; paths: readonly string[] }) {
  return (
    <div className="border-t border-line pb-2">
      <p className="flex h-10 items-center gap-2 px-4">
        <span className="font-medium">{title}</span>
        <FanCount way={way} n={paths.length} />
      </p>
      {paths.map((path) => (
        <div key={path} className="flex h-7 items-center px-4">
          <Path path={path} />
        </div>
      ))}
    </div>
  );
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <p className="flex h-7 items-center justify-between">
      <span className="text-ink-muted">{name}</span>
      {children}
    </p>
  );
}

function Details() {
  return (
    <div className="hidden border-l border-line bg-panel text-[13px] max-sm:block max-sm:border-l-0 max-sm:pb-2 xl:block">
      <div className="flex h-12 items-center border-b border-line px-4">
        <div className={`${TRAY} w-full`}>
          <span className={`${CHOICE} ${CHOICE_ON} flex-1`}>Details</span>
          <span className={`${CHOICE} ${CHOICE_OFF} flex-1`}>Ask</span>
        </div>
      </div>
      <p className="flex items-center gap-2 px-4 pt-3 pb-1 font-mono font-medium">
        <Swatch path={SELECTED} />
        {SELECTED}
      </p>
      <div className="flex h-9 gap-4 border-b border-line px-4 font-medium">
        <span className="-mb-px flex items-center border-b-2 border-accent">Structure</span>
        <span className="flex items-center text-ink-muted">Explanation</span>
      </div>
      <div className="px-4 py-2">
        <Fact name="Kind">{categoryName(categoryOf(roleOf(SELECTED)))}</Fact>
        <Fact name="Lines">{SELECTED_LINES}</Fact>
      </div>
      <div className="flex gap-2 px-4 pb-3">
        <span className={`${OUTLINED} flex-1`}>Blast radius</span>
        <span className={`${OUTLINED} flex-1`}>Dependency chain</span>
      </div>
      <Neighbours title="Imports" way="out" paths={imports} />
      <Neighbours title="Imported by" way="in" paths={importedBy} />
    </div>
  );
}

export function AppWindow() {
  return (
    <figure
      role="img"
      aria-label={`Clewvia's map of a repository: its folders as boxes, tinted by how many files import them, joined by their imports. ${SELECTED} is selected. Green lines run to it from the ${importedBy.length} files that import it, and amber lines from it to the ${imports.length} it imports.`}
      className="overflow-hidden rounded-2xl border border-line bg-panel shadow-window"
    >
      <div className="flex h-13 items-center gap-4 border-b border-line px-4">
        <span aria-hidden className="flex gap-1.5">
          {[0, 1, 2].map((i) => (
            <span key={i} className="size-2.5 rounded-full bg-ink/15" />
          ))}
        </span>
        <span className={`${TRAY} max-sm:hidden`}>
          <span className={`${CHOICE} ${CHOICE_ON}`}>Map</span>
          <span className={`${CHOICE} ${CHOICE_OFF}`}>Routes</span>
        </span>
        <span className="ml-auto text-[13px] text-ink-muted tabular-nums">
          {files.length} files, {edges.length} imports
        </span>
      </div>
      <div className="grid h-96 max-sm:h-auto lg:h-[31rem] xl:grid-cols-[minmax(0,1fr)_288px]">
        {/* A phone has no room for the map at a size anyone can read, so it shows the file instead. */}
        <div className="relative overflow-hidden bg-canvas max-sm:hidden">
          <SampleMap />
          <Legend />
        </div>
        <Details />
      </div>
    </figure>
  );
}
