"use client";

import { useId, useMemo, useState } from "react";
import { findFiles } from "@/lib/map/search";

const LISTED = 12;
const count = new Intl.NumberFormat("en-US");

// Finds a file on the map by typing part of its path. The list hangs over the
// map rather than pushing it, and is gone once something is picked.
export function FileSearch({
  paths,
  swatch,
  pick,
}: {
  paths: readonly string[];
  /** The swatch class for a file's category. */
  swatch(path: string): string;
  pick(path: string): void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  /** Which of the listed files Enter picks. */
  const [at, setAt] = useState(0);
  const found = useMemo(() => findFiles(paths, query, LISTED), [paths, query]);
  const showing = open && found !== null;
  const current = found?.paths[at];

  const choose = (path: string) => {
    setQuery("");
    setOpen(false);
    pick(path);
  };

  return (
    <div
      className="relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <input
        type="text"
        role="combobox"
        aria-label="Find a file"
        aria-autocomplete="list"
        aria-expanded={showing}
        aria-controls={`${id}-list`}
        aria-activedescendant={showing && current !== undefined ? `${id}-${at}` : undefined}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        placeholder="Find a file"
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setAt(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setQuery("");
            setOpen(false);
          } else if (showing && e.key === "ArrowDown") {
            e.preventDefault();
            setAt((n) => Math.min(n + 1, Math.max((found?.paths.length ?? 0) - 1, 0)));
          } else if (showing && e.key === "ArrowUp") {
            e.preventDefault();
            setAt((n) => Math.max(n - 1, 0));
          } else if (showing && e.key === "Enter" && current !== undefined) {
            e.preventDefault();
            choose(current);
          }
        }}
        // 16px on a phone, where iOS zooms the page into anything smaller.
        className="h-8 w-full rounded-lg border border-line bg-canvas px-2 font-mono text-[12px] placeholder:font-sans placeholder:text-ink-muted max-md:text-base"
      />
      {showing && (
        <div className="absolute top-full left-0 z-20 mt-1 w-[26rem] max-w-[calc(100vw-1rem)] overflow-hidden rounded-lg border border-line bg-panel py-1 text-[12px] shadow-window">
          <ul id={`${id}-list`} role="listbox" aria-label="Files found">
            {found.paths.map((path, i) => {
              const slash = path.lastIndexOf("/");
              return (
                <li
                  key={path}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === at}
                  title={path}
                  // The press would otherwise take the focus first, and close the list under itself.
                  onPointerDown={(e) => e.preventDefault()}
                  onPointerMove={() => setAt(i)}
                  onClick={() => choose(path)}
                  className={`flex h-7 cursor-pointer items-center gap-2 px-3 ${i === at ? "bg-raised" : ""}`}
                >
                  <span aria-hidden className={`size-2 shrink-0 rounded-xs ${swatch(path)}`} />
                  <span className="flex min-w-0 font-mono">
                    <span className="min-w-0 shrink-[100000] truncate text-ink-muted">{path.slice(0, slash + 1)}</span>
                    <span className="min-w-0 truncate">{path.slice(slash + 1)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
          {found.total === 0 ? (
            <p role="status" className="px-3 py-1.5 text-ink-muted">
              No file on this map has that in its path.
            </p>
          ) : (
            found.total > found.paths.length && (
              <p className="px-3 py-1.5 text-ink-muted tabular-nums">
                {count.format(found.total - found.paths.length)} more. Type more of the path to narrow it.
              </p>
            )
          )}
        </div>
      )}
    </div>
  );
}
