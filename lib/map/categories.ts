import { MODEL_ROLES, PRIMARY, RAIL, ROLE_NAME, type Framework, type Role } from "@/parser/adapters/taxonomy";

// What sort of file something is, for the rail and the swatches on the map:
// the role a convention gave it, failing that the model's label, or none. The
// names and their order come from the taxonomy, which is plain data, so none
// of the parser reaches the browser.

export type CategoryId = Role | "unclassified";

export interface Category {
  id: CategoryId;
  name: string;
  count: number;
}

export function categoryOf(role: Role | null): CategoryId {
  return role ?? "unclassified";
}

export function categoryName(id: CategoryId): string {
  return id === "unclassified" ? "Unclassified" : ROLE_NAME[id];
}

// Tailwind classes written out, so the scanner sees each one. The colours are
// theme tokens in globals.css.
const PRIMARY_SWATCH = ["bg-kind-1", "bg-kind-2", "bg-kind-3", "bg-kind-4"] as const;

/**
 * A framework's primary categories each get a colour, in rail order; every
 * other role shares one grey. An unclassified file gets an outline: no
 * colour, because nothing is known about it.
 */
export function swatchClass(framework: Framework, id: CategoryId): string {
  if (id === "unclassified") return "border border-ink-muted";
  return PRIMARY_SWATCH[PRIMARY[framework].indexOf(id)] ?? "bg-kind-other";
}

/**
 * The framework's categories in rail order, each with how many of these files
 * have it, then the unclassified ones. Empty categories are dropped unless
 * `keepEmpty`: the rail lists every one at 0, so each keeps its place from one
 * repository of a framework to the next.
 *
 * A label the framework has no category for, such as a service in a React
 * repository, is listed after the framework's own, and only when a file has it.
 */
export function countCategories(
  framework: Framework,
  roles: readonly (Role | null)[],
  keepEmpty = false,
): Category[] {
  const counts = new Map<CategoryId, number>();
  for (const role of roles) {
    const id = categoryOf(role);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const rail: readonly CategoryId[] = RAIL[framework];
  const labelled = MODEL_ROLES.filter((role) => !rail.includes(role) && counts.has(role));
  const order: readonly CategoryId[] = [...rail, ...labelled, "unclassified"];
  for (const id of counts.keys()) {
    // The parser's own check rules this out; drawn anyway, the file would
    // silently drop out of every count.
    if (!order.includes(id)) throw new Error(`${framework} has no category ${id}`);
  }
  return order
    .filter((id) => keepEmpty || counts.has(id))
    .map((id) => ({ id, name: categoryName(id), count: counts.get(id) ?? 0 }));
}
