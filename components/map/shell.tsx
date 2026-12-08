import { RerunButton } from "@/components/analyses/rerun-button";
import { Explorer, type ExplorerProps } from "./explorer";

export interface MapShellProps extends ExplorerProps {
  analysisId: string;
  /** The commit the map was read from. */
  commit: string;
}

// The analysis screen. A bar saying what was read and at which commit, there
// whatever is selected, over three fixed columns: a rail of file categories,
// the map, and a detail pane. Later phases fill the columns; they don't move
// them.
export function MapShell({ analysisId, commit, ...explorer }: MapShellProps) {
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-8 shrink-0 items-center gap-3 border-b border-line bg-panel px-3 text-xs">
        <h1 className="truncate font-mono font-semibold" title={explorer.repository}>
          {explorer.repository}
        </h1>
        <span className="shrink-0 font-mono text-ink-muted" title={commit}>
          {commit.slice(0, 7)}
        </span>
        <div className="ml-auto shrink-0">
          <RerunButton analysisId={analysisId} />
        </div>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-[176px_minmax(0,1fr)_304px]">
        {/* All three columns: the rail, the map and the pane share what's picked. */}
        <Explorer {...explorer} />
      </div>
    </div>
  );
}
