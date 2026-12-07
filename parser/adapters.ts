// Framework knowledge lives behind this interface, so the parser never asks
// which framework it's looking at. An adapter only gets the methods its own
// phase needs; for now that's being recognised.
export interface Adapter {
  /** Written into the output, so anything reading it knows whose conventions applied. */
  readonly name: string;
  /** Whether the repository at this absolute path uses the adapter's framework. */
  detects(root: string): boolean;
}

/** What's left when no framework is recognised: no conventions at all. */
export const noFramework: Adapter = {
  name: "none",
  detects: () => true,
};

/** Framework adapters, tried in order. None exist yet. */
const adapters: readonly Adapter[] = [];

export function pickAdapter(root: string): Adapter {
  return adapters.find((adapter) => adapter.detects(root)) ?? noFramework;
}
