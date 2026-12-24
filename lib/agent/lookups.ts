import { EXTRACTS_ROUTES, FRAMEWORK_NAME } from "@/parser/adapters/taxonomy";
import type { ParsedFile } from "@/parser/contract";
import type { StoredGraph } from "@/lib/data/analyses";
import { categoryName, categoryOf, countCategories } from "@/lib/map/categories";
import { findGaps, type Gaps } from "@/lib/map/coverage";
import { neighbourIndex, summarise } from "@/lib/map/details";
import { findInsights, OVERSIZED_LINES } from "@/lib/map/insights";
import { placeChanges, reachOfChanges } from "@/lib/map/pull-request";
import { reach, REACH_DEPTH, type Direction } from "@/lib/map/reach";
import type { PullRequest } from "@/lib/pull-request/github";
import { describeNotDrawn, describeStatus } from "@/lib/pull-request/words";

// The agent's seven lookups, one function each, named as the model knows them.
// Pure. Nothing here works anything out about the graph: each one calls the
// function the canvas or the pane already uses, and says how much of a long
// list is shown. A list cut short always carries its total.

const MOST = { files: 50, neighbours: 100, reached: 150, routes: 200, gaps: 30, summary: 20, changed: 100 } as const;
const MOST_IMPORTED = 10;
/** Of the changed files one other file imports, how many are named. */
const MOST_REACHES = 5;
/** An import that isn't a literal is kept as its source text, which can be any length. */
const SPECIFIER_CHARS = 120;

export interface LookupAnswer {
  /** False when what it asked about isn't there. That's an answer too: the agent reads why and can look again. */
  found: boolean;
  /** What the model reads, as JSON. */
  body: object;
  /** What came back in a few words, for the person watching. */
  note: string;
}

export function summariseRepository(graph: StoredGraph): LookupAnswer {
  const { adapter, files, edges, routes, coverage } = graph.result;
  const totals = summarise(files);
  const insights = findInsights(files, edges);
  const gaps = findGaps(coverage, graph.notExtracted);
  const describe = describer(graph);
  const body = {
    framework: FRAMEWORK_NAME[adapter],
    files: totals.files,
    imports: totals.imports,
    routes: EXTRACTS_ROUTES[adapter] ? routes.length : "not looked for in this framework",
    roles: countCategories(
      adapter,
      files.map((f) => f.role),
    ),
    rolesSuggestedByAModel: graph.labelling === null ? "not asked for" : graph.labelled.length,
    mostImported: totals.imported.slice(0, MOST_IMPORTED).map(describe),
    importedByNothing: {
      ...first(insights.unimported, MOST.summary, describe),
      // Left out of the list above, as the pane leaves them out.
      notListedBecauseAFrameworkOrToolLoadsThem: insights.loadedByConvention,
    },
    importCycles: first(insights.cycles, MOST.summary, (cycle) => ({
      filesInvolved: cycle.members,
      oneLoop: first(cycle.loop, MOST.summary, (path) => path),
    })),
    longFiles: { over: OVERSIZED_LINES, ...first(insights.oversized, MOST.summary, describe) },
    coverage: {
      importsFollowedPercent: gaps.percent,
      importsNotFollowed: first([...gaps.unresolved, ...gaps.toUnread], MOST.summary, notFollowed),
      filesNotRead: first(filesNotRead(gaps), MOST.summary, (f) => f),
    },
  };
  return answer(body, counted(totals.files, "file"));
}

export function findFiles(graph: StoredGraph, text: string): LookupAnswer {
  const wanted = text.trim().toLowerCase();
  if (wanted === "") return notFound("Give some text to look for in the paths.");
  const matching = graph.result.files.filter((f) => f.path.toLowerCase().includes(wanted));
  return answer(first(matching, MOST.files, describer(graph)), counted(matching.length, "file"));
}

export function listFilesByRole(graph: StoredGraph, asked: string): LookupAnswer {
  const wanted = asked.trim();
  const { adapter, files } = graph.result;
  const present = countCategories(
    adapter,
    files.map((f) => f.role),
  );
  const named = wanted.toLowerCase();
  const role = present.find((c) => c.id === named || c.name.toLowerCase() === named);
  if (role === undefined) {
    return {
      found: false,
      body: {
        error: `No file here has the role "${clip(wanted)}".`,
        rolesHere: present.map((c) => ({ id: c.id, name: c.name, count: c.count })),
      },
      note: "none",
    };
  }
  const matching = files.filter((f) => categoryOf(f.role) === role.id);
  return answer(
    { role: role.id, name: categoryName(role.id), ...first(matching, MOST.files, describer(graph)) },
    counted(matching.length, "file"),
  );
}

export function getNeighbours(graph: StoredGraph, path: string): LookupAnswer {
  const { files, edges } = graph.result;
  const around = neighbourIndex(files, edges).get(path);
  if (around === undefined) return notOnMap(graph, path);
  const describe = describer(graph);
  const fileAt = new Map(files.map((f) => [f.path, f]));
  const briefly = (neighbour: string) => {
    const { role, roleFrom } = describe(fileOf(fileAt, neighbour));
    return { path: neighbour, role, roleFrom };
  };
  const body = {
    file: describe(fileOf(fileAt, path)),
    importedBy: first(around.importedBy, MOST.neighbours, briefly),
    imports: first(around.imports, MOST.neighbours, briefly),
    ...caveats(graph, fileOf(fileAt, path)),
  };
  return answer(body, `imported by ${around.importedBy.length}, imports ${around.imports.length}`);
}

export function walkImports(graph: StoredGraph, path: string, direction: string): LookupAnswer {
  if (!isDirection(direction)) return notFound("The direction is either dependents or dependencies.");
  const { files, edges } = graph.result;
  const file = files.find((f) => f.path === path);
  if (file === undefined) return notOnMap(graph, path);
  const reached = reach(neighbourIndex(files, edges), path, direction);
  const body = {
    file: describer(graph)(file),
    direction,
    stepsFollowed: REACH_DEPTH,
    ...first(reached, MOST.reached, (r) => r),
    ...caveats(graph, file),
  };
  return answer(body, counted(reached.length, "file"));
}

/**
 * What a pull request touches, worked out by the functions the map uses: its
 * changed files placed on the map, and every file importing them up to the
 * Blast radius's depth. The pull request is read by the caller; this only
 * places it, so it stays pure.
 */
export function pullRequestReach(graph: StoredGraph, mapCommit: string, pullRequest: PullRequest): LookupAnswer {
  const { files, edges, coverage, routes } = graph.result;
  const placed = placeChanges(files, coverage, graph.notExtracted, pullRequest.changes);
  const reached = reachOfChanges(
    neighbourIndex(files, edges),
    placed.drawn.map((d) => d.path),
  );
  const fileAt = new Map(files.map((f) => [f.path, f]));
  const describe = describer(graph);
  const routesOf = new Map<string, string[]>();
  for (const r of routes) routesOf.set(r.file, [...(routesOf.get(r.file) ?? []), `${r.method} ${r.pattern}`]);
  // Routes only where they're read: elsewhere "none" would be a guess.
  const routesIn = (path: string) => (EXTRACTS_ROUTES[graph.result.adapter] ? (routesOf.get(path) ?? []) : "not read for this framework");
  const onMap = (path: string) => {
    const { role, roleFrom } = describe(fileOf(fileAt, path));
    return { role, roleFrom, routes: routesIn(path) };
  };
  const { number, title, state, baseSha, headSha, total, changes } = pullRequest;
  const body = {
    pullRequest: { number, title: clip(title), state },
    commits: {
      map: mapCommit,
      pullRequestBase: baseSha,
      pullRequestLatest: headSha,
      ...(baseSha === mapCommit
        ? {}
        : { note: "The map is of a different commit from the pull request's base. The reach is worked out on the map as analysed." }),
    },
    changedFiles: { total, read: changes.length, leftOut: total - changes.length },
    changedOnMap: firstWithin(placed.drawn, MOST.changed, CHANGED_CHARS, ({ change, path }) => ({
      path,
      change: describeStatus(change, path),
      ...onMap(path),
    })),
    changedNotOnMap: firstWithin(placed.notDrawn, MOST.changed, NOT_ON_MAP_CHARS, ({ change, reason }) => ({
      path: change.path,
      change: describeStatus(change, change.path),
      why: describeNotDrawn(reason),
    })),
    reach: {
      about: `Files that import a changed file, up to ${REACH_DEPTH} imports away. The changed files themselves aren't counted. Imports the pull request adds aren't on the map, so they aren't here.`,
      ...firstWithin(reached, MOST.reached, REACHED_CHARS, (r) => ({
        path: r.path,
        steps: r.steps,
        reaches: first(r.from, MOST_REACHES, (path) => path),
        ...onMap(r.path),
      })),
    },
  };
  return answer(body, `${counted(total, "file")} changed, ${counted(reached.length, "file")} reached`);
}

export function listRoutes(graph: StoredGraph): LookupAnswer {
  const { adapter, routes, coverage } = graph.result;
  if (!EXTRACTS_ROUTES[adapter]) {
    const why = `Routes are not read for this framework (${FRAMEWORK_NAME[adapter]}). It may well have some.`;
    return answer({ lookedFor: false, why }, "not read for this framework");
  }
  const body = {
    lookedFor: true,
    ...firstWithin(routes, MOST.routes, ROUTE_CHARS, (r) => r),
    notFullyWorkedOut: firstWithin(coverage.routesNotExtracted, MOST.gaps, GAP_CHARS, (r) => r),
  };
  return answer(body, counted(routes.length, "route"));
}

// The agent reads at most 60,000 characters of an answer, and past that the
// whole lookup fails. A route's pattern can be any length, and a wide pull
// request changes files that hundreds of others import, so those lists stop at
// a number of characters too. These keep each answer well inside the limit.
const ROUTE_CHARS = 40_000;
const GAP_CHARS = 10_000;
const CHANGED_CHARS = 15_000;
const NOT_ON_MAP_CHARS = 10_000;
const REACHED_CHARS = 28_000;

/** Like first, but also stops before the items shown pass a number of characters. */
function firstWithin<T, U>(list: readonly T[], most: number, chars: number, show: (item: T) => U) {
  const items: U[] = [];
  let used = 0;
  for (const item of list.slice(0, most)) {
    const shown = show(item);
    used += JSON.stringify(shown).length + 1;
    if (used > chars) break;
    items.push(shown);
  }
  return { total: list.length, shown: items.length, items };
}

/** What a file's list of neighbours can't show: what loads it without an import, and the imports nobody could follow. */
function caveats(graph: StoredGraph, file: ParsedFile) {
  const gaps = findGaps(graph.result.coverage, graph.notExtracted);
  const missed = [...gaps.unresolved, ...gaps.toUnread];
  return {
    loadedByAFrameworkOrToolWithoutAnImport: file.entry,
    importsInThisFileNotFollowed: first(
      missed.filter((i) => i.from === file.path),
      MOST.gaps,
      notFollowed,
    ),
    importsInTheWholeRepositoryNotFollowed: missed.length,
  };
}

function notOnMap(graph: StoredGraph, path: string): LookupAnswer {
  if (path === "") return notFound("Give a file's path.");
  const skipped = filesNotRead(findGaps(graph.result.coverage, graph.notExtracted)).find((f) => f.path === path);
  if (skipped !== undefined) {
    return notFound(`${clip(path)} is in the repository but could not be read, so nothing is known about its imports.`);
  }
  return notFound(`${clip(path)} is not a file on this map. Find the file's exact path first.`);
}

function filesNotRead(gaps: Gaps): { path: string; reason: string }[] {
  return [...gaps.unreadFiles, ...gaps.notExtracted].map(({ path, reason }) => ({ path, reason }));
}

function notFollowed(site: { from: string; line: number; specifier: string; reason: string }) {
  return { from: site.from, line: site.line, imports: clip(site.specifier), reason: site.reason };
}

/** A file as every lookup gives it. Who named its role travels with the role. */
function describer(graph: StoredGraph) {
  const byModel = new Set(graph.labelled);
  return (file: ParsedFile) => ({
    path: file.path,
    role: categoryOf(file.role),
    roleFrom: file.role === null ? null : byModel.has(file.path) ? "a model's suggestion" : "convention",
    importedBy: file.fanIn,
    imports: file.fanOut,
    lines: file.lines,
  });
}

function first<T, U>(list: readonly T[], most: number, show: (item: T) => U) {
  const items = list.slice(0, most).map(show);
  return { total: list.length, shown: items.length, items };
}

function fileOf(fileAt: ReadonlyMap<string, ParsedFile>, path: string): ParsedFile {
  const file = fileAt.get(path);
  if (file === undefined) throw new Error(`${path} isn't in the file list`);
  return file;
}

function isDirection(value: string): value is Direction {
  return value === "dependents" || value === "dependencies";
}

function clip(text: string): string {
  return text.length > SPECIFIER_CHARS ? `${text.slice(0, SPECIFIER_CHARS)}…` : text;
}

function answer(body: object, note: string): LookupAnswer {
  return { found: true, body, note };
}

export function notFound(error: string): LookupAnswer {
  return { found: false, body: { error }, note: "not found" };
}

function counted(n: number, noun: string): string {
  return `${n.toLocaleString("en-US")} ${noun}${n === 1 ? "" : "s"}`;
}
