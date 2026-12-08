// What sort of file something is, for the rail and the swatches on the map.
//
// No adapter recognises a framework yet, so the only thing that can be said
// about a file without guessing is what its extension says. Phase 8 replaces
// these with the roles adapters assign.

export const CATEGORIES = [
  { id: "ts", name: "TypeScript" },
  { id: "tsx", name: "TSX" },
  { id: "js", name: "JavaScript" },
  { id: "jsx", name: "JSX" },
  { id: "dts", name: "Declarations" },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]["id"];

// Tailwind classes rather than computed names, so the scanner sees each one.
// The colours themselves are theme tokens in globals.css.
export const CATEGORY_SWATCH: Record<CategoryId, string> = {
  ts: "bg-kind-ts",
  tsx: "bg-kind-tsx",
  js: "bg-kind-js",
  jsx: "bg-kind-jsx",
  dts: "bg-kind-dts",
};

// Declarations first: ".d.ts" also ends in ".ts".
const BY_SUFFIX: readonly (readonly [string, CategoryId])[] = [
  [".d.ts", "dts"],
  [".d.mts", "dts"],
  [".d.cts", "dts"],
  [".ts", "ts"],
  [".mts", "ts"],
  [".cts", "ts"],
  [".tsx", "tsx"],
  [".js", "js"],
  [".mjs", "js"],
  [".cjs", "js"],
  [".jsx", "jsx"],
];

/**
 * Throws for an extension the parser never emits, rather than putting the file
 * in a bucket it doesn't belong to.
 */
export function categoryOf(path: string): CategoryId {
  for (const [suffix, id] of BY_SUFFIX) if (path.endsWith(suffix)) return id;
  throw new Error(`No category for ${path}: the parser only emits TypeScript and JavaScript files`);
}

export function categoryName(id: CategoryId): string {
  const category = CATEGORIES.find((c) => c.id === id);
  if (category === undefined) throw new Error(`No category ${id}`);
  return category.name;
}

/** Every category in rail order with how many files are in it, empty ones dropped. */
export function countCategories(paths: readonly string[]): { id: CategoryId; name: string; count: number }[] {
  const counts = new Map<CategoryId, number>();
  for (const path of paths) {
    const id = categoryOf(path);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return CATEGORIES.filter((c) => counts.has(c.id)).map((c) => ({ ...c, count: counts.get(c.id) ?? 0 }));
}
