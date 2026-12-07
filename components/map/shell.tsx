import type { Edge, ParsedFile } from "@/parser/contract";
import { CATEGORY_SWATCH, countCategories } from "@/lib/map/categories";
import { DependencyMap } from "./dependency-map";

// The analysis screen, three fixed columns: a rail of file categories, the
// map, and a detail pane. Later phases fill these; they don't move them.
export function MapShell({ files, edges }: { files: ParsedFile[]; edges: Edge[] }) {
  return (
    <div className="grid h-full grid-cols-[176px_minmax(0,1fr)_304px]">
      <Rail files={files} />
      <DependencyMap files={files} edges={edges} />
      {/* Empty until phase 5 fills it. */}
      <aside aria-label="Details" className="border-l border-line bg-panel" />
    </div>
  );
}

// Nothing here is clickable yet, so nothing is drawn as if it were.
function Rail({ files }: { files: ParsedFile[] }) {
  const categories = countCategories(files.map((f) => f.path));
  return (
    <aside aria-label="File categories" className="overflow-y-auto border-r border-line bg-panel py-1.5">
      <h2 className="flex h-6 items-center px-3 text-xs text-ink-muted">
        Files
        <span className="ml-auto tabular-nums">{files.length}</span>
      </h2>
      <ul>
        {categories.map((c) => (
          <li key={c.id} className="flex h-6 items-center gap-2 px-3">
            <span aria-hidden className={`size-2 shrink-0 rounded-[2px] ${CATEGORY_SWATCH[c.id]}`} />
            {c.name}
            <span className="ml-auto text-ink-muted tabular-nums">{c.count}</span>
          </li>
        ))}
      </ul>
    </aside>
  );
}
