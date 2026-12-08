import type { Edge, ParsedFile } from "@/parser/contract";
import { Explorer } from "./explorer";

// The analysis screen, three fixed columns: a rail of file categories, the
// map, and a detail pane. Later phases fill these; they don't move them.
export function MapShell(props: { repository: string; adapter: string; files: ParsedFile[]; edges: Edge[] }) {
  return (
    <div className="grid h-full grid-cols-[176px_minmax(0,1fr)_304px]">
      {/* All three columns: the rail, the map and the pane share what's picked. */}
      <Explorer {...props} />
    </div>
  );
}
