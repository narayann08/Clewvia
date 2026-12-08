"use client";

import "@xyflow/react/dist/base.css";
import {
  getViewportForBounds,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type EdgeTypes,
  type NodeTypes,
} from "@xyflow/react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Edge, ParsedFile } from "@/parser/contract";
import { foldFolders } from "@/lib/map/fold";
import { layoutView, type MapLayout } from "@/lib/map/layout";
import {
  buildView,
  groupFans,
  groupIndex,
  handleId,
  lightUp,
  MORE_ROW,
  type Selection,
  type Tone,
} from "@/lib/map/view";
import { LoopEdge, WireEdge, type LoopFlowEdge, type WireFlowEdge } from "./edges";
import {
  FolderNodeView,
  MapActionsContext,
  PanelNodeView,
  type FolderFlowNode,
  type MapActions,
  type PanelFlowNode,
} from "./nodes";

const nodeTypes = { folder: FolderNodeView, panel: PanelNodeView } satisfies NodeTypes;
const edgeTypes = { wire: WireEdge, loop: LoopEdge } satisfies EdgeTypes;

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 2;
// Pixels: React Flow 13 reads a bare number as px, not as a fraction.
const FIT_PADDING = 24;

export function DependencyMap(props: { files: ParsedFile[]; edges: Edge[] }) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}

function Canvas({ files, edges }: { files: ParsedFile[]; edges: Edge[] }) {
  const folding = useMemo(() => foldFolders(files), [files]);
  const fans = useMemo(() => groupFans(folding, edges), [folding, edges]);
  const groupOf = useMemo(() => groupIndex(folding), [folding]);

  // Each open folder, and which page of its files it's showing.
  const [open, setOpen] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [selection, setSelection] = useState<Selection>(null);

  const view = useMemo(() => buildView(files, edges, folding, fans, open), [files, edges, folding, fans, open]);
  const layout = useMemo(() => layoutView(view), [view]);
  const lighting = useMemo(() => lightUp(view, selection, groupOf), [view, selection, groupOf]);

  const nodes = useMemo(
    () =>
      layout.placed.map((p): FolderFlowNode | PanelFlowNode => {
        // React Flow turns pointer events off on a node that is neither
        // selectable nor draggable, which would swallow every click on the
        // buttons inside it. Selection and opening are ours, so turn them back on.
        const base = {
          id: p.node.id,
          position: { x: p.x, y: p.y },
          width: p.width,
          height: p.height,
          style: { pointerEvents: "all" as const },
        };
        if (p.node.kind === "folder") {
          return { ...base, type: "folder", data: { node: p.node, tone: lighting.node(p.node.id) } };
        }
        const node = p.node;
        const rowTones: Record<string, Tone> = {};
        for (const row of [...node.rows.map((r) => r.row), MORE_ROW]) {
          rowTones[row] = lighting.endpoint({ node: node.id, row });
        }
        return { ...base, type: "panel", data: { node, tone: lighting.node(node.id), rowTones } };
      }),
    [layout, lighting],
  );

  const flowEdges = useMemo(
    () =>
      view.edges
        .map((e): WireFlowEdge | LoopFlowEdge => ({
          id: e.id,
          type: e.internal ? "loop" : "wire",
          source: e.source.node,
          sourceHandle: handleId("out", e.source.row),
          target: e.target.node,
          targetHandle: handleId(e.internal ? "loop" : "in", e.target.row),
          data: { tone: lighting.edge(e.id) },
        }))
        // Drawn in order, so lines still at full strength go on top of dimmed ones.
        .sort((a, b) => Number(a.data?.tone !== "dim") - Number(b.data?.tone !== "dim")),
    [view, lighting],
  );

  const wrapper = useRef<HTMLDivElement>(null);
  const { setViewport, getZoom } = useReactFlow();

  /** Fits the whole map, never zooming in past maxZoom. */
  const fit = useCallback(
    (bounds: MapLayout["bounds"], maxZoom: number) => {
      const el = wrapper.current;
      if (el === null) return;
      void setViewport(getViewportForBounds(bounds, el.clientWidth, el.clientHeight, MIN_ZOOM, maxZoom, FIT_PADDING));
    },
    [setViewport],
  );

  // Opening or closing a folder asks for a refit by leaving the zoom it was
  // clicked at here. The refit runs after the render that change produced, so
  // it reads that render's layout, never the one before the click, and it may
  // zoom out to fit but never in past where the person was.
  const refitFrom = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (refitFrom.current === null) return;
    fit(layout.bounds, refitFrom.current);
    refitFrom.current = null;
  }, [layout, fit]);

  const actions = useMemo<MapActions>(
    () => ({
      open(folder) {
        refitFrom.current = getZoom();
        setOpen((current) => new Map(current).set(folder, 0));
        setSelection({ kind: "folder", folder });
      },
      close(folder) {
        refitFrom.current = getZoom();
        setOpen((current) => {
          const next = new Map(current);
          next.delete(folder);
          return next;
        });
        // A row that's about to disappear hands the selection to its folder.
        setSelection((current) =>
          current?.kind === "file" && groupOf.get(current.path) === folder ? { kind: "folder", folder } : current,
        );
      },
      // No refit: every page of a panel is the same size, so nothing else moves.
      showPage(folder, page) {
        setOpen((current) => (current.has(folder) ? new Map(current).set(folder, page) : current));
      },
      selectFile(path) {
        setSelection({ kind: "file", path });
      },
    }),
    [getZoom, groupOf],
  );

  return (
    <div ref={wrapper} className="h-full min-w-0">
      <MapActionsContext value={actions}>
        <ReactFlow
          nodes={nodes}
          edges={flowEdges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onInit={() => fit(layout.bounds, 1)}
          onPaneClick={() => setSelection(null)}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          zoomOnDoubleClick={false}
          deleteKeyCode={null}
          selectionKeyCode={null}
          multiSelectionKeyCode={null}
          minZoom={MIN_ZOOM}
          maxZoom={MAX_ZOOM}
        />
      </MapActionsContext>
    </div>
  );
}
