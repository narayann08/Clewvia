import { realpathSync, statSync } from "node:fs";
import path from "node:path";
import { pickAdapter, readConventions, type Adapter } from "./adapters";
import {
  FORMAT_VERSION,
  type Edge,
  type EdgeKind,
  type ExcludedImport,
  type ExternalTarget,
  type ImportCounts,
  type ParseResult,
  type UnresolvedImport,
} from "./contract";
import { dedupeEdges, fanCounts } from "./graph";
import { importsIn } from "./imports";
import { compareStrings, toPosix } from "./paths";
import { createResolver, type Outcome, type Resolver } from "./resolve";
import { checkInvariants } from "./validate";
import { walkRepository, type Walk } from "./walk";

/**
 * Parses the repository at a directory on disk into files, the edges between
 * them, and an account of every import that didn't become an edge. Reads
 * files and nothing else: no network, no database, no framework.
 */
export function parseRepository(directory: string): ParseResult {
  return parseSelection(selectFiles(directory));
}

/** Which files a repository's map is made of, read and ready to parse. */
export interface Selection {
  /** Absolute, forward slashes. */
  root: string;
  adapter: Adapter;
  walk: Walk;
}

/**
 * The first half of parsing: deciding which files become nodes, and reading
 * them. Split out so a caller can say which half it's in; parseRepository is
 * the two halves in a row.
 */
export function selectFiles(directory: string): Selection {
  const resolved = path.resolve(directory);
  if (!statSync(resolved).isDirectory()) throw new Error(`${directory} isn't a directory`);
  // The real path, so the root matches what the filesystem reports for files
  // under it, letter case and links included.
  const root = toPosix(realpathSync.native(resolved));
  return { root, adapter: pickAdapter(root), walk: walkRepository(root) };
}

/** The second half: every selected file's imports, resolved into edges or accounted for. */
export function parseSelection({ root, adapter, walk }: Selection): ParseResult {
  const resolver = createResolver(root, walk);
  const { edges, imports, external, excluded, unresolved } = followImports(walk, resolver);
  const fans = fanCounts(
    walk.sources.map((source) => source.path),
    edges,
  );
  // The adapter reads roles and routes from files' paths and text; the parser
  // only carries what it says.
  const conventions = readConventions(adapter, root, walk.sources, walk.skipped, walk.packageJsons);

  const result: ParseResult = {
    formatVersion: FORMAT_VERSION,
    adapter: adapter.name,
    files: walk.sources.map((source) => ({
      path: source.path,
      folder: source.folder,
      lines: source.lines,
      hash: source.hash,
      fanIn: fans.get(source.path)?.fanIn ?? 0,
      fanOut: fans.get(source.path)?.fanOut ?? 0,
      entry: conventions.entries.has(source.path),
      role: conventions.roles.get(source.path) ?? null,
    })),
    edges,
    routes: conventions.routes,
    coverage: {
      files: {
        found: walk.found,
        parsed: walk.sources.length,
        skipped: walk.skipped.length,
      },
      skippedFiles: walk.skipped,
      directoriesNotEntered: walk.notEntered,
      imports,
      external,
      excluded,
      unresolved,
      configs: resolver.configReports(),
      routesNotExtracted: conventions.routesNotExtracted,
    },
  };

  checkInvariants(result);
  return result;
}

/**
 * Follows every import in every file. Each one ends in exactly one of four
 * places: an edge, or one of the three lists that say why there isn't one.
 * Nothing is dropped, which is what lets the map say how much it's missing.
 */
function followImports(walk: Walk, resolver: Resolver) {
  const empty = (): ImportCounts => ({ seen: 0, resolved: 0, external: 0, excluded: 0, unresolved: 0 });
  const counts: Record<EdgeKind, ImportCounts> = {
    import: empty(),
    re_export: empty(),
    dynamic_import: empty(),
    require: empty(),
  };
  const rawEdges: Edge[] = [];
  const external = new Map<string, ExternalTarget>();
  const excluded: ExcludedImport[] = [];
  const unresolved: UnresolvedImport[] = [];

  for (const source of walk.sources) {
    // Syntax only: each file is parsed on its own from text already read,
    // with no type checking.
    for (const entry of importsIn(source.path, source.text)) {
      const tally = counts[entry.kind];
      tally.seen++;
      const site = {
        from: source.path,
        line: entry.line,
        kind: entry.kind,
        specifier: entry.specifier ?? entry.text,
      };
      const outcome: Outcome = entry.shadowed
        ? {
            outcome: "unresolved",
            reason: "shadowed-require",
            detail: "the file declares or assigns its own `require`, so a call to it isn't provably Node's module loader",
          }
        : resolver.resolve(source.path, entry.specifier, entry.kind);

      // An edge is made in one place only, here, from an import that resolved
      // to a real file.
      switch (outcome.outcome) {
        case "resolved":
          tally.resolved++;
          rawEdges.push({ source: source.path, target: outcome.target, kind: entry.kind });
          break;
        case "external": {
          tally.external++;
          const key = `${outcome.reason}\0${outcome.name}`;
          const target = external.get(key) ?? { name: outcome.name, reason: outcome.reason, count: 0 };
          target.count++;
          external.set(key, target);
          break;
        }
        case "excluded":
          tally.excluded++;
          excluded.push({ ...site, target: outcome.target, reason: outcome.reason, detail: outcome.detail });
          break;
        case "unresolved":
          tally.unresolved++;
          unresolved.push({ ...site, reason: outcome.reason, detail: outcome.detail });
          break;
      }
    }
  }

  return {
    edges: dedupeEdges(rawEdges),
    imports: counts,
    external: [...external.values()].sort((a, b) => b.count - a.count || compareStrings(a.name, b.name)),
    excluded,
    unresolved,
  };
}
