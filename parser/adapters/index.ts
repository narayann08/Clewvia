import { nextjs } from "./nextjs";
import { loadedByTool } from "./tooling";

// Framework knowledge lives behind this interface, so the parser never asks
// which framework it's looking at. An adapter only gets the methods a phase
// has needed so far: being recognised, and naming the files its framework
// loads without anything importing them.
export interface Adapter {
  /** Written into the output, so anything reading it knows whose conventions applied. */
  readonly name: string;
  /** Whether the repository at this absolute path uses the adapter's framework. */
  detects(root: string): boolean;
  /**
   * Which of these files the framework loads itself, because of where they
   * sit or what they're called. Paths are relative to the root.
   */
  entries(root: string, paths: readonly string[]): Set<string>;
}

/** What's left when no framework is recognised: no framework conventions at all. */
export const noFramework: Adapter = {
  name: "none",
  detects: () => true,
  entries: () => new Set(),
};

/** Framework adapters, tried in order; the first that recognises the repository wins. */
const adapters: readonly Adapter[] = [nextjs];

export function pickAdapter(root: string): Adapter {
  return adapters.find((adapter) => adapter.detects(root)) ?? noFramework;
}

/**
 * Files something loads by convention rather than by an import: the
 * framework's own, plus config, tests and type declarations, which tools load
 * whatever the framework.
 */
export function entryPoints(
  adapter: Adapter,
  root: string,
  paths: readonly string[],
  packageJsons: readonly string[],
): Set<string> {
  const entries = adapter.entries(root, paths);
  const packageRoots = new Set(packageJsons.map((p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : ".")));
  for (const path of paths) if (loadedByTool(path, packageRoots)) entries.add(path);
  return entries;
}
