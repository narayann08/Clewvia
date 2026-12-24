import type { CSSProperties } from "react";
import { categoryName, categoryOf, swatchClass } from "@/lib/map/categories";
import { shortestUniqueLabels } from "@/lib/map/labels";
import { incomingLabel, outgoingLabel } from "@/lib/map/layout";
import { reachOfChanges } from "@/lib/map/pull-request";
import { reach } from "@/lib/map/reach";
import { CHOICE, CHOICE_OFF, CHOICE_ON, TRAY } from "@/components/ui/button";
import { ASKED, EXPLAINED } from "./answers";
import { Path, Swatch } from "./app-window";
import { EVALS, MACHINE, PARSED } from "./numbers";
import { PULL_REQUEST } from "./pull-request";
import { FRAMEWORK } from "./sample";
import { files } from "./sample-graph";
import { around, folding, neighbours, roleOf, SELECTED } from "./sample-view";

// The landing page's smaller drawings, in the map's own shapes and colour
// tokens, so they follow the theme with it. The maps are computed from the same
// stored result as the hero, Ask and Explain show what the app really answered
// about it (answers.ts), and the resolving one is code anyone can paste.

/** When a part of a drawing shows, counted in turns after it's first seen. */
const after = (turn: number) => ({ "--turn": turn }) as CSSProperties;

/** A curve across a gap of any width: the svg stretches sideways and the line keeps its weight. */
function Strands({
  height,
  lines,
  turn = 0,
}: {
  height: number;
  lines: { from: number; to: number; tone: string }[];
  turn?: number;
}) {
  return (
    <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" fill="none" className="wipe w-full overflow-visible" style={{ height, ...after(turn) }}>
      {lines.map(({ from, to, tone }) => (
        <path
          key={`${from} ${to} ${tone}`}
          d={`M0 ${from}C50 ${from} 50 ${to} 100 ${to}`}
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
          className={tone}
        />
      ))}
    </svg>
  );
}

/** The files a given number of imports from the start, one way or the other. */
function ring(direction: "dependents" | "dependencies", steps: number): string[] {
  return reach(neighbours, SELECTED, direction)
    .filter((file) => file.steps === steps)
    .map((file) => file.path);
}

// Read left to right, the way the map runs: what imports the file, the file,
// what it imports.
const RINGS = [
  { name: "Two imports away", tone: "stroke-incoming", paths: ring("dependents", 2) },
  { name: "One import away", tone: "stroke-incoming", paths: ring("dependents", 1) },
  { name: "The file", tone: "", paths: [SELECTED] },
  { name: "One import away", tone: "stroke-outgoing", paths: ring("dependencies", 1) },
  { name: "Two imports away", tone: "stroke-outgoing", paths: ring("dependencies", 2) },
] as const;

const labels = shortestUniqueLabels(RINGS.flatMap((r) => r.paths));
const labelOf = (path: string) => labels.get(path) ?? path;

const PITCH = 44;
const BOX = 32;
const HEIGHT = Math.max(...RINGS.map((r) => r.paths.length)) * PITCH;
/** The middle of one name in a column, the column centred on the tallest. */
const centre = (count: number, index: number) => HEIGHT / 2 + (index - (count - 1) / 2) * PITCH;

/** The imports between one column and the next. A file's imports within its own column aren't drawn. */
function between(left: (typeof RINGS)[number], right: (typeof RINGS)[number]) {
  return left.paths.flatMap((source, i) =>
    right.paths.flatMap((target, j) =>
      neighbours.get(source)?.imports.includes(target)
        ? [{ from: centre(left.paths.length, i), to: centre(right.paths.length, j), tone: left.tone || right.tone }]
        : [],
    ),
  );
}

/** One file of the hero's repository, with everything up to two imports from it either way. */
export function ReachFigure() {
  return (
    <figure aria-label={`Everything up to two imports from ${SELECTED}, either way`}>
      {/* Across, where five columns of names fit. */}
      <div
        className="hidden lg:grid"
        style={{ gridTemplateColumns: `160px${" minmax(0,1fr) 160px".repeat(RINGS.length - 1)}` }}
      >
        <p className="col-span-4 pb-1 font-medium text-incoming">Blast radius</p>
        {/* Over the first column it covers, as the other is. */}
        <p className="col-span-3 col-start-7 pb-1 font-medium text-outgoing">Dependency chain</p>
        {RINGS.map((r, i) => {
          const next = RINGS[i + 1];
          return [
            <div key={`names ${i}`} className="step" style={after(Math.abs(i - 2) * 2)}>
              <p className="pb-2 text-[13px] text-ink-muted">{r.name}</p>
              <ul className="relative" style={{ height: HEIGHT }}>
                {r.paths.map((path, j) => (
                  <li
                    key={path}
                    title={path}
                    className={`absolute inset-x-0 flex items-center rounded-lg px-3 font-mono text-[12px] ${
                      path === SELECTED ? "bg-accent text-on-accent" : "border border-line bg-panel"
                    }`}
                    style={{ top: centre(r.paths.length, j) - BOX / 2, height: BOX }}
                  >
                    <span className="truncate">{labelOf(path)}</span>
                  </li>
                ))}
              </ul>
            </div>,
            next !== undefined && (
              <div key={`lines ${i}`} aria-hidden className="self-end">
                <Strands height={HEIGHT} lines={between(r, next)} turn={Math.abs(i - 1.5) * 2} />
              </div>
            ),
          ];
        })}
      </div>

      {/* Down, where they don't: the same five groups in the same order. */}
      <ol className="space-y-4 lg:hidden">
        {RINGS.map((r, i) => (
          <li
            key={i}
            className={`border-l-2 pl-4 ${i < 2 ? "border-incoming" : i === 2 ? "border-accent" : "border-outgoing"}`}
          >
            <p className="pb-1 text-sm text-ink-muted">
              {i === 2 ? r.name : `${i < 2 ? "Blast radius" : "Dependency chain"}, ${r.name.toLowerCase()}`}
            </p>
            <ul className="space-y-1 font-mono text-[13px]">
              {r.paths.map((path) => (
                <li key={path} className="wrap-anywhere">
                  {labelOf(path)}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </figure>
  );
}

const INSET = "rounded-xl border border-line bg-canvas text-[13px] leading-5";

/** Text the model wrote, with the paths it put in backticks set the way the app links them. */
function Written({ text }: { text: string }) {
  return text.split("`").map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} className="font-mono text-[12px] text-accent underline decoration-line underline-offset-2">
        {/* A long path may break after a slash, never inside a name. */}
        {part.split("/").map((piece, j) => (
          <span key={j}>
            {j > 0 && (
              <>
                /<wbr />
              </>
            )}
            {piece}
          </span>
        ))}
      </span>
    ) : (
      part
    ),
  );
}

/** The top of the details pane, with one of its two tabs on. */
function PaneTop({ on }: { on: "Details" | "Ask" }) {
  return (
    <div className="flex h-12 items-center border-b border-line px-4">
      <div className={`${TRAY} w-full`}>
        {(["Details", "Ask"] as const).map((tab) => (
          <span key={tab} className={`${CHOICE} ${tab === on ? CHOICE_ON : CHOICE_OFF} flex-1`}>
            {tab}
          </span>
        ))}
      </div>
    </div>
  );
}

const PANE = "overflow-hidden rounded-2xl border border-line bg-panel text-[13px] leading-5 shadow-window";

/** The details pane on one file's Explanation tab: what the model was handed, then what it wrote. */
export function ExplainPanel() {
  const { imports, importedBy } = around(EXPLAINED.path);
  const given = [
    { name: "Its source", note: `${EXPLAINED.lines} lines`, tone: "text-ink-muted" },
    { name: "What it imports", note: outgoingLabel(imports.length), tone: "text-outgoing" },
    { name: "What imports it", note: incomingLabel(importedBy.length), tone: "text-incoming" },
  ];
  return (
    <figure className={PANE} aria-label={`The explanation written for ${EXPLAINED.path}`}>
      <PaneTop on="Details" />
      <p className="flex items-center gap-2 px-4 pt-3 pb-1 font-mono font-medium">
        <Swatch path={EXPLAINED.path} />
        {EXPLAINED.path}
      </p>
      <div className="flex h-9 gap-4 border-b border-line px-4 font-medium">
        <span className="flex items-center text-ink-muted">Structure</span>
        <span className="-mb-px flex items-center border-b-2 border-accent">Explanation</span>
      </div>
      <dl className="step grid grid-cols-3 border-b border-line" style={after(0)}>
        {given.map(({ name, note, tone }) => (
          <div key={name} className="flex flex-col justify-between border-line px-4 py-3 not-last:border-r max-sm:px-3">
            <dt className="text-[12px] leading-4 text-ink-muted">{name}</dt>
            <dd className={`tabular-nums ${tone}`}>{note}</dd>
          </div>
        ))}
      </dl>
      <div className="space-y-3 px-4 py-4">
        {EXPLAINED.body.map((paragraph, i) => (
          <p key={i} className="step" style={after(1 + i)}>
            <Written text={paragraph} />
          </p>
        ))}
      </div>
    </figure>
  );
}

/** The Ask tab with one finished exchange: the question, the lookup it led to, and the answer. */
export function AskPanel() {
  return (
    <figure className={PANE} aria-label={`Ask, answering: ${ASKED.question}`}>
      <PaneTop on="Ask" />
      <div className="px-4 py-4">
        <p className="font-medium">{ASKED.question}</p>
        <ol className="step mt-2 border-l border-line pl-3 text-[12px] leading-4 text-ink-muted" style={after(1)}>
          <li>
            Searched paths for <span className="font-mono">{ASKED.searched}</span>
            <span className="text-ink">: {ASKED.found} files</span>
          </li>
        </ol>
        <div className="step pt-3" style={after(2)}>
          <p>
            <Written text={ASKED.lead} />
          </p>
          <ul className="list-disc space-y-1 pt-2 pl-5 marker:text-ink-muted">
            {ASKED.files.map(({ path, note }, i) => (
              <li key={path} className="step" style={after(3 + i / 2)}>
                <Written text={`\`${path}\``} /> <span className="text-ink-muted">({note})</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="border-t border-line px-4 py-3">
        <p className="pb-2 text-[12px] leading-4 text-ink-muted">Nothing selected on the map.</p>
        <p className="rounded-lg border border-line bg-canvas px-3 py-2 text-ink-muted">Where is authentication handled?</p>
      </div>
    </figure>
  );
}

// One of each thing the parser reads. The last has no file to point at until
// it runs, and the reason is the one the parser gives for it.
const SOURCE = [
  { code: 'import { router } from "./routes"', file: "routes/index.ts" },
  { code: 'export * from "./errors"', file: "errors.ts" },
  { code: 'const db = require("./db")', file: "db.ts" },
  { code: "await import(`./locales/${lang}`)", file: null },
] as const;
const REASON = "The module specifier isn't a literal string";

const ROW = 32;
const FILE_PITCH = 56;
const CODE_TOP = 52;
const RESOLVE_HEIGHT = 232;
const codeY = (i: number) => CODE_TOP + ROW / 2 + i * ROW;
const fileY = (i: number) => 24 + i * FILE_PITCH;

/** Four imports: three tied to the file they name, and one left as a loose end. */
export function ResolveFigure() {
  return (
    <figure>
      <figcaption className="pb-4 font-mono text-[12px] text-ink-muted sm:pb-2">src/app.ts</figcaption>

      <div
        className="hidden grid-cols-[auto_minmax(40px,1fr)_auto] sm:grid"
        style={{ height: RESOLVE_HEIGHT }}
        role="img"
        aria-label={`Four imports in src/app.ts. ${SOURCE.flatMap((s) => (s.file === null ? [] : [`${s.code} runs to ${s.file}.`])).join(" ")} ${SOURCE[3].code} stops short. ${REASON}.`}
      >
        <ul style={{ paddingTop: CODE_TOP }}>
          {SOURCE.map(({ code, file }) => (
            <li
              key={code}
              className={`flex items-center pr-2 font-mono text-[12px] whitespace-pre ${file === null ? "text-ink-muted" : ""}`}
              style={{ height: ROW }}
            >
              {code}
            </li>
          ))}
        </ul>
        <div className="relative">
          <Strands
            height={RESOLVE_HEIGHT}
            lines={SOURCE.flatMap(({ file }, i) =>
              file === null ? [] : [{ from: codeY(i), to: fileY(i), tone: "stroke-ink-muted" }],
            )}
          />
          {/* The loose end: it sets off like the others and stops. */}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            fill="none"
            className="absolute left-0 w-1/2 overflow-visible"
            style={{ top: codeY(3), height: fileY(3) - codeY(3) }}
          >
            <path
              d="M0 0C60 0 40 100 100 100"
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
              className="stroke-ink-muted"
            />
          </svg>
          <span
            className="absolute left-1/2 size-2 -translate-y-1/2 rounded-full border-[1.5px] border-ink-muted"
            style={{ top: fileY(3) }}
          />
        </div>
        <ul className="relative w-36">
          {SOURCE.map(({ code, file }, i) =>
            file === null ? (
              <li key={code} className="absolute inset-x-0 -translate-y-2.5 text-[13px] leading-5" style={{ top: fileY(i) }}>
                {REASON}
              </li>
            ) : (
              <li
                key={code}
                className="absolute inset-x-0 flex items-center rounded-lg border border-line bg-panel px-3 font-mono text-[12px]"
                style={{ top: fileY(i) - BOX / 2, height: BOX }}
              >
                {file}
              </li>
            ),
          )}
        </ul>
      </div>

      {/* On a phone, each import with where it went underneath. */}
      <ul className="space-y-4 text-[13px] sm:hidden">
        {SOURCE.map(({ code, file }) => (
          <li key={code}>
            <p className="font-mono text-[12px] wrap-anywhere">{code}</p>
            <p className="pt-1 text-ink-muted">
              {file === null ? `Not followed. ${REASON}` : <>Runs to <span className="font-mono text-[12px]">{file}</span></>}
            </p>
          </li>
        ))}
      </ul>
    </figure>
  );
}

const MOST = 6;
const DEPENDED = files
  .map((f) => ({ path: f.path, by: around(f.path).importedBy.length }))
  .sort((a, b) => b.by - a.by || a.path.localeCompare(b.path))
  .slice(0, MOST);
const TOP = DEPENDED[0]?.by ?? 1;

/** The list the details pane opens on, with each count drawn as a length. */
export function DependedFigure() {
  return (
    <figure className={INSET}>
      <figcaption className="flex justify-between border-b border-line px-4 py-3">
        <span className="font-medium">Most depended on</span>
        <span className="text-ink-muted">imported by</span>
      </figcaption>
      <ol className="px-4 py-2">
        {DEPENDED.map(({ path, by }, i) => (
          <li key={path} className="grid grid-cols-[minmax(0,1fr)_56px_32px] items-center gap-3 py-1">
            <Path path={path} />
            <span aria-hidden className="wipe block" style={after(i)}>
              <span className="block h-1.5 rounded-full bg-incoming" style={{ width: `${(by / TOP) * 100}%` }} />
            </span>
            <span className="text-right tabular-nums text-incoming">{incomingLabel(by)}</span>
          </li>
        ))}
      </ol>
    </figure>
  );
}

const KINDS = [...Map.groupBy(files, (f) => categoryOf(f.role))]
  .map(([category, group]) => ({ category, count: group.length }))
  .sort((a, b) => b.count - a.count);
const LIT = categoryOf(roleOf(SELECTED));
/** The folders that light when that kind is picked, and how much of each. */
const HOLDING = folding.groups.flatMap((group) => {
  const lit = group.files.filter((path) => categoryOf(roleOf(path)) === LIT).length;
  return lit === 0 ? [] : [{ folder: group.folder, lit, of: group.files.length }];
});

/** The rail beside the map with one kind picked, and where that kind lives. */
export function KindsFigure() {
  return (
    <figure className={`${INSET} grid sm:grid-cols-2`}>
      <ul className="border-line p-2 max-sm:border-b sm:border-r">
        {KINDS.map(({ category, count }) => (
          <li
            key={category}
            className={`flex h-7 items-center gap-2 rounded-md px-2 ${category === LIT ? "bg-accent/15" : ""}`}
          >
            <span className={`size-2 rounded-xs ${swatchClass(FRAMEWORK, category)}`} />
            <span className="flex-1 truncate">{categoryName(category)}</span>
            <span className="tabular-nums text-ink-muted">{count}</span>
          </li>
        ))}
      </ul>
      <ul className="content-center space-y-2 p-4">
        {HOLDING.map(({ folder, lit, of }, i) => (
          <li key={folder} className="step rounded-lg border border-ink/40 bg-panel px-3 py-2" style={after(i)}>
            <p className="truncate font-mono text-[12px] font-medium">{folder}/</p>
            <p className="tabular-nums text-ink-muted">
              {lit} of {of} files
            </p>
          </li>
        ))}
      </ul>
    </figure>
  );
}

// A pull request, laid out the way the map runs: what imports the files it
// changes on the left, the changed files on the right. Worked out by the app's
// own reachOfChanges, over the same sample as everything else here.
const CHANGED = PULL_REQUEST.changes.map((c) => c.path);
const REACHED = reachOfChanges(neighbours, CHANGED);
const atSteps = (steps: number) => REACHED.filter((r) => r.steps === steps).map((r) => r.path);
const PR_COLUMNS = [
  { name: "Two imports away", paths: atSteps(2) },
  { name: "One import away", paths: atSteps(1) },
  { name: "Changed", paths: CHANGED },
];
const prLabels = shortestUniqueLabels(PR_COLUMNS.flatMap((c) => c.paths));
const PR_HEIGHT = Math.max(...PR_COLUMNS.map((c) => c.paths.length)) * PITCH;
const prCentre = (count: number, index: number) => PR_HEIGHT / 2 + (index - (count - 1) / 2) * PITCH;

/** The imports from one column into the next. */
function imports(left: readonly string[], right: readonly string[]) {
  return left.flatMap((source, i) =>
    right.flatMap((target, j) =>
      neighbours.get(source)?.imports.includes(target)
        ? [{ from: prCentre(left.length, i), to: prCentre(right.length, j), tone: "stroke-incoming" }]
        : [],
    ),
  );
}

/** The details pane with a pull request shown: its files, then everything they reach. */
export function PullRequestFigure() {
  return (
    <figure
      className={`${INSET} grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_320px]`}
      aria-label={`Pull request #${PULL_REQUEST.number} changes ${CHANGED.length} files. ${REACHED.length} files import them, up to two imports away.`}
    >
      <div
        aria-hidden
        // Centred as one block in the height the list beside it sets, so each
        // column of lines stays level with the names it joins.
        className="hidden content-center p-6 lg:grid"
        style={{ gridTemplateColumns: "180px minmax(0,1fr) 180px minmax(0,1fr) 180px" }}
      >
        {PR_COLUMNS.map((column, i) => {
          const next = PR_COLUMNS[i + 1];
          return [
            <div key={`names ${i}`} className="step self-start" style={after((PR_COLUMNS.length - 1 - i) * 2)}>
              <p className="pb-2 text-[13px] text-ink-muted">{column.name}</p>
              <ul className="relative" style={{ height: PR_HEIGHT }}>
                {column.paths.map((path, j) => (
                  <li
                    key={path}
                    title={path}
                    className={`absolute inset-x-0 flex items-center rounded-lg px-3 font-mono text-[12px] ${
                      next === undefined ? "bg-accent text-on-accent" : "border border-line bg-panel"
                    }`}
                    style={{ top: prCentre(column.paths.length, j) - BOX / 2, height: BOX }}
                  >
                    <span className="truncate">{prLabels.get(path) ?? path}</span>
                  </li>
                ))}
              </ul>
            </div>,
            next !== undefined && (
              <div key={`lines ${i}`} className="self-end">
                <Strands height={PR_HEIGHT} lines={imports(column.paths, next.paths)} turn={(PR_COLUMNS.length - 2 - i) * 2 + 1} />
              </div>
            ),
          ];
        })}
      </div>

      <div className="border-line bg-panel max-lg:rounded-xl lg:rounded-r-xl lg:border-l">
        <div className="border-b border-line px-4 py-3">
          <p className="font-medium">
            <span className="font-mono text-accent">#{PULL_REQUEST.number}</span>
          </p>
          <p className="pt-1 text-[12px] leading-4 text-ink-muted">
            {PULL_REQUEST.state}. Based on <span className="font-mono">{PULL_REQUEST.baseSha.slice(0, 7)}</span>, the
            commit the map was read from.
          </p>
        </div>
        <p className="flex h-10 items-center gap-2 px-4 font-medium">
          Changed files <span className="font-normal text-ink-muted tabular-nums">{CHANGED.length}</span>
        </p>
        <ul className="pb-2">
          {PULL_REQUEST.changes.map((change) => (
            <li key={change.path} className="flex h-7 items-center gap-2 px-4">
              <Path path={change.path} />
              <span className="ml-auto text-ink-muted">{change.status}</span>
            </li>
          ))}
        </ul>
        <p className="flex h-10 items-center gap-2 border-t border-line px-4 font-medium">
          Files importing the changed ones <span className="font-normal text-ink-muted tabular-nums">{REACHED.length}</span>
          <span className="ml-auto text-[12px] font-normal text-ink-muted">steps</span>
        </p>
        <ul className="pb-3">
          {REACHED.map(({ path, steps }) => (
            <li key={path} className="flex h-7 items-center gap-2 px-4">
              <Path path={path} />
              <span className="ml-auto text-incoming tabular-nums">{steps}</span>
            </li>
          ))}
        </ul>
      </div>
    </figure>
  );
}

const count = new Intl.NumberFormat("en-US");
const seconds = (s: number) => `${s.toFixed(2)} s`;

/** The README's parsing table: what the parser found in each pinned repository, and how long it took. */
export function ParsedFigure() {
  return (
    <figure className={INSET}>
      <table className="w-full text-left">
        <thead className="text-[12px] text-ink-muted">
          <tr className="border-b border-line">
            <th className="px-4 py-3 font-normal">Repository</th>
            <th className="px-4 py-3 font-normal max-md:hidden">Framework</th>
            <th className="px-4 py-3 text-right font-normal">Files</th>
            <th className="px-4 py-3 font-normal max-sm:hidden">Imports followed</th>
            <th className="px-4 py-3 text-right font-normal">Median</th>
          </tr>
        </thead>
        <tbody>
          {PARSED.map((row, i) => (
            <tr key={row.repository} className="border-line not-last:border-b">
              <td className="px-4 py-2.5 font-mono text-[12px] md:w-[38%] md:max-w-0">
                <span className="block wrap-break-word md:truncate" title={row.repository}>
                  {row.repository.split("/")[0]}/<wbr />
                  {row.repository.split("/")[1]}
                </span>
              </td>
              <td className="px-4 py-2.5 text-ink-muted max-md:hidden">{row.adapter}</td>
              <td className="px-4 py-2.5 text-right tabular-nums">{count.format(row.files)}</td>
              <td className="px-4 py-2.5 max-sm:hidden">
                <span className="flex items-center gap-3">
                  <span aria-hidden className="wipe block h-1.5 w-24 shrink-0 rounded-full bg-line" style={after(i / 2)}>
                    <span className="block h-full rounded-full bg-accent" style={{ width: `${(row.followed / row.inside) * 100}%` }} />
                  </span>
                  <span className="tabular-nums whitespace-nowrap">
                    {count.format(row.followed)} <span className="text-ink-muted">of {count.format(row.inside)}</span>
                  </span>
                </span>
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{seconds(row.seconds)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <figcaption className="border-t border-line px-4 py-3 text-[12px] leading-4 text-ink-muted">
        Each time is the median of 5 parses on {MACHINE}, and covers reading the files, not downloading them. An import
        not followed is one the map leaves out and counts, with its reason.
      </figcaption>
    </figure>
  );
}

/** The evals that finished, one line each. */
export function EvalsFigure() {
  return (
    <figure className={INSET}>
      <dl>
        {EVALS.map((e) => (
          <div key={e.name} className="border-line px-4 py-3 not-last:border-b">
            <dt className="text-[12px] text-ink-muted">{e.name}</dt>
            <dd className="pt-1 leading-5">
              <span className="font-medium tabular-nums">{e.result}</span> <span className="text-ink-muted">{e.note}</span>
            </dd>
          </div>
        ))}
      </dl>
    </figure>
  );
}
// The hand-off, on one real file: what the parser found for it, and what the
// model wrote when it was handed that. The files the model names are the ones
// the parser listed, because those are the only ones it was given.
const HANDED = around(EXPLAINED.path);

/** What the parser found for the explained file: no model involved. */
export function ParserFound() {
  return (
    <figure className={`${INSET} p-4`} aria-label={`What the parser found for ${EXPLAINED.path}`}>
      <p className="flex items-center gap-2 font-mono text-[12px] font-medium">
        <Swatch path={EXPLAINED.path} />
        {EXPLAINED.path}
      </p>
      <dl className="mt-3 grid grid-cols-3 border-y border-line py-2">
        {[
          { name: "Lines", value: String(EXPLAINED.lines), tone: "" },
          { name: "Imports", value: outgoingLabel(HANDED.imports.length), tone: "text-outgoing" },
          { name: "Imported by", value: incomingLabel(HANDED.importedBy.length), tone: "text-incoming" },
        ].map(({ name, value, tone }) => (
          <div key={name}>
            <dt className="text-[12px] text-ink-muted">{name}</dt>
            <dd className={`tabular-nums ${tone}`}>{value}</dd>
          </div>
        ))}
      </dl>
      <ul className="pt-2">
        {HANDED.importedBy.map((path, i) => (
          <li key={path} className="step flex h-7 items-center gap-2" style={after(i)}>
            <span aria-hidden className="h-px w-3 shrink-0 bg-incoming" />
            <Path path={path} />
          </li>
        ))}
      </ul>
    </figure>
  );
}

/** The paragraph the model wrote about those neighbours, as the app stored it. */
export function ModelWrote() {
  const paragraph = EXPLAINED.body.find((p) => HANDED.importedBy.every((path) => p.includes(`\`${path}\``)));
  if (paragraph === undefined) throw new Error(`No paragraph of ${EXPLAINED.path}'s explanation names its importers`);
  return (
    <figure className={`${INSET} p-4`} aria-label={`From the explanation written for ${EXPLAINED.path}`}>
      <p className="step" style={after(1)}>
        <Written text={paragraph} />
      </p>
      <figcaption className="mt-3 border-t border-line pt-2 text-[12px] leading-4 text-ink-muted">
        From the explanation of <span className="font-mono">{EXPLAINED.path}</span>. Each path in it was on the list it
        was handed.
      </figcaption>
    </figure>
  );
}