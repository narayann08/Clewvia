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
    <aside aria-label="File categories" className="overflow-y-auto border-r border-line bg-panel py-1.5">
      <h2 className="flex h-6 items-center gap-1 px-3 text-xs text-ink-muted">
        Categories
        <span aria-hidden>·</span>
        <span className="tabular-nums">{files} files</span>
      </h2>
      <ul>
        {categories.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              aria-pressed={lens === c.id}
              disabled={c.count === 0}
              onClick={() => pick(c.id)}
              className={`flex h-6 w-full items-center gap-2 px-3 text-left disabled:text-ink-muted ${
                lens === c.id ? "bg-accent/15" : "enabled:hover:bg-raised"
              }`}
            >
              <span aria-hidden className={`size-2 shrink-0 rounded-[2px] ${swatchClass(framework, c.id)}`} />
              {c.name}
              <span className="ml-auto text-ink-muted tabular-nums">{c.count}</span>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
