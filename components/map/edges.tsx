"use client";

import { BaseEdge, getBezierPath, type Edge, type EdgeProps } from "@xyflow/react";
import type { CSSProperties } from "react";
import type { EdgeTone } from "@/lib/map/view";

export type WireFlowEdge = Edge<{ tone: EdgeTone }, "wire">;
export type LoopFlowEdge = Edge<{ tone: EdgeTone }, "loop">;

// Colour only once something is selected, and then only for direction.
const STROKE: Record<EdgeTone, CSSProperties> = {
  rest: { stroke: "var(--color-wire)" },
  into: { stroke: "var(--color-incoming)", strokeWidth: 1.75 },
  "out-of": { stroke: "var(--color-outgoing)", strokeWidth: 1.75 },
  within: { stroke: "var(--color-ink-muted)", strokeWidth: 1.75 },
  dim: { stroke: "var(--color-wire)", opacity: 0.4 },
};

export function WireEdge({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, data }: EdgeProps<WireFlowEdge>) {
  const [path] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition });
  return <BaseEdge path={path} interactionWidth={0} style={STROKE[data?.tone ?? "rest"]} />;
}

/**
 * A line between two rows of the same panel. Both ends are on the panel's
 * right edge, so it bows out to the right, further the further apart the rows.
 */
export function LoopEdge({ sourceX, sourceY, targetX, targetY, data }: EdgeProps<LoopFlowEdge>) {
  const bow = 10 + Math.min(40, Math.abs(targetY - sourceY) * 0.25);
  const path = `M ${sourceX} ${sourceY} C ${sourceX + bow} ${sourceY}, ${targetX + bow} ${targetY}, ${targetX} ${targetY}`;
  return <BaseEdge path={path} interactionWidth={0} style={STROKE[data?.tone ?? "rest"]} />;
}
