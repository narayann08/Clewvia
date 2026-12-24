"use client";

import { useState, type ReactNode } from "react";
import type { Gaps } from "@/lib/map/coverage";
import type { NotExtractedReason } from "@/lib/pipeline/archive";
import type { UnresolvedReason } from "@/parser/contract";
import { LooseEndIcon } from "@/components/ui/icons";

// Above the map whenever the map is missing something. Closed, it is one line
// that still gives the figure, so a map that is partly drawn can never pass
// for a whole one. Open, it says what's missing and why.

const UNRESOLVED: Record<UnresolvedReason, string> = {
  "non-literal": "Not a fixed string, so it could name any file",
  "no-file": "No file at that path",
  "case-mismatch": "Letter case doesn't match the file's",
  "query-suffix": "A query suffix on the path",
  "absolute-path": "An absolute path",
  "alias-no-file": "An alias that leads to no file",
  "base-url-no-file": "A baseUrl path that leads to no file",
  "workspace-package": "A package from this repository's workspace",
  "subpath-import": "A subpath import (#…)",
  "unknown-specifier": "A form of path the parser doesn't recognise",
  "shadowed-require": "A require() in a file that declares or assigns its own require",
};

const NOT_EXTRACTED: Record<NotExtractedReason, string> = {
  link: "Links",
  name: "Names the server can't store",
  "case-collision": "Names differing only in letter case",
  unsupported: "Entries of a kind that isn't unpacked",
};

const EXAMPLES = 3;
const LISTED = 10;
const count = new Intl.NumberFormat("en-US");

export function CoverageBanner({ gaps }: { gaps: Gaps }) {
  const [open, setOpen] = useState(false);
  if (!gaps.partial) return null;

  const notFollowed = gaps.unresolved.length + gaps.toUnread.length;
  const parts = [
    notFollowed > 0 && `${count.format(notFollowed)} ${notFollowed === 1 ? "import" : "imports"} not followed`,
    gaps.unreadFiles.length > 0 &&
      `${count.format(gaps.unreadFiles.length)} ${gaps.unreadFiles.length === 1 ? "file" : "files"} not read`,
    gaps.notExtracted.length > 0 &&
      `${count.format(gaps.notExtracted.length)} archive ${gaps.notExtracted.length === 1 ? "entry" : "entries"} not unpacked`,
  ].filter((part) => part !== false);

  return (
    <div className="border-b border-line bg-raised text-[13px]">
      <div className="flex h-10 items-center gap-2 px-4">
        {notFollowed > 0 && <LooseEndIcon />}
        <span className="shrink-0 font-medium">Partial map</span>
        <span className="min-w-0 truncate text-ink-muted">
          {gaps.percent === null ? (
            "no imports inside the repository to follow"
          ) : (
            <>
              <span className="font-medium text-ink tabular-nums">{gaps.percent}%</span> of the{" "}
              {count.format(gaps.inside)} imports inside the repository followed to a file
            </>
          )}
          {parts.length > 0 && <> · {parts.join(" · ")}</>}
        </span>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="ml-auto shrink-0 rounded-sm text-accent hover:underline"
        >
          {open ? "Hide" : "Why"}
        </button>
      </div>
      {open && (
        <div className="max-h-72 overflow-y-auto border-t border-line px-4 pt-3 pb-1 leading-5">
          {gaps.unresolved.length > 0 && (
            <Group title="Imports the parser couldn't follow" total={gaps.unresolved.length}>
              {[...groupBy(gaps.unresolved, (u) => u.reason)].map(([reason, imports]) => (
                <li key={reason} className="pb-1">
                  <p>
                    {UNRESOLVED[reason]} <span className="text-ink-muted tabular-nums">{count.format(imports.length)}</span>
                  </p>
                  {imports.slice(0, EXAMPLES).map((u) => (
                    <p key={`${u.from}:${u.line}:${u.specifier}`} className="pl-4 font-mono text-[12px] break-all text-ink-muted">
                      {u.from}:{u.line} {u.specifier}
                    </p>
                  ))}
                  {imports.length > EXAMPLES && (
                    <p className="pl-4 text-ink-muted">and {count.format(imports.length - EXAMPLES)} more</p>
                  )}
                </li>
              ))}
            </Group>
          )}
          {gaps.toUnread.length > 0 && (
            <Group title="Imports of a file the parser couldn't read" total={gaps.toUnread.length}>
              <li className="text-ink-muted">Each reaches one of the files below, whose own imports are missing.</li>
            </Group>
          )}
          {gaps.unreadFiles.length > 0 && (
            <Group title="Files not read" total={gaps.unreadFiles.length}>
              {gaps.unreadFiles.slice(0, LISTED).map((f) => (
                <li key={f.path}>
                  <span className="font-mono text-[12px]">{f.path}</span> <span className="text-ink-muted">{f.detail}</span>
                </li>
              ))}
              {gaps.unreadFiles.length > LISTED && (
                <li className="text-ink-muted">and {count.format(gaps.unreadFiles.length - LISTED)} more</li>
              )}
            </Group>
          )}
          {gaps.notExtracted.length > 0 && (
            <Group title="In the repository, never unpacked for the parser" total={gaps.notExtracted.length}>
              {[...groupBy(gaps.notExtracted, (n) => n.reason)].map(([reason, entries]) => (
                <li key={reason} className="pb-1">
                  <p>
                    {NOT_EXTRACTED[reason]} <span className="text-ink-muted tabular-nums">{count.format(entries.length)}</span>
                  </p>
                  {entries.slice(0, EXAMPLES).map((n) => (
                    <p key={n.path} className="pl-4 text-ink-muted">
                      <span className="font-mono text-[12px]">{n.path}</span> {n.detail}
                    </p>
                  ))}
                  {entries.length > EXAMPLES && (
                    <p className="pl-4 text-ink-muted">and {count.format(entries.length - EXAMPLES)} more</p>
                  )}
                </li>
              ))}
            </Group>
          )}
        </div>
      )}
    </div>
  );
}

function Group({ title, total, children }: { title: string; total: number; children: ReactNode }) {
  return (
    <section className="pb-3">
      <h3 className="pb-1 font-medium">
        {title} <span className="font-normal text-ink-muted tabular-nums">{count.format(total)}</span>
      </h3>
      <ul>{children}</ul>
    </section>
  );
}

function groupBy<T, K>(items: readonly T[], key: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group) group.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}
