"use client";

import { EXTRACTS_ROUTES, type Framework } from "@/parser/adapters/taxonomy";
import type { Route, RouteGap } from "@/parser/contract";

export interface RouteTableProps {
  adapter: Framework;
  /** In the parser's order: by pattern, then method. */
  routes: readonly Route[];
  /** Routes declared in the code that aren't in the table, each with why. */
  gaps: readonly RouteGap[];
  /** The file selected on the map, whose rows are marked. */
  selected: string | null;
  select(path: string): void;
  /** The swatch class for a file's category. */
  swatch(path: string): string;
}

// Fixed, so the server's render and the browser's agree whatever the locale.
const count = new Intl.NumberFormat("en-US");

// Method, then pattern, then where it's declared. Wide enough for OPTIONS, and
// in rem, so the headings line up with rows set in another face.
const COLUMNS = "grid grid-cols-[4rem_minmax(0,1fr)_minmax(0,0.8fr)] items-center gap-4 px-5";

// Every route the adapter read exactly, as a table, and under it every one it
// left out and why. A row opens the file that declares it: the pane shows it,
// and the table stays where it is, so routes can be checked one after another.
export function RouteTable({ adapter, routes, gaps, selected, select, swatch }: RouteTableProps) {
  return (
    <div className="text-[13px]">
      {routes.length > 0 ? (
        <>
          <div className={`${COLUMNS} sticky top-0 h-10 border-b border-line bg-panel text-ink-muted`}>
            <span>Method</span>
            <span>Pattern</span>
            <span>Declared in</span>
          </div>
          <ul>
            {routes.map((r) => (
              <li key={`${r.file}:${r.line}:${r.method}:${r.pattern}`}>
                <button
                  type="button"
                  title={`${r.method} ${r.pattern}\n${at(r.file, r.line)}`}
                  onClick={() => select(r.file)}
                  className={`${COLUMNS} ring-inside h-9 w-full border-b border-line/60 text-left font-mono text-[12px] ${
                    r.file === selected ? "bg-accent/15" : "hover:bg-raised"
                  }`}
                >
                  <span className="text-ink-muted">{r.method}</span>
                  <span className="truncate">{r.pattern}</span>
                  <Location file={r.file} line={r.line} swatch={swatch(r.file)} />
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="px-5 py-4 leading-5 text-ink-muted">{emptyText(adapter, gaps.length > 0)}</p>
      )}
      {gaps.length > 0 && (
        <section className="mt-4 border-t border-line">
          <h3 className="flex h-12 items-center gap-2 px-5 text-sm">
            <span className="font-medium">Not extracted</span>
            <span className="text-ink-muted tabular-nums">{count.format(gaps.length)}</span>
          </h3>
          <p className="px-5 pb-4 leading-5 text-ink-muted">
            Declared in the code but left out of the table, each for the reason given, rather than guessed.
          </p>
          {byReason(gaps).map(([detail, group]) => (
            <div key={detail} className="pb-3">
              <p className="px-5 pb-1 leading-5 text-ink-muted">
                {detail.charAt(0).toUpperCase() + detail.slice(1)}
              </p>
              <ul>
                {group.map((g) => (
                  <li key={`${g.file}:${g.line}`}>
                    <button
                      type="button"
                      title={at(g.file, g.line)}
                      onClick={() => select(g.file)}
                      className={`ring-inside flex h-8 w-full items-center px-5 text-left font-mono text-[12px] ${
                        g.file === selected ? "bg-accent/15" : "hover:bg-raised"
                      }`}
                    >
                      <Location file={g.file} line={g.line} swatch={swatch(g.file)} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

/** Why the table is empty, which depends on whether routes were looked for at all. */
function emptyText(adapter: Framework, leftOut: boolean): string {
  if (adapter === "none") return "No adapter recognised this repository's framework, so no routes were extracted.";
  if (adapter === "express") {
    return "Express routes are put together at runtime, from routers, variables and middleware chains, so none were extracted.";
  }
  if (!EXTRACTS_ROUTES[adapter]) return "A React app puts its routes together at runtime, so none were extracted.";
  return leftOut
    ? "None of the routes this repository declares could be read exactly. What was left out, and why, is below."
    : "No routes were extracted.";
}

/** A file, its folder dimmed and cut first, and the line when there is one. */
function Location({ file, line, swatch }: { file: string; line: number | null; swatch: string }) {
  const slash = file.lastIndexOf("/");
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span aria-hidden className={`size-2 shrink-0 rounded-xs ${swatch}`} />
      <span className="flex min-w-0">
        <span className="min-w-0 shrink-[1000] truncate text-ink-muted">{file.slice(0, slash + 1)}</span>
        <span className="min-w-0 truncate">{file.slice(slash + 1)}</span>
        {line !== null && <span className="shrink-0 text-ink-muted tabular-nums">:{line}</span>}
      </span>
    </span>
  );
}

function at(file: string, line: number | null): string {
  return line === null ? file : `${file}:${line}`;
}

/** Gaps under the reason for each, in the order the reasons first appear. */
function byReason(gaps: readonly RouteGap[]): [string, RouteGap[]][] {
  const groups = new Map<string, RouteGap[]>();
  for (const gap of gaps) {
    const group = groups.get(gap.detail);
    if (group) group.push(gap);
    else groups.set(gap.detail, [gap]);
  }
  return [...groups];
}
