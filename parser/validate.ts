import { FRAMEWORKS, RAIL, type Role } from "./adapters/taxonomy";
import {
  EDGE_KINDS,
  EXCLUDED_REASONS,
  EXTERNAL_REASONS,
  FORMAT_VERSION,
  NOT_ENTERED_REASONS,
  SKIP_REASONS,
  UNRESOLVED_REASONS,
  type Coverage,
  type Edge,
  type EdgeKind,
  type ImportCounts,
  type ImportSite,
  type ParsedFile,
  type ParseResult,
  type Route,
  type RouteGap,
} from "./contract";
import { dedupeEdges, fanCounts } from "./graph";
import { folderOf } from "./paths";

// Reading a parse result back is checked field by field, never cast: a file
// written by an older shape, or edited by hand, fails here with the path of
// the first bad value instead of failing somewhere downstream.

export function readParseResult(json: string): ParseResult {
  const value: unknown = JSON.parse(json);
  const result = parseResult(value, "$");
  checkInvariants(result);
  return result;
}

/**
 * A parse result kept somewhere that stores only what can't be derived: the
 * adapter, the coverage, the files without their fan counts, the edges and the
 * routes.
 * Fan counts are counted again from the edges, the format version is the
 * current one, and the whole is held to the same contract and invariants as a
 * result the parser has just written.
 */
export function assembleParseResult(value: unknown): ParseResult {
  const at = "$";
  const o = object(value, at, ["adapter", "coverage", "files", "edges", "routes"]);
  const files = array(field(o, "files", at), `${at}.files`, keptFile);
  const edges = array(field(o, "edges", at), `${at}.edges`, edge);
  const fans = fanCounts(
    files.map((f) => f.path),
    edges,
  );
  const result: ParseResult = {
    formatVersion: FORMAT_VERSION,
    adapter: oneOf(field(o, "adapter", at), FRAMEWORKS, `${at}.adapter`),
    files: files.map((f) => ({
      ...f,
      fanIn: fans.get(f.path)?.fanIn ?? 0,
      fanOut: fans.get(f.path)?.fanOut ?? 0,
    })),
    edges,
    routes: array(field(o, "routes", at), `${at}.routes`, route),
    coverage: coverage(field(o, "coverage", at), `${at}.coverage`),
  };
  checkInvariants(result);
  return result;
}

function keptFile(value: unknown, at: string): Omit<ParsedFile, "fanIn" | "fanOut"> {
  const o = object(value, at, ["path", "folder", "lines", "hash", "entry", "role"]);
  return {
    path: string(field(o, "path", at), `${at}.path`),
    folder: string(field(o, "folder", at), `${at}.folder`),
    lines: count(field(o, "lines", at), `${at}.lines`),
    hash: string(field(o, "hash", at), `${at}.hash`),
    entry: boolean(field(o, "entry", at), `${at}.entry`),
    role: role(field(o, "role", at), `${at}.role`),
  };
}

/**
 * Things the types can't say but every consumer relies on. Run after parsing
 * and after reading back; a violation throws rather than being smoothed over.
 */
export function checkInvariants(result: ParseResult): void {
  const fail = (message: string): never => {
    throw new Error(`Parse result is inconsistent: ${message}`);
  };
  const { files, edges, coverage } = result;

  const paths = new Set(files.map((f) => f.path));
  if (paths.size !== files.length) fail("a file path appears twice");
  for (const file of files) {
    if (file.folder !== folderOf(file.path)) fail(`${file.path} has folder ${file.folder}`);
  }
  for (const skipped of coverage.skippedFiles) {
    if (paths.has(skipped.path)) fail(`${skipped.path} is both parsed and skipped`);
  }

  const counts = coverage.files;
  if (counts.parsed !== files.length) fail(`parsed is ${counts.parsed}, files has ${files.length}`);
  if (counts.skipped !== coverage.skippedFiles.length) {
    fail(`skipped is ${counts.skipped}, ${coverage.skippedFiles.length} are listed`);
  }
  if (counts.found !== counts.parsed + counts.skipped) fail("found isn't parsed + skipped");

  // The rule everything rests on: an edge only ever joins two real nodes.
  for (const edge of edges) {
    if (!paths.has(edge.source)) fail(`edge from ${edge.source}, which isn't a file`);
    if (!paths.has(edge.target)) fail(`edge to ${edge.target}, which isn't a file`);
  }
  if (dedupeEdges(edges).length !== edges.length) fail("the edge list has duplicates");

  const fans = fanCounts([...paths], edges);
  for (const file of files) {
    const expected = fans.get(file.path);
    if (expected?.fanIn !== file.fanIn || expected.fanOut !== file.fanOut) {
      fail(`${file.path} fan-in/out doesn't match its edges`);
    }
  }

  let external = 0;
  let excluded = 0;
  let unresolved = 0;
  for (const kind of EDGE_KINDS) {
    const c = coverage.imports[kind];
    if (c.seen !== c.resolved + c.external + c.excluded + c.unresolved) {
      fail(`${kind} imports don't add up`);
    }
    external += c.external;
    excluded += c.excluded;
    unresolved += c.unresolved;
  }
  if (coverage.external.reduce((sum, e) => sum + e.count, 0) !== external) {
    fail("external counts don't match the external list");
  }
  if (coverage.excluded.length !== excluded) fail("excluded count doesn't match its list");
  if (coverage.unresolved.length !== unresolved) fail("unresolved count doesn't match its list");

  // A role belongs to the framework whose conventions gave it.
  const allowed = new Set<Role>(RAIL[result.adapter]);
  for (const file of files) {
    if (file.role !== null && !allowed.has(file.role)) fail(`${file.path} has role ${file.role}, which ${result.adapter} doesn't have`);
  }

  // Like an edge, a route is declared by a real file, and so is a gap.
  const declared = new Set<string>();
  for (const r of result.routes) {
    if (!paths.has(r.file)) fail(`a route is declared in ${r.file}, which isn't a file`);
    if (!/^[A-Z]+$/.test(r.method)) fail(`${r.file} declares a route with method ${r.method}`);
    if (!r.pattern.startsWith("/")) fail(`${r.file} declares a route with pattern ${r.pattern}`);
    const key = JSON.stringify([r.file, r.line, r.method, r.pattern]);
    if (declared.has(key)) fail(`${r.file} declares ${r.method} ${r.pattern} twice on one line`);
    declared.add(key);
  }
  for (const gap of coverage.routesNotExtracted) {
    if (!paths.has(gap.file)) fail(`a route gap is in ${gap.file}, which isn't a file`);
  }
}

class ContractError extends Error {
  constructor(at: string, expected: string) {
    super(`Parse result doesn't match its contract: ${at} should be ${expected}`);
  }
}

function object(value: unknown, at: string, keys: readonly string[]): object {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ContractError(at, "an object");
  }
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) throw new ContractError(`${at}.${key}`, "absent");
  }
  return value;
}

function field(o: object, key: string, at: string): unknown {
  if (!(key in o)) throw new ContractError(`${at}.${key}`, "present");
  return Reflect.get(o, key);
}

function string(value: unknown, at: string): string {
  if (typeof value !== "string") throw new ContractError(at, "a string");
  return value;
}

function boolean(value: unknown, at: string): boolean {
  if (typeof value !== "boolean") throw new ContractError(at, "true or false");
  return value;
}

/** A line number, from 1, or null where there's no line to point at. */
function line(value: unknown, at: string): number | null {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    throw new ContractError(at, "a line number from 1, or null");
  }
  return value;
}

// Every role is in some framework's rail.
const ROLES: readonly Role[] = [...new Set(Object.values(RAIL).flat())];

function role(value: unknown, at: string): Role | null {
  return value === null ? null : oneOf(value, ROLES, at);
}

function count(value: unknown, at: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new ContractError(at, "a whole number, zero or more");
  }
  return value;
}

function oneOf<T extends string>(value: unknown, options: readonly T[], at: string): T {
  const match = options.find((option) => option === value);
  if (match === undefined) throw new ContractError(at, `one of ${options.join(", ")}`);
  return match;
}

function array<T>(value: unknown, at: string, item: (v: unknown, at: string) => T): T[] {
  if (!Array.isArray(value)) throw new ContractError(at, "an array");
  return value.map((v: unknown, i) => item(v, `${at}[${i}]`));
}

function parseResult(value: unknown, at: string): ParseResult {
  const o = object(value, at, ["formatVersion", "adapter", "files", "edges", "routes", "coverage"]);
  if (field(o, "formatVersion", at) !== FORMAT_VERSION) {
    throw new ContractError(`${at}.formatVersion`, String(FORMAT_VERSION));
  }
  return {
    formatVersion: FORMAT_VERSION,
    adapter: oneOf(field(o, "adapter", at), FRAMEWORKS, `${at}.adapter`),
    files: array(field(o, "files", at), `${at}.files`, parsedFile),
    edges: array(field(o, "edges", at), `${at}.edges`, edge),
    routes: array(field(o, "routes", at), `${at}.routes`, route),
    coverage: coverage(field(o, "coverage", at), `${at}.coverage`),
  };
}

function parsedFile(value: unknown, at: string): ParsedFile {
  const o = object(value, at, ["path", "folder", "lines", "hash", "fanIn", "fanOut", "entry", "role"]);
  return {
    path: string(field(o, "path", at), `${at}.path`),
    folder: string(field(o, "folder", at), `${at}.folder`),
    lines: count(field(o, "lines", at), `${at}.lines`),
    hash: string(field(o, "hash", at), `${at}.hash`),
    fanIn: count(field(o, "fanIn", at), `${at}.fanIn`),
    fanOut: count(field(o, "fanOut", at), `${at}.fanOut`),
    entry: boolean(field(o, "entry", at), `${at}.entry`),
    role: role(field(o, "role", at), `${at}.role`),
  };
}

function route(value: unknown, at: string): Route {
  const o = object(value, at, ["file", "line", "method", "pattern"]);
  return {
    file: string(field(o, "file", at), `${at}.file`),
    line: line(field(o, "line", at), `${at}.line`),
    method: string(field(o, "method", at), `${at}.method`),
    pattern: string(field(o, "pattern", at), `${at}.pattern`),
  };
}

function routeGap(value: unknown, at: string): RouteGap {
  const o = object(value, at, ["file", "line", "detail"]);
  return {
    file: string(field(o, "file", at), `${at}.file`),
    line: line(field(o, "line", at), `${at}.line`),
    detail: string(field(o, "detail", at), `${at}.detail`),
  };
}

function edge(value: unknown, at: string): Edge {
  const o = object(value, at, ["source", "target", "kind"]);
  return {
    source: string(field(o, "source", at), `${at}.source`),
    target: string(field(o, "target", at), `${at}.target`),
    kind: oneOf(field(o, "kind", at), EDGE_KINDS, `${at}.kind`),
  };
}

const SITE_KEYS = ["from", "line", "kind", "specifier"] as const;

function importSite(o: object, at: string): ImportSite {
  return {
    from: string(field(o, "from", at), `${at}.from`),
    line: count(field(o, "line", at), `${at}.line`),
    kind: oneOf(field(o, "kind", at), EDGE_KINDS, `${at}.kind`),
    specifier: string(field(o, "specifier", at), `${at}.specifier`),
  };
}

function importCounts(value: unknown, at: string): ImportCounts {
  const o = object(value, at, ["seen", "resolved", "external", "excluded", "unresolved"]);
  return {
    seen: count(field(o, "seen", at), `${at}.seen`),
    resolved: count(field(o, "resolved", at), `${at}.resolved`),
    external: count(field(o, "external", at), `${at}.external`),
    excluded: count(field(o, "excluded", at), `${at}.excluded`),
    unresolved: count(field(o, "unresolved", at), `${at}.unresolved`),
  };
}

function coverage(value: unknown, at: string): Coverage {
  const o = object(value, at, [
    "files",
    "skippedFiles",
    "directoriesNotEntered",
    "imports",
    "external",
    "excluded",
    "unresolved",
    "configs",
    "routesNotExtracted",
  ]);

  const filesAt = `${at}.files`;
  const files = object(field(o, "files", at), filesAt, ["found", "parsed", "skipped"]);

  const importsAt = `${at}.imports`;
  const imports = object(field(o, "imports", at), importsAt, EDGE_KINDS);
  const byKind = (kind: EdgeKind) => importCounts(field(imports, kind, importsAt), `${importsAt}.${kind}`);

  return {
    files: {
      found: count(field(files, "found", filesAt), `${filesAt}.found`),
      parsed: count(field(files, "parsed", filesAt), `${filesAt}.parsed`),
      skipped: count(field(files, "skipped", filesAt), `${filesAt}.skipped`),
    },
    skippedFiles: array(field(o, "skippedFiles", at), `${at}.skippedFiles`, (v, a) => {
      const s = object(v, a, ["path", "reason", "detail"]);
      return {
        path: string(field(s, "path", a), `${a}.path`),
        reason: oneOf(field(s, "reason", a), SKIP_REASONS, `${a}.reason`),
        detail: string(field(s, "detail", a), `${a}.detail`),
      };
    }),
    directoriesNotEntered: array(
      field(o, "directoriesNotEntered", at),
      `${at}.directoriesNotEntered`,
      (v, a) => {
        const d = object(v, a, ["path", "reason"]);
        return {
          path: string(field(d, "path", a), `${a}.path`),
          reason: oneOf(field(d, "reason", a), NOT_ENTERED_REASONS, `${a}.reason`),
        };
      },
    ),
    imports: {
      import: byKind("import"),
      re_export: byKind("re_export"),
      dynamic_import: byKind("dynamic_import"),
      require: byKind("require"),
    },
    external: array(field(o, "external", at), `${at}.external`, (v, a) => {
      const e = object(v, a, ["name", "reason", "count"]);
      return {
        name: string(field(e, "name", a), `${a}.name`),
        reason: oneOf(field(e, "reason", a), EXTERNAL_REASONS, `${a}.reason`),
        count: count(field(e, "count", a), `${a}.count`),
      };
    }),
    excluded: array(field(o, "excluded", at), `${at}.excluded`, (v, a) => {
      const e = object(v, a, [...SITE_KEYS, "target", "reason", "detail"]);
      return {
        ...importSite(e, a),
        target: string(field(e, "target", a), `${a}.target`),
        reason: oneOf(field(e, "reason", a), EXCLUDED_REASONS, `${a}.reason`),
        detail: string(field(e, "detail", a), `${a}.detail`),
      };
    }),
    unresolved: array(field(o, "unresolved", at), `${at}.unresolved`, (v, a) => {
      const u = object(v, a, [...SITE_KEYS, "reason", "detail"]);
      return {
        ...importSite(u, a),
        reason: oneOf(field(u, "reason", a), UNRESOLVED_REASONS, `${a}.reason`),
        detail: string(field(u, "detail", a), `${a}.detail`),
      };
    }),
    configs: array(field(o, "configs", at), `${at}.configs`, (v, a) => {
      const c = object(v, a, ["path", "problems"]);
      return {
        path: string(field(c, "path", a), `${a}.path`),
        problems: array(field(c, "problems", a), `${a}.problems`, string),
      };
    }),
    routesNotExtracted: array(field(o, "routesNotExtracted", at), `${at}.routesNotExtracted`, routeGap),
  };
}
