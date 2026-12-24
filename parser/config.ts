import path from "node:path";
import { ts } from "ts-morph";
import type { ConfigReport } from "./contract";
import { readRepositoryFile } from "./read";
import { compareStrings, relativeTo, resolvePath } from "./paths";

export interface ResolverOptions {
  options: ts.CompilerOptions;
  cache: ts.ModuleResolutionCache;
  /**
   * The same, for what runs rather than what type-checks: a require() loads
   * code in Node, so a package's "types" condition and declaration files are
   * no answer to it, and its "node" condition is. noDtsResolution is the
   * resolver's own switch for that, the one the TypeScript server uses to go
   * to a source definition.
   */
  runtime: { options: ts.CompilerOptions; cache: ts.ModuleResolutionCache };
}

export interface ResolutionConfig extends ResolverOptions {
  /** Relative to the root; null when no tsconfig or jsconfig sits above the file. */
  path: string | null;
  /** Absolute directory the config sits in, or the root when there is none. */
  directory: string;
  /** With the path aliases left out, so only baseUrl says where files are. */
  withoutPaths: ResolverOptions;
}

export interface AliasMatch {
  pattern: string;
  /** Absolute paths the alias maps the specifier to. */
  candidates: string[];
}

// Resolve the way a bundler would, whatever the repository's own settings say:
// extensionless and index imports, ".js" naming a ".ts" file, package exports
// and #imports. The repository's paths and baseUrl are kept, because that's
// where it says its own files live. allowJs and resolveJsonModule because
// without them TypeScript refuses to resolve to a .js or .json file at all.
const RESOLUTION_OVERRIDES: ts.CompilerOptions = {
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  module: ts.ModuleKind.ESNext,
  allowJs: true,
  resolveJsonModule: true,
  jsx: ts.JsxEmit.Preserve,
};

const IGNORED_DIAGNOSTICS = new Set([
  18003, // "No inputs were found": the file list is never read, on purpose.
  5101, // Deprecated options still take effect in TypeScript 6.
  5107,
]);


// tsconfig wins over jsconfig in the same directory, as it does in TypeScript.
const CONFIG_NAMES = ["tsconfig.json", "jsconfig.json"];

/** Finds the config that governs each file: the nearest one above it, inside the root. */
export function createConfigLookup(root: string) {
  const byDirectory = new Map<string, ResolutionConfig>();
  const byConfig = new Map<string, ResolutionConfig>();
  const reports: ConfigReport[] = [];

  const withoutConfig = makeConfig(root, null, root, {});

  // The file list a config describes is never needed, only its options, so
  // reading the directory tree for it is skipped. A config, or one it
  // extends, is only read from inside the repository.
  const readFile = (file: string) => readRepositoryFile(root, file);
  const parseHost: ts.ParseConfigHost = {
    useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
    readDirectory: () => [],
    fileExists: (file) => readFile(file) !== undefined,
    readFile,
  };

  const load = (configAbs: string): ResolutionConfig => {
    const existing = byConfig.get(configAbs);
    if (existing) return existing;

    const rel = relativeTo(root, configAbs);
    const directory = path.posix.dirname(configAbs);
    const problems: string[] = [];
    // Messages name files by absolute path; the root part is local to this machine.
    const describe = (diagnostic: ts.Diagnostic) =>
      ts
        .flattenDiagnosticMessageText(diagnostic.messageText, " ")
        .split(`${root}/`)
        .join("")
        .replace(/'(?:[a-z]:)?\/[^']*'/gi, "'a path outside the repository'");

    let options: ts.CompilerOptions = {};
    const read = ts.readConfigFile(configAbs, readFile);
    if (read.error) {
      problems.push(describe(read.error));
    } else {
      const parsed = ts.parseJsonConfigFileContent(
        read.config,
        parseHost,
        directory,
        undefined,
        configAbs,
      );
      options = parsed.options;
      for (const diagnostic of parsed.errors) {
        if (!IGNORED_DIAGNOSTICS.has(diagnostic.code)) problems.push(describe(diagnostic));
      }
      if (parsed.projectReferences?.length) {
        problems.push(
          "has project references, which aren't followed: only this file's own paths and baseUrl apply",
        );
      }
    }

    const config = makeConfig(root, rel, directory, options);
    byConfig.set(configAbs, config);
    reports.push({ path: rel, problems });
    return config;
  };

  const forDirectory = (directory: string): ResolutionConfig => {
    const cached = byDirectory.get(directory);
    if (cached) return cached;

    let config: ResolutionConfig | undefined;
    for (const name of CONFIG_NAMES) {
      const candidate = `${directory}/${name}`;
      if (ts.sys.fileExists(candidate)) {
        config = load(candidate);
        break;
      }
    }
    // Never look above the root: a config outside the repository isn't part of it.
    config ??= directory === root ? withoutConfig : forDirectory(path.posix.dirname(directory));
    byDirectory.set(directory, config);
    return config;
  };

  return {
    forFile: (fileAbs: string) => forDirectory(path.posix.dirname(fileAbs)),
    reports: () => [...reports].sort((a, b) => compareStrings(a.path, b.path)),
  };
}

function makeConfig(
  root: string,
  rel: string | null,
  directory: string,
  own: ts.CompilerOptions,
): ResolutionConfig {
  const options = { ...own, ...RESOLUTION_OVERRIDES };
  return {
    path: rel,
    directory,
    ...resolverOptions(root, options),
    withoutPaths: resolverOptions(root, { ...options, paths: undefined }),
  };
}

function resolverOptions(root: string, options: ts.CompilerOptions): ResolverOptions {
  // Node's require() matches "require", "node" and "default" in a package's
  // exports, and nothing a tsconfig adds: customConditions are the
  // compiler's, not Node's.
  const runtime = { ...options, noDtsResolution: true, customConditions: ["node"] };
  return {
    options,
    cache: ts.createModuleResolutionCache(root, (file) => file, options),
    runtime: { options: runtime, cache: ts.createModuleResolutionCache(root, (file) => file, runtime) },
  };
}

/**
 * The paths alias a specifier falls under, if any, and where it maps to. Used
 * only to explain a failure: TypeScript has already tried these and found no
 * source file.
 */
export function matchPathAlias(specifier: string, config: ResolutionConfig): AliasMatch | null {
  const paths = config.options.paths;
  if (!paths) return null;

  // Same precedence as TypeScript: an exact pattern, else the longest prefix.
  let pattern: string | undefined;
  let captured = "";
  if (Object.hasOwn(paths, specifier) && !specifier.includes("*")) {
    pattern = specifier;
  } else {
    let longest = -1;
    for (const candidate of Object.keys(paths)) {
      const star = candidate.indexOf("*");
      if (star === -1) continue;
      const prefix = candidate.slice(0, star);
      const suffix = candidate.slice(star + 1);
      const fits =
        specifier.length >= prefix.length + suffix.length &&
        specifier.startsWith(prefix) &&
        specifier.endsWith(suffix);
      if (fits && prefix.length > longest) {
        longest = prefix.length;
        pattern = candidate;
        captured = specifier.slice(prefix.length, specifier.length - suffix.length);
      }
    }
  }
  if (pattern === undefined) return null;

  // As TypeScript does: from baseUrl when there is one. Without it, from the
  // directory the paths were declared in, which TypeScript records and which
  // differs from the config's own when they come through "extends".
  const declaredBase = config.options["pathsBasePath"];
  const base =
    config.options.baseUrl ?? (typeof declaredBase === "string" ? declaredBase : config.directory);
  return {
    pattern,
    candidates: (paths[pattern] ?? []).map((target) =>
      resolvePath(base, target.replace("*", captured)),
    ),
  };
}
