import { existsSync } from "node:fs";
import { isBuiltin } from "node:module";
import path from "node:path";
import { ts } from "ts-morph";
import type {
  ConfigReport,
  EdgeKind,
  ExcludedReason,
  ExternalReason,
  NotEnteredReason,
  UnresolvedReason,
} from "./contract";
import { createConfigLookup, matchPathAlias, type ResolutionConfig } from "./config";
import { isInside, relativeTo, resolvePath, toPosix } from "./paths";
import { readRepositoryFile } from "./read";
import { SOURCE_EXTENSIONS, type Walk } from "./walk";

export type Outcome =
  | { outcome: "resolved"; target: string }
  | { outcome: "external"; name: string; reason: ExternalReason }
  | { outcome: "excluded"; target: string; reason: ExcludedReason; detail: string }
  | { outcome: "unresolved"; reason: UnresolvedReason; detail: string };

const unresolved = (reason: UnresolvedReason, detail: string): Outcome => ({
  outcome: "unresolved",
  reason,
  detail,
});

const external = (name: string, reason: ExternalReason): Outcome => ({
  outcome: "external",
  name,
  reason,
});

const NOT_ENTERED_DETAIL: Record<NotEnteredReason, string> = {
  dependencies: "installed dependencies",
  hidden: "hidden directory",
  symlink: "linked directory",
};

/**
 * Decides what each import points at. An edge comes only from TypeScript's
 * own resolver, or from the specifier naming an existing file exactly; every
 * other outcome says why there's no edge.
 */
export function createResolver(root: string, walk: Walk) {
  const configs = createConfigLookup(root);
  const configProblems: ConfigReport[] = [];

  // What the walk found at each path, and the same keyed by lower case to
  // recognise an import that only works on a case-insensitive filesystem.
  const nodes = new Set(walk.sources.map((source) => source.path));
  const skipped = new Map(walk.skipped.map((file) => [file.path, file]));
  const byLowerCase = new Map<string, string>();
  for (const rel of [...nodes, ...skipped.keys()]) byLowerCase.set(rel.toLowerCase(), rel);

  const localPackages = readLocalPackages(root, walk.packageJsons, configProblems);

  // Resolution can't see past the root, so the answer doesn't depend on what
  // else happens to be installed on this machine.
  const host: ts.ModuleResolutionHost = {
    fileExists: (file) => isInside(root, toPosix(file)) && ts.sys.fileExists(file),
    readFile: (file) => (isInside(root, toPosix(file)) ? readRepositoryFile(root, file) : undefined),
    directoryExists: (directory) =>
      isInside(root, toPosix(directory)) && (ts.sys.directoryExists?.(directory) ?? false),
    realpath: (file) => toPosix(ts.sys.realpath ? ts.sys.realpath(file) : file),
    getCurrentDirectory: () => root,
  };

  /** What a path inside the root is: a node, a skipped file, or nothing the walk saw. */
  const classifyRepoPath = (abs: string): Outcome | null => {
    const rel = relativeTo(root, abs);
    if (nodes.has(rel)) return { outcome: "resolved", target: rel };

    const file = skipped.get(rel);
    if (file) return { outcome: "excluded", target: rel, reason: file.reason, detail: file.detail };

    const actual = byLowerCase.get(rel.toLowerCase());
    if (actual) {
      return unresolved(
        "case-mismatch",
        `the file is ${actual}; this spelling only finds it on a case-insensitive filesystem`,
      );
    }

    const directory = walk.notEntered.find((d) => isInside(d.path, rel));
    if (directory && existsSync(abs)) {
      return {
        outcome: "excluded",
        target: rel,
        reason: "not-entered",
        detail: `${directory.path}/ isn't read (${NOT_ENTERED_DETAIL[directory.reason]})`,
      };
    }
    return null;
  };

  /** A directory the walk entered, or a file it found, with or without a source extension. */
  const seenInRepo = (abs: string): boolean => {
    if (!isInside(root, abs)) return false;
    const rel = relativeTo(root, abs);
    if (walk.directories.has(rel) || nodes.has(rel) || skipped.has(rel)) return true;
    return SOURCE_EXTENSIONS.some((extension) => nodes.has(`${rel}${extension}`));
  };

  const classifyResolvedFile =(resolvedFile: string, specifier: string): Outcome => {
    const abs = toPosix(resolvedFile);
    if (abs.split("/").includes("node_modules")) {
      return external(packageName(specifier) ?? packageAfterNodeModules(abs), "package");
    }
    if (!isInside(root, abs)) return external(specifier, "outside-repository");

    const outcome = classifyRepoPath(abs);
    // TypeScript found a file the walk never saw. That means the walk and the
    // resolver disagree about the repository, and nothing after this can be
    // trusted.
    if (!outcome) throw new Error(`Resolved ${specifier} to ${abs}, which the walk didn't find`);
    return outcome;
  };

  // A require() is looked up the way Node does it: the same resolver, but a
  // package's "exports" are read under the "require" condition rather than
  // "import", and only to code, never to a declaration file. Nothing else
  // about resolution depends on the kind.
  const viaTypeScript = (specifier: string, fromAbs: string, config: ResolutionConfig, kind: EdgeKind) => {
    const { options, cache } = kind === "require" ? config.runtime : config;
    return ts.resolveModuleName(
      specifier,
      fromAbs,
      options,
      host,
      cache,
      undefined,
      kind === "require" ? ts.ModuleKind.CommonJS : undefined,
    ).resolvedModule?.resolvedFileName;
  };

  const resolve = (fromRel: string, specifier: string | null, kind: EdgeKind): Outcome => {
    if (specifier === null) {
      return unresolved("non-literal", "the module specifier isn't a literal string");
    }

    const fromAbs = `${root}/${fromRel}`;
    const fromDirectory = path.posix.dirname(fromAbs);
    const config = configs.forFile(fromAbs);

    if (isRelative(specifier)) {
      const target = resolvePath(fromDirectory, specifier);
      if (!isInside(root, target)) return external(specifier, "outside-repository");

      const resolvedFile = viaTypeScript(specifier, fromAbs, config, kind);
      if (resolvedFile) return classifyResolvedFile(resolvedFile, specifier);

      // TypeScript only resolves code. A stylesheet, image or JSON file is
      // still a real file when the specifier names it exactly.
      const query = specifier.indexOf("?");
      if (query !== -1) {
        const base = resolvePath(fromDirectory, specifier.slice(0, query));
        const existing = isInside(root, base) ? classifyRepoPath(base) : null;
        if (existing) {
          return unresolved(
            "query-suffix",
            `${relativeTo(root, base)} exists, but a ?query asks a bundler for something derived from it, which the code alone doesn't say`,
          );
        }
      }
      return (
        classifyRepoPath(target) ??
        unresolved(
          "no-file",
          `nothing at ${relativeTo(root, target)}, with or without a source extension or index file`,
        )
      );
    }

    if (specifier.startsWith("/")) {
      return unresolved("absolute-path", "an absolute path; where it points depends on the bundler");
    }

    const scheme = /^([a-z][a-z0-9+.-]+):/i.exec(specifier);
    if (scheme) {
      return isBuiltin(specifier)
        ? external(specifier.slice("node:".length), "node-builtin")
        : external(`${scheme[1]}:`, "scheme");
    }

    // Node's require() never reads a tsconfig, and gives its own module for
    // a built-in's name even when an alias would find a file called that.
    if (kind === "require" && isBuiltin(specifier)) return external(specifier, "node-builtin");

    // Path aliases, baseUrl, package exports, #imports, and anything installed.
    const resolvedFile = viaTypeScript(specifier, fromAbs, config, kind);
    if (resolvedFile) return classifyResolvedFile(resolvedFile, specifier);

    const alias = matchPathAlias(specifier, config);
    if (alias) {
      for (const candidate of alias.candidates) {
        const existing = isInside(root, candidate) ? classifyRepoPath(candidate) : null;
        if (existing) return existing;
      }
      // Outside the root, the path is this machine's, not the repository's.
      const tried = alias.candidates.map((c) => (isInside(root, c) ? relativeTo(root, c) : "a path outside the repository"));
      return unresolved(
        "alias-no-file",
        `matches "${alias.pattern}" in ${config.path ?? "a config"}, but nothing at ${tried.join(" or ")}, with or without a source extension or index file`,
      );
    }

    if (specifier.startsWith("#")) {
      return unresolved("subpath-import", "no \"imports\" entry in the nearest package.json resolves it");
    }

    if (isBuiltin(specifier)) return external(specifier, "node-builtin");

    const name = packageName(specifier);
    if (name) {
      const local = localPackages.get(name);
      if (local) {
        return unresolved(
          "workspace-package",
          `names ${name}, the package at ${local.join(" and ")} in this repository, but nothing installed links it here and its package.json doesn't lead to a file on disk`,
        );
      }
      // With a baseUrl, "components/Button" may be the repository's own
      // folder rather than a package. If that folder is here, a failure is a
      // missing file, not an external import.
      const baseUrl = config.options.baseUrl;
      const first = specifier.split("/")[0];
      if (baseUrl && seenInRepo(`${toPosix(baseUrl)}/${first}`)) {
        return unresolved(
          "base-url-no-file",
          `${first} is in the repository under baseUrl from ${config.path ?? "a config"}, but nothing there matches ${specifier}`,
        );
      }
      return external(name, "package");
    }

    return unresolved(
      "unknown-specifier",
      `not a relative path or a package name, and no path alias ${config.path ? `in ${config.path} ` : ""}matches it`,
    );
  };

  return {
    resolve,
    configReports: () => [...configs.reports(), ...configProblems],
  };
}

function isRelative(specifier: string): boolean {
  return (
    specifier === "." ||
    specifier === ".." ||
    specifier.startsWith("./") ||
    specifier.startsWith("../")
  );
}

// npm's rules for names, which have been lowercase-only for years. Anything
// else that isn't relative ("@/x", "~/x", "$lib/x", "Link") is an alias or an
// import map: not provably a package, so it's reported rather than assumed.
const PACKAGE_NAME = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/;

function packageName(specifier: string): string | null {
  const parts = specifier.split("/");
  const name = specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
  return PACKAGE_NAME.test(name) ? name : null;
}

function packageAfterNodeModules(abs: string): string {
  const parts = abs.split("/");
  const at = parts.lastIndexOf("node_modules") + 1;
  return parts[at]?.startsWith("@") ? parts.slice(at, at + 2).join("/") : (parts[at] ?? abs);
}

/** Package names declared inside the repository, and where. */
function readLocalPackages(
  root: string,
  packageJsons: string[],
  problems: ConfigReport[],
): Map<string, string[]> {
  const packages = new Map<string, string[]>();
  for (const rel of packageJsons) {
    const text = readRepositoryFile(root, `${root}/${rel}`);
    if (text === undefined) {
      problems.push({ path: rel, problems: ["isn't a regular file inside the repository, so it wasn't read"] });
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      problems.push({
        path: rel,
        problems: [`couldn't be read as JSON: ${error instanceof Error ? error.message : String(error)}`],
      });
      continue;
    }
    if (typeof parsed !== "object" || parsed === null || !("name" in parsed)) continue;
    if (typeof parsed.name !== "string") continue;
    const directory = path.posix.dirname(rel);
    packages.set(parsed.name, [...(packages.get(parsed.name) ?? []), `${directory}/`]);
  }
  return packages;
}
