"use client";

import { CATEGORY_SWATCH, type CategoryId } from "@/lib/map/categories";

export interface RailProps {
  /** How many files the repository has in all. */
  files: number;
  /** Rail order, empty categories already dropped. */
  categories: readonly { id: CategoryId; name: string; count: number }[];
  /** The category whose files the map is showing at full strength, if any. */
  lens: CategoryId | null;
  /** Picking the category already picked puts the lens away. */
  pick(id: CategoryId): void;
}

// The left column: kinds of file, each a lens on the map. A lens dims what
// isn't in it rather than hiding it, so the map keeps its shape.
export function Rail({ files, categories, lens, pick }: RailProps) {
  return (
    <aside aria-label="File categories" className="overflow-y-auto border-r border-line bg-panel py-1.5">
      <h2 className="flex h-6 items-center px-3 text-xs text-ink-muted">
        Files
        <span className="ml-auto tabular-nums">{files}</span>
      </h2>
      <ul>
        {categories.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              aria-pressed={lens === c.id}
              onClick={() => pick(c.id)}
              className={`flex h-6 w-full items-center gap-2 px-3 text-left ${
                lens === c.id ? "bg-accent/15" : "hover:bg-raised"
              }`}
            >
              <span aria-hidden className={`size-2 shrink-0 rounded-[2px] ${CATEGORY_SWATCH[c.id]}`} />
              {c.name}
              <span className="ml-auto text-ink-muted tabular-nums">{c.count}</span>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
