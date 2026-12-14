import type { ReactNode } from "react";

// The landing page's drawings. They are drawn in the map's own shapes and
// colour tokens, so they follow the theme with it. Names are bars, never
// words: a drawing with a file name in it is a claim about somebody's code.

function Figure({ width, height, description, children }: {
  width: number;
  height: number;
  description: string;
  children: ReactNode;
}) {
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={description}
      fill="none"
      className="mx-auto h-auto w-full max-w-[600px]"
    >
      {children}
    </svg>
  );
}

type Point = readonly [x: number, y: number];

const WIRE = {
  rest: "stroke-wire",
  incoming: "stroke-incoming",
  outgoing: "stroke-outgoing",
} as const;

/** Leaves to the right and arrives from the left, with the same curve as the map's. */
function Wire({ from: [x1, y1], to: [x2, y2], tone = "rest" }: { from: Point; to: Point; tone?: keyof typeof WIRE }) {
  const middle = (x1 + x2) / 2;
  return (
    <path
      d={`M ${x1} ${y1} C ${middle} ${y1}, ${middle} ${y2}, ${x2} ${y2}`}
      strokeWidth={tone === "rest" ? 1 : 1.5}
      className={WIRE[tone]}
    />
  );
}

/** A name, at the length a name might be. */
function Bar({ x, y, width, quiet = false }: { x: number; y: number; width: number; quiet?: boolean }) {
  return <rect x={x} y={y - 2} width={width} height={4} rx={1} className={quiet ? "fill-wire" : "fill-ink-muted"} />;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const left = (box: Box): Point => [box.x, box.y + box.height / 2];
const right = (box: Box): Point => [box.x + box.width, box.y + box.height / 2];

function Folder({ box }: { box: Box }) {
  const middle = box.y + box.height / 2;
  return (
    <g>
      <rect {...box} rx={3} className="fill-panel stroke-line" />
      <Bar x={box.x + 10} y={middle - 6} width={box.width * 0.55} />
      <Bar x={box.x + 10} y={middle + 7} width={box.width * 0.35} quiet />
    </g>
  );
}

const SWATCH = {
  1: "fill-kind-1",
  2: "fill-kind-2",
  3: "fill-kind-3",
  4: "fill-kind-4",
  other: "fill-kind-other",
} as const;
type Kind = keyof typeof SWATCH;

function Swatch({ x, y, kind }: { x: number; y: number; kind: Kind }) {
  return <rect x={x} y={y - 3} width={6} height={6} rx={1} className={SWATCH[kind]} />;
}

const HERO = {
  importers: [
    { x: 1, y: 46, width: 112, height: 48 },
    { x: 1, y: 158, width: 112, height: 64 },
    { x: 1, y: 292, width: 112, height: 44 },
    { x: 1, y: 412, width: 112, height: 56 },
  ],
  top: { x: 216, y: 1, width: 168, height: 48 },
  panel: { x: 216, y: 106, width: 168, height: 224 },
  bottom: { x: 216, y: 396, width: 168, height: 76 },
  imported: [
    { x: 487, y: 58, width: 112, height: 56 },
    { x: 487, y: 184, width: 112, height: 44 },
    { x: 487, y: 290, width: 112, height: 88 },
    { x: 487, y: 448, width: 112, height: 40 },
  ],
} as const;

const ROWS: readonly { kind: Kind; name: number }[] = [
  { kind: 1, name: 78 },
  { kind: 1, name: 104 },
  { kind: 2, name: 62 },
  { kind: 3, name: 92 },
  { kind: 2, name: 112 },
  { kind: "other", name: 70 },
  { kind: 3, name: 54 },
  { kind: 4, name: 98 },
  { kind: "other", name: 82 },
];
const SELECTED = 3;
const ROW = 20;
const HEADER = 40;
const rowMiddle = (row: number) => HERO.panel.y + HEADER + row * ROW + ROW / 2;

/** The map with one folder open and one of its files selected. */
export function MapFigure() {
  const { importers, top, panel, bottom, imported } = HERO;
  const into = (row: number): Point => [panel.x, rowMiddle(row)];
  const outOf = (row: number): Point => [panel.x + panel.width, rowMiddle(row)];
  return (
    <Figure
      width={600}
      height={490}
      description="A map of folders joined by lines. One folder is open, a file in it is selected, and the lines into and out of that file are coloured."
    >
      <Wire from={right(importers[0])} to={left(top)} />
      <Wire from={right(importers[1])} to={left(top)} />
      <Wire from={right(importers[2])} to={left(bottom)} />
      <Wire from={right(importers[3])} to={left(bottom)} />
      <Wire from={right(importers[3])} to={into(7)} />
      <Wire from={right(top)} to={left(imported[0])} />
      <Wire from={right(top)} to={left(imported[1])} />
      <Wire from={outOf(7)} to={left(imported[2])} />
      <Wire from={right(bottom)} to={left(imported[2])} />
      <Wire from={right(bottom)} to={left(imported[3])} />
      {importers.slice(0, 3).map((box) => (
        <Wire key={box.y} from={right(box)} to={into(SELECTED)} tone="incoming" />
      ))}
      {imported.slice(0, 3).map((box) => (
        <Wire key={box.y} from={outOf(SELECTED)} to={left(box)} tone="outgoing" />
      ))}

      {[...importers, top, bottom, ...imported].map((box) => (
        <Folder key={`${box.x} ${box.y}`} box={box} />
      ))}

      <rect {...panel} rx={3} className="fill-panel stroke-line" />
      <Bar x={panel.x + 10} y={panel.y + 14} width={88} />
      <Bar x={panel.x + 10} y={panel.y + 27} width={56} quiet />
      <path d={`M ${panel.x} ${panel.y + HEADER} h ${panel.width}`} className="stroke-line" />
      <rect
        x={panel.x + 0.5}
        y={rowMiddle(SELECTED) - ROW / 2}
        width={panel.width - 1}
        height={ROW}
        className="fill-accent/15 stroke-accent"
      />
      {ROWS.map(({ kind, name }, row) => (
        <g key={row}>
          <Swatch x={panel.x + 10} y={rowMiddle(row)} kind={kind} />
          <Bar x={panel.x + 24} y={rowMiddle(row)} width={name} quiet={row !== SELECTED} />
        </g>
      ))}
    </Figure>
  );
}

const CHIP = { width: 88, height: 28 };
const chip = (column: number, y: number): Box => ({ x: 1 + column * 127.5, y, ...CHIP });

// Columns run the way imports do: two steps of importers, the file, two steps of imports.
const START = chip(2, 186);
const NEAR_IN = [chip(1, 76), chip(1, 186), chip(1, 296)];
const FAR_IN = [chip(0, 26), chip(0, 106), chip(0, 206), chip(0, 336)];
const NEAR_OUT = [chip(3, 126), chip(3, 246)];
const FAR_OUT = [chip(4, 66), chip(4, 176), chip(4, 296)];

function FileChip({ box, kind, name, selected = false }: { box: Box; kind: Kind; name: number; selected?: boolean }) {
  const middle = box.y + box.height / 2;
  return (
    <g>
      <rect {...box} rx={3} className={selected ? "fill-panel stroke-accent" : "fill-panel stroke-line"} />
      {selected && <rect {...box} rx={3} className="fill-accent/15" />}
      <Swatch x={box.x + 10} y={middle} kind={kind} />
      <Bar x={box.x + 24} y={middle} width={name} quiet={!selected} />
    </g>
  );
}

/** One file, with what reaches it and what it reaches, two imports out each way. */
export function ReachFigure() {
  return (
    <Figure
      width={600}
      height={390}
      description="One file in the middle. Two steps of files that import it are on the left, and two steps of files it imports are on the right."
    >
      <Wire from={right(FAR_IN[0])} to={left(NEAR_IN[0])} tone="incoming" />
      <Wire from={right(FAR_IN[1])} to={left(NEAR_IN[0])} tone="incoming" />
      <Wire from={right(FAR_IN[2])} to={left(NEAR_IN[1])} tone="incoming" />
      <Wire from={right(FAR_IN[3])} to={left(NEAR_IN[2])} tone="incoming" />
      {NEAR_IN.map((box) => (
        <Wire key={box.y} from={right(box)} to={left(START)} tone="incoming" />
      ))}
      {NEAR_OUT.map((box) => (
        <Wire key={box.y} from={right(START)} to={left(box)} tone="outgoing" />
      ))}
      <Wire from={right(NEAR_OUT[0])} to={left(FAR_OUT[0])} tone="outgoing" />
      <Wire from={right(NEAR_OUT[0])} to={left(FAR_OUT[1])} tone="outgoing" />
      <Wire from={right(NEAR_OUT[1])} to={left(FAR_OUT[2])} tone="outgoing" />

      <FileChip box={FAR_IN[0]} kind={1} name={44} />
      <FileChip box={FAR_IN[1]} kind={1} name={34} />
      <FileChip box={FAR_IN[2]} kind={2} name={50} />
      <FileChip box={FAR_IN[3]} kind={1} name={38} />
      <FileChip box={NEAR_IN[0]} kind={3} name={40} />
      <FileChip box={NEAR_IN[1]} kind={3} name={52} />
      <FileChip box={NEAR_IN[2]} kind={2} name={32} />
      <FileChip box={START} kind={3} name={46} selected />
      <FileChip box={NEAR_OUT[0]} kind="other" name={50} />
      <FileChip box={NEAR_OUT[1]} kind={4} name={36} />
      <FileChip box={FAR_OUT[0]} kind="other" name={32} />
      <FileChip box={FAR_OUT[1]} kind={4} name={48} />
      <FileChip box={FAR_OUT[2]} kind="other" name={42} />
    </Figure>
  );
}

const SOURCE: Box = { x: 1, y: 1, width: 250, height: 368 };
const LINE = 22;
const lineMiddle = (line: number) => SOURCE.y + 30 + line * LINE;

const IMPORTS = [148, 186, 120, 164];
/** Which import leads nowhere. */
const UNRESOLVED = 2;
/** The code under the imports: how far each line is indented and how long it is. */
const CODE: readonly (readonly [indent: number, width: number] | null)[] = [
  null,
  [0, 132],
  [16, 150],
  [16, 96],
  [32, 128],
  [32, 84],
  [16, 40],
  null,
  [16, 172],
  [16, 110],
  [0, 24],
];
const TARGETS: readonly { line: number; box: Box; kind: Kind; name: number }[] = [
  { line: 0, box: { x: 441, y: 12, width: 158, height: 36 }, kind: 2, name: 84 },
  { line: 1, box: { x: 441, y: 98, width: 158, height: 36 }, kind: 4, name: 106 },
  { line: 3, box: { x: 441, y: 268, width: 158, height: 36 }, kind: "other", name: 66 },
];

/** A file's import lines, each followed to a file, but for one that isn't. */
export function ResolveFigure() {
  const edge = SOURCE.x + SOURCE.width;
  return (
    <Figure
      width={600}
      height={370}
      description="A source file with four imports. Three are followed to files. The fourth stops short, with no file at its end."
    >
      {TARGETS.map(({ line, box }) => (
        <Wire key={line} from={[edge, lineMiddle(line)]} to={left(box)} tone="outgoing" />
      ))}
      <path
        d={`M ${edge} ${lineMiddle(UNRESOLVED)} C ${edge + 60} ${lineMiddle(UNRESOLVED)}, ${edge + 60} 136, ${edge + 118} 136`}
        strokeWidth={1.5}
        strokeDasharray="4 4"
        className="stroke-ink-muted"
      />
      <path d={`M ${edge + 124} 130 v 12`} strokeWidth={1.5} className="stroke-ink-muted" />

      <rect {...SOURCE} rx={3} className="fill-panel stroke-line" />
      {IMPORTS.map((width, line) => (
        <Bar key={line} x={SOURCE.x + 20} y={lineMiddle(line)} width={width} />
      ))}
      {CODE.map(
        (line, i) =>
          line !== null && (
            <Bar key={i} x={SOURCE.x + 20 + line[0]} y={lineMiddle(IMPORTS.length + i)} width={line[1]} quiet />
          ),
      )}
      {TARGETS.map(({ line, box, kind, name }) => (
        <FileChip key={line} box={box} kind={kind} name={name} />
      ))}
    </Figure>
  );
}
