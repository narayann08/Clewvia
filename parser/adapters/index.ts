import type { Route, RouteGap, SkippedFile } from "../contract";
import { compareStrings } from "../paths";
import type { SourceText } from "../walk";
import { express } from "./express";
import { nestjs } from "./nestjs";
import { nextjs } from "./nextjs";
import { react } from "./react";
import type { Framework, Role } from "./taxonomy";
import { toolRole } from "./tooling";

// Framework knowledge lives behind this interface, so the parser never asks
// which framework it's looking at. An adapter is recognised or not, and then
// reads the repository's files for what its framework's conventions say.
export interface Adapter {
  /** Written into the output, so anything reading it knows whose conventions applied. */
  readonly name: Framework;
  /** Whether the repository at this absolute path uses the adapter's framework. */
  detects(root: string): boolean;
  /**
   * Every source file, with its text, and every file the walk found but
   * couldn't read. An adapter parses only what it needs, and treats a skipped
   * file as one that could say anything.
   */
  read(root: string, sources: readonly SourceText[], skipped: readonly SkippedFile[]): Conventions;
}

export interface Conventions {
  /** Files the framework loads itself, because of where they sit or what they're called. */
  entries: Set<string>;
  /** Files a convention names. One with no role is left out, never given a guessed one. */
  roles: Map<string, Role>;
  routes: Route[];
  routesNotExtracted: RouteGap[];
}

/** What's left when no framework is recognised: no framework conventions at all. */
export const noFramework: Adapter = {
  name: "none",
  detects: () => true,
  read: () => ({ entries: new Set(), roles: new Map(), routes: [], routesNotExtracted: [] }),
};

/**
 * Framework adapters, tried in this order; the first that recognises the
 * repository wins. Next.js and NestJS before Express, since a Next.js custom
 * server or a Nest app often lists express as well. Express before React: a
 * repository listing both has a server, and a React-only one has no reason to
 * list express. Next.js before React, since every Next.js app depends on React
 * too.
 */
const adapters: readonly Adapter[] = [nextjs, nestjs, express, react];

export function pickAdapter(root: string): Adapter {
  return adapters.find((adapter) => adapter.detects(root)) ?? noFramework;
}

/**
 * The adapter's conventions, plus the ones every repository has: config,
 * tests and type declarations, which tools load whatever the framework. A
 * tool's role outranks the framework's, so a controller's test is a test.
 */
export function readConventions(
  adapter: Adapter,
  root: string,
  sources: readonly SourceText[],
  skipped: readonly SkippedFile[],
  packageJsons: readonly string[],
): Conventions {
  const { entries, roles, routes, routesNotExtracted } = adapter.read(root, sources, skipped);
  const packageRoots = new Set(packageJsons.map((p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : ".")));
  for (const { path } of sources) {
    const role = toolRole(path, packageRoots);
    if (role === null) continue;
    entries.add(path);
    roles.set(path, role);
  }

  // A route a test declares belongs to the application the test builds, not
  // this one.
  const kept: Route[] = [];
  const seen = new Set<string>();
  for (const route of routes) {
    if (roles.get(route.file) === "test") {
      routesNotExtracted.push({ file: route.file, line: route.line, detail: "declared in a test" });
      continue;
    }
    const key = JSON.stringify([route.file, route.line, route.method, route.pattern]);
    if (!seen.has(key)) kept.push(route);
    seen.add(key);
  }

  // One declaration with two paths, in a test, is two routes but one gap.
  const gapSeen = new Set<string>();
  const gaps = routesNotExtracted.filter((gap) => {
    const key = JSON.stringify([gap.file, gap.line, gap.detail]);
    if (gapSeen.has(key)) return false;
    gapSeen.add(key);
    return true;
  });

  const byLine = (a: number | null, b: number | null) => (a ?? 0) - (b ?? 0);
  kept.sort(
    (a, b) =>
      compareStrings(a.pattern, b.pattern) ||
      compareStrings(a.method, b.method) ||
      compareStrings(a.file, b.file) ||
      byLine(a.line, b.line),
  );
  gaps.sort((a, b) => compareStrings(a.file, b.file) || byLine(a.line, b.line) || compareStrings(a.detail, b.detail));
  return { entries, roles, routes: kept, routesNotExtracted: gaps };
}
