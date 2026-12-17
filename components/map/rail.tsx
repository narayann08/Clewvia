"use client";

import { swatchClass, type Category, type CategoryId } from "@/lib/map/categories";
import type { Framework } from "@/parser/adapters/taxonomy";

export interface RailProps {
  framework: Framework;
  /** How many files the repository has in all. */
  files: number;
  /** Every one of the framework's categories, in rail order, empty ones included. */
  categories: readonly Category[];
  /** The category whose files the map is showing at full strength, if any. */
  lens: CategoryId | null;
  /** Picking the category already picked puts the lens away. */
  pick(id: CategoryId): void;
}

// The left column: kinds of file, each a lens on the map. A lens dims what
// isn't in it rather than hiding it, so the map keeps its shape. An empty
// category has nothing to show, so it can't be picked.
export function Rail({ framework, files, categories, lens, pick }: RailProps) {
  return (
    <aside aria-label="File categories" className="overflow-y-auto border-r border-line bg-panel px-2 pb-2 max-md:overflow-x-auto max-md:border-r-0 max-md:border-b max-md:py-2">
      <h2 className="flex h-12 items-center justify-between px-2 text-[13px] text-ink-muted max-md:hidden">
        Categories
        <span className="tabular-nums">{files} files</span>
      </h2>
      <ul className="space-y-0.5 max-md:flex max-md:w-max max-md:gap-1 max-md:space-y-0">
        {categories.map((c) => (
          <li key={c.id} className={c.count === 0 ? "max-md:hidden" : ""}>
            <button
              type="button"
              aria-pressed={lens === c.id}
              disabled={c.count === 0}
              onClick={() => pick(c.id)}
              className={`ring-inside flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-left whitespace-nowrap disabled:text-ink-muted max-md:border max-md:border-line ${
                lens === c.id ? "bg-accent/15 font-medium" : "enabled:hover:bg-raised"
              }`}
            >
              <span aria-hidden className={`size-2.5 shrink-0 rounded-[3px] ${swatchClass(framework, c.id)}`} />
              {c.name}
              <span className="ml-auto font-normal text-ink-muted tabular-nums">{c.count}</span>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
