// The shape the parser writes. Everything built after the parser reads this,
// so changing it changes every consumer: bump FORMAT_VERSION with any change.

import type { Framework, Role } from "./adapters/taxonomy";

/** The files the parser reads. Every other file is counted and reported as skipped. */
export const SOURCE_EXTENSIONS: readonly string[] = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];

export const FORMAT_VERSION = 5;

export const EDGE_KINDS = ["import", "re_export", "dynamic_import", "require"] as const;
export type EdgeKind = (typeof EDGE_KINDS)[number];

export interface ParsedFile {
  /** Relative to the repository root, forward slashes. */
  path: string;
  /** The directory the file sits in, "." at the root. Everything downstream groups by this. */
  folder: string;
  lines: number;
  /** sha256 of the file's bytes, hex. */
  hash: string;
  /** Distinct files that import this one. */
  fanIn: number;
  /** Distinct files this one imports. */
  fanOut: number;
  /**
   * Loaded by a framework or a tool because of where it sits or what it's
   * called, rather than by an import: a page, a route handler, a config file,
   * a test. Nothing importing it says nothing about whether it's used.
   */
  entry: boolean;
  /**
   * What kind of file it is by its framework's or a tool's conventions. Null
   * when no convention names it: unclassified, never guessed.
   */
  role: Role | null;
}

/**
 * A route the code settles exactly: both the method and the full pattern come
 * from the syntax and the framework's rules, with nothing inferred. A route
 * missing either isn't one of these; it's a RouteGap.
 */
export interface Route {
  /** The file that declares it. */
  file: string;
  /** The declaration's line, or null when where the file sits is the declaration. */
  line: number | null;
  /** Upper case, as declared: GET, POST, ALL. */
  method: string;
  /** From the root, leading slash, in the framework's own pattern syntax. */
  pattern: string;
}

/** Something that declares a route whose method or full pattern the code doesn't settle. */
export interface RouteGap {
  file: string;
  line: number | null;
  detail: string;
}

/** One per source, target and kind. Both ends are always files in the list. */
export interface Edge {
  source: string;
  target: string;
  kind: EdgeKind;
}

// Why a file found in the walk didn't become a node.
export const SKIP_REASONS = ["not-source", "too-large", "symlink", "unreadable"] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

export interface SkippedFile {
  path: string;
  reason: SkipReason;
  detail: string;
}

// Directories the walk doesn't go into. Their files aren't counted as found.
export const NOT_ENTERED_REASONS = ["dependencies", "hidden", "symlink"] as const;
export type NotEnteredReason = (typeof NOT_ENTERED_REASONS)[number];

export interface DirectoryNotEntered {
  path: string;
  reason: NotEnteredReason;
}

// An import that leaves the repository. Not a failure: there's no file here
// for it to point at.
export const EXTERNAL_REASONS = ["package", "node-builtin", "scheme", "outside-repository"] as const;
export type ExternalReason = (typeof EXTERNAL_REASONS)[number];

/** Imports that leave the repository, counted per name rather than listed. */
export interface ExternalTarget {
  name: string;
  reason: ExternalReason;
  count: number;
}

export interface ImportSite {
  /** The importing file. */
  from: string;
  line: number;
  kind: EdgeKind;
  /** As written. For a specifier that isn't a literal, the expression's source text. */
  specifier: string;
}

// An import that reached a real file in the repository which isn't a node.
// The reason is why that file isn't one.
export const EXCLUDED_REASONS = [...SKIP_REASONS, "not-entered"] as const;
export type ExcludedReason = (typeof EXCLUDED_REASONS)[number];

export interface ExcludedImport extends ImportSite {
  target: string;
  reason: ExcludedReason;
  detail: string;
}

export const UNRESOLVED_REASONS = [
  "non-literal",
  "no-file",
  "case-mismatch",
  "query-suffix",
  "absolute-path",
  "alias-no-file",
  "base-url-no-file",
  "workspace-package",
  "subpath-import",
  "unknown-specifier",
  // A require() in a file that declares or assigns its own `require`.
  "shadowed-require",
] as const;
export type UnresolvedReason = (typeof UNRESOLVED_REASONS)[number];

export interface UnresolvedImport extends ImportSite {
  reason: UnresolvedReason;
  detail: string;
}

/** seen = resolved + external + excluded + unresolved, always. */
export interface ImportCounts {
  seen: number;
  /** Reached a file that is a node, so became an edge (before duplicates are removed). */
  resolved: number;
  external: number;
  excluded: number;
  unresolved: number;
}

/** A config file that steered resolution, and anything wrong with it. */
export interface ConfigReport {
  path: string;
  problems: string[];
}

export interface Coverage {
  /** found = parsed + skipped, always. */
  files: { found: number; parsed: number; skipped: number };
  skippedFiles: SkippedFile[];
  directoriesNotEntered: DirectoryNotEntered[];
  imports: Record<EdgeKind, ImportCounts>;
  external: ExternalTarget[];
  excluded: ExcludedImport[];
  unresolved: UnresolvedImport[];
  configs: ConfigReport[];
  /** Route declarations left out of the routes, and why. */
  routesNotExtracted: RouteGap[];
}

export interface ParseResult {
  formatVersion: typeof FORMAT_VERSION;
  /** Whose framework conventions were applied. "none" for the fallback. */
  adapter: Framework;
  files: ParsedFile[];
  edges: Edge[];
  /** Ordered by pattern, method, file, then line. Empty for an adapter that doesn't read routes. */
  routes: Route[];
  coverage: Coverage;
}
