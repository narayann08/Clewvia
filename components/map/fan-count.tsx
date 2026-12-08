import { incomingLabel, outgoingLabel } from "@/lib/map/layout";

/**
 * A count of files importing something ("in") or of files it imports ("out").
 * Each way has the colour a selection's lines take on the map, so the same
 * colour means the same direction on the map, on a node and in the pane.
 */
export function FanCount({ way, n }: { way: "in" | "out"; n: number }) {
  return way === "in" ? (
    <span className="text-incoming tabular-nums">{incomingLabel(n)}</span>
  ) : (
    <span className="text-outgoing tabular-nums">{outgoingLabel(n)}</span>
  );
}
