// How strongly a folder is tinted on the map: by how many files elsewhere
// import it, in five steps, the way a relief map colours ground. The steps
// widen as they climb, because a folder thirty files lean on differs from one
// ten do about as much as ten differs from four.

/** The fewest importers each step starts at. The map's legend reads these. */
export const TINT_STEPS = [0, 1, 4, 10, 30] as const;

// Tailwind classes written out, so the scanner sees each one. The colours are
// theme tokens in globals.css.
export const TINT = ["bg-tint-0", "bg-tint-1", "bg-tint-2", "bg-tint-3", "bg-tint-4"] as const;

export function tintClass(fanIn: number): string {
  return TINT[TINT_STEPS.findLastIndex((step) => fanIn >= step)] ?? TINT[0];
}
