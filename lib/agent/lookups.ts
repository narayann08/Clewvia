import { EXTRACTS_ROUTES, FRAMEWORK_NAME } from "@/parser/adapters/taxonomy";
import type { ParsedFile } from "@/parser/contract";
import type { StoredGraph } from "@/lib/analyses";
import { categoryName, categoryOf, countCategories } from "@/lib/map/categories";
import { findGaps, type Gaps } from "@/lib/map/coverage";
import { neighbourIndex, summarise } from "@/lib/map/details";
import { findInsights, OVERSIZED_LINES } from "@/lib/map/insights";
import { placeChanges, reachOfChanges } from "@/lib/map/pull-request";
import { reach, REACH_DEPTH, type Direction } from "@/lib/map/reach";
import type { PullRequest } from "@/lib/pull-request/github";
import { describeNotDrawn, describeStatus } from "@/lib/pull-request/words";

// The agent's seven questions, answered by the functions that draw the map.
// Pure. Nothing here works anything out about the graph: it picks the function
// the canvas or the pane already uses, and says how much of a long list is
// shown. A list cut short always carries its total.

const MOST = { files: 50, neighbours: 100, reached: 150, routes: 200, gaps: 30, summary: 20, changed: 100 } as const;
const MOST_IMPORTED = 10;
/** An import that isn't a literal is kept as its source text, which can be any length. */
const SPECIFIER_CHARS = 120;

export interface LookupAnswer {
  /** 400 and 404 are answers too: the agent reads why and can look again. */
  status: 200 | 400 | 404;
  body: object;
}

/** Null when there's no such lookup. */
export function answerLookup(graph: StoredGraph, lookup: string, params: URLSearchParams): LookupAnswer | null {
  switch (lookup) {
    case "summary":
      return summary(graph);
    case "files":
      return filesByPath(graph, params.get("text")?.trim() ?? "");
    case "roles":
      return filesByRole(graph, params.get("role")?.trim() ?? "");
    case "neighbours":
      return neighbours(graph, params.get("path") ?? "");
    case "reach":
      return reached(graph, params.get("path") ?? "", params.get("direction"));
    case "routes":
      return routeTable(graph);
    default:
      return null;
  }
}

function summary(graph: StoredGraph): LookupAnswer {
  const { adapter, files, edges, routes, coverage } = graph.result;
  const totals = summarise(files);
  const insights = findInsights(files, edges);
  const gaps = findGaps(coverage, graph.notExtracted);
  const describe = describer(graph);
  return ok({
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
  });
}

function filesByPath(graph: StoredGraph, text: string): LookupAnswer {
  if (text === "") return refuse(400, "Give some text to look for in the paths.");
  const wanted = text.toLowerCase();
  const found = graph.result.files.filter((f) => f.path.toLowerCase().includes(wanted));
  return ok(first(found, MOST.files, describer(graph)));
}

function filesByRole(graph: StoredGraph, wanted: string): LookupAnswer {
  const { adapter, files } = graph.result;
  const present = countCategories(
    adapter,
    files.map((f) => f.role),
  );
  const named = wanted.toLowerCase();
  const role = present.find((c) => c.id === named || c.name.toLowerCase() === named);
  if (role === undefined) {
    return {
      status: 404,
      body: {
        error: `No file here has the role "${clip(wanted)}".`,
        rolesHere: present.map((c) => ({ id: c.id, name: c.name, count: c.count })),
      },
    };
  }
  const found = files.filter((f) => categoryOf(f.role) === role.id);
  return ok({ role: role.id, name: categoryName(role.id), ...first(found, MOST.files, describer(graph)) });
}

function neighbours(graph: StoredGraph, path: string): LookupAnswer {
  const { files, edges } = graph.result;
  const around = neighbourIndex(files, edges).get(path);
  if (around === undefined) return notOnMap(graph, path);
  const describe = describer(graph);
  const fileAt = new Map(files.map((f) => [f.path, f]));
  const briefly = (neighbour: string) => {
    const { role, roleFrom } = describe(found(fileAt, neighbour));
    return { path: neighbour, role, roleFrom };
  };
  return ok({
    file: describe(found(fileAt, path)),
    importedBy: first(around.importedBy, MOST.neighbours, briefly),
    imports: first(around.imports, MOST.neighbours, briefly),
    ...caveats(graph, found(fileAt, path)),
  });
}

function reached(graph: StoredGraph, path: string, direction: string | null): LookupAnswer {
  if (!isDirection(direction)) return refuse(400, "The direction is either dependents or dependencies.");
  const { files, edges } = graph.result;
  const file = files.find((f) => f.path === path);
  if (file === undefined) return notOnMap(graph, path);
  return ok({
    file: describer(graph)(file),
    direction,
    stepsFollowed: REACH_DEPTH,
    ...first(reach(neighbourIndex(files, edges), path, direction), MOST.reached, (r) => r),
    ...caveats(graph, file),
  });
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
    const { role, roleFrom } = describe(found(fileAt, path));
    return { role, roleFrom, routes: routesIn(path) };
  };
  const { number, title, state, baseSha, headSha, total, changes } = pullRequest;
  return ok({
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
    changedOnMap: first(placed.drawn, MOST.changed, ({ change, path }) => ({
      path,
      change: describeStatus(change),
      ...onMap(path),
    })),
    changedNotOnMap: first(placed.notDrawn, MOST.changed, ({ change, reason }) => ({
      path: change.path,
      change: describeStatus(change),
      why: describeNotDrawn(reason),
    })),
    reach: {
      about: `Files that import a changed file, up to ${REACH_DEPTH} imports away. The changed files themselves aren't counted. Imports the pull request adds aren't on the map, so they aren't here.`,
      ...first(reached, MOST.reached, (r) => ({ path: r.path, steps: r.steps, reaches: r.from, ...onMap(r.path) })),
    },
  });
}

function routeTable(graph: StoredGraph): LookupAnswer {
  const { adapter, routes, coverage } = graph.result;
  if (!EXTRACTS_ROUTES[adapter]) {
    return ok({
      lookedFor: false,
      why: `Routes are not read for this framework (${FRAMEWORK_NAME[adapter]}). It may well have some.`,
    });
  }
  return ok({
    lookedFor: true,
    ...firstWithin(routes, MOST.routes, ROUTE_CHARS, (r) => r),
    notFullyWorkedOut: firstWithin(coverage.routesNotExtracted, MOST.gaps, GAP_CHARS, (r) => r),
  });
}

// A route's pattern can be any length, so two hundred of them can run past
// the 60,000 characters the agent reads of an answer, and the whole lookup
// would fail. These keep the route table's answer well inside it.
const ROUTE_CHARS = 40_000;
const GAP_CHARS = 10_000;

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
  if (path === "") return refuse(400, "Give a file's path.");
  const skipped = filesNotRead(findGaps(graph.result.coverage, graph.notExtracted)).find((f) => f.path === path);
  if (skipped !== undefined) {
    return refuse(404, `${clip(path)} is in the repository but could not be read, so nothing is known about its imports.`);
  }
  return refuse(404, `${clip(path)} is not a file on this map. Find the file's exact path first.`);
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

function found(fileAt: ReadonlyMap<string, ParsedFile>, path: string): ParsedFile {
  const file = fileAt.get(path);
  if (file === undefined) throw new Error(`${path} isn't in the file list`);
  return file;
}

function isDirection(value: string | null): value is Direction {
  return value === "dependents" || value === "dependencies";
}

function clip(text: string): string {
  return text.length > SPECIFIER_CHARS ? `${text.slice(0, SPECIFIER_CHARS)}…` : text;
}

function ok(body: object): LookupAnswer {
  return { status: 200, body };
}

function refuse(status: 400 | 404, error: string): LookupAnswer {
  return { status, body: { error } };
}
