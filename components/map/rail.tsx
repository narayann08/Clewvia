"use client";

import { swatchClass, type Category, type CategoryId } from "@/lib/map/categories";
import type { Framework } from "@/parser/adapters/taxonomy";
import { FileSearch } from "./file-search";

export interface RailProps {
  framework: Framework;
  /** Every file on the map. */
  paths: readonly string[];
  /** The swatch class for a file's category. */
  swatch(path: string): string;
  /** A file picked from the search. */
  find(path: string): void;
  /** Every one of the framework's categories, in rail order, empty ones included. */
  categories: readonly Category[];
  /** The category whose files the map is showing at full strength, if any. */
  lens: CategoryId | null;
  /** Picking the category already picked puts the lens away. */
  pick(id: CategoryId): void;
}

// The left column: a way to a file by name, then kinds of file, each a lens on
// the map. A lens dims what
// isn't in it rather than hiding it, so the map keeps its shape. An empty
// category has nothing to show, so it can't be picked.
export function Rail({ framework, paths, swatch, find, categories, lens, pick }: RailProps) {
  return (
    <aside
      aria-label="Files"
      className="flex min-h-0 flex-col border-r border-line bg-panel max-md:flex-row max-md:items-center max-md:border-r-0 max-md:border-b"
    >
      {/* Outside what scrolls, which would cut its list off. */}
      <div className="shrink-0 px-2 pt-3 max-md:w-36 max-md:py-2">
        <FileSearch paths={paths} swatch={swatch} pick={find} />
      </div>
      <h2 className="flex h-11 shrink-0 items-center justify-between px-4 text-[13px] text-ink-muted max-md:hidden">
        Categories
        <span className="tabular-nums">{paths.length} files</span>
      </h2>
      <ul className="min-h-0 space-y-0.5 overflow-y-auto px-2 pb-2 max-md:flex max-md:min-w-0 max-md:gap-1 max-md:space-y-0 max-md:overflow-x-auto max-md:py-2 max-md:pl-0">
        {categories.map((c) => (
          <li key={c.id} className={c.count === 0 ? "max-md:hidden" : "max-md:shrink-0"}>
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
