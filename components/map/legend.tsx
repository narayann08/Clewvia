import { TINT, TINT_STEPS } from "@/lib/map/tint";

/** Room a fitted map leaves along the bottom, so the legend covers none of it. */
export const LEGEND_HEIGHT = 40;

/** What a folder's tint says: the five steps, and how many files importing it each starts at. */
export function Legend() {
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 flex h-7 items-center gap-2 rounded-lg border border-line bg-panel pr-1 pl-3 text-[12px] text-ink-muted">
      <span className="max-lg:hidden">Files importing a folder</span>
      {/* Just past the phone's layout the map is at its narrowest, with room for the steps alone. */}
      <span className="whitespace-nowrap lg:hidden md:max-[50rem]:sr-only">Imported by</span>
      <ul className="flex overflow-hidden rounded-[4px] border border-ink/15 tabular-nums">
        {TINT_STEPS.map((from, i) => (
          <li key={from} className={`flex h-5 min-w-7 items-center justify-center px-1 text-ink ${TINT[i]}`}>
            {from}
            {i === TINT_STEPS.length - 1 && "+"}
          </li>
        ))}
      </ul>
    </div>
  );
}
