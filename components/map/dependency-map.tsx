"use client";

import "@xyflow/react/dist/base.css";
import {
  getViewportForBounds,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type EdgeTypes,
  type NodeTypes,
  type Viewport,
} from "@xyflow/react";
import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { layoutView, selectedPoint } from "@/lib/map/layout";
import type { Framework } from "@/parser/adapters/taxonomy";
import { handleId, lightUp, MORE_ROW, type MapView, type Marked, type Selection, type Tone } from "@/lib/map/view";
import { LEGEND_HEIGHT } from "./legend";
import { LoopEdge, WireEdge, type LoopFlowEdge, type WireFlowEdge } from "./edges";
import {
  FolderNodeView,
  FrameworkContext,
  LinkedEndpointContext,
  MapActionsContext,
  PanelNodeView,
  type FolderFlowNode,
  type MapActions,
  type PanelFlowNode,
  ToggledRefContext,
} from "./nodes";

const nodeTypes = { folder: FolderNodeView, panel: PanelNodeView } satisfies NodeTypes;
const edgeTypes = { wire: WireEdge, loop: LoopEdge } satisfies EdgeTypes;

/** The smallest a narrow screen starts at. Zooming further out by hand still works. */
const NARROW_ZOOM = 0.8;
/** Below this the page is in its phone layout, with the map across all of it: Tailwind's md. */
const PHONE_LAYOUT = "(width < 48rem)";
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 2;
// Pixels: React Flow 13 reads a bare number as px, not as a fraction.
const FIT_PADDING = 24;

export interface DependencyMapProps {
  framework: Framework;
  view: MapView;
  selection: Selection;
  groupOf: ReadonlyMap<string, string>;
  /** The files of the category picked in the rail; null when none is. */
  lens: ReadonlySet<string> | null;
  /** With a lens, how many of each group's files it holds, by folder. */
  matched: ReadonlyMap<string, number> | null;
  actions: MapActions;
  /** The endpoint showing what the pointer is on in the detail pane. */
  linked: string | null;
  /** A pull request's changed files and their reach, while one is shown. */
  marked: Marked | null;
}

// Draws a view. What's open and selected is held by whoever owns the detail
// pane too; the map only owns where the camera is.
export function DependencyMap(props: DependencyMapProps) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}

function Canvas({ framework, view, selection, groupOf, lens, matched, actions, linked, marked }: DependencyMapProps) {
  // The layout reads the view alone, so picking a lens or a selection only
  // changes how strongly things are drawn, never where.
  const layout = useMemo(() => layoutView(view), [view]);
  const lighting = useMemo(
    () => lightUp(view, selection, groupOf, lens, marked),
    [view, selection, groupOf, lens, marked],
  );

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
        const count = matched?.get(p.node.folder) ?? null;
        if (p.node.kind === "folder") {
          return { ...base, type: "folder", data: { node: p.node, tone: lighting.node(p.node.id), matched: count } };
        }
        const node = p.node;
        const rowTones: Record<string, Tone> = {};
        for (const row of [...node.rows.map((r) => r.row), MORE_ROW]) {
          rowTones[row] = lighting.endpoint({ node: node.id, row });
        }
        return { ...base, type: "panel", data: { node, tone: lighting.node(node.id), rowTones, matched: count } };
      }),
    [layout, lighting, matched],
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
  const toggledRef = useRef<string | null>(null);
  const { setViewport, getViewport } = useReactFlow();

  // Where the camera goes: the whole map, never zoomed in past `maxZoom`, or
  // where it is now. Then, if what's selected would be off screen, it's
  // brought to the middle at the same zoom. A phone never shows a whole map,
  // and a file can be picked from the search, a list or a link, by somebody
  // who isn't looking at where it is.
  const look = useCallback(
    (from: { maxZoom: number } | "here") => {
      const el = wrapper.current;
      if (el === null) return;
      const width = el.clientWidth;
      const height = el.clientHeight - LEGEND_HEIGHT;
      let camera: Viewport;
      if (from === "here") camera = getViewport();
      else {
        // On a phone a whole map is too small to read, so it starts closer and is dragged.
        const narrow = width < 600 || window.matchMedia(PHONE_LAYOUT).matches;
        const floor = narrow ? Math.min(NARROW_ZOOM, from.maxZoom) : MIN_ZOOM;
        camera = getViewportForBounds(layout.bounds, width, height, floor, from.maxZoom, FIT_PADDING);
      }
      const point = selectedPoint(layout, selection);
      const { zoom } = camera;
      const x = point === null ? 0 : point.x * zoom + camera.x;
      const y = point === null ? 0 : point.y * zoom + camera.y;
      // Its whole width has to show: a file's name starts at the left of its row.
      const half = point === null ? 0 : (point.width / 2) * zoom;
      const hidden = point !== null && (x < half || x + half > width || y < 0 || y > height);
      if (hidden) camera = { x: camera.x + width / 2 - x, y: camera.y + height / 2 - y, zoom };
      if (hidden || from !== "here") void setViewport(camera);
    },
    [setViewport, getViewport, layout, selection],
  );

  // A folder opening or closing, from a click here or in the pane, refits the
  // view. This runs after the render that change produced, so it fits that
  // render's layout, never the one before the click; and the camera hasn't
  // moved yet, so its zoom is still where the person had it, and the refit may
  // zoom out to fit but never in. Turning a page isn't a change here: every
  // page of a panel is the same size, so nothing else moves.
  const openFolders = useMemo(
    () => JSON.stringify(view.nodes.filter((n) => n.kind === "panel").map((n) => n.folder)),
    [view],
  );
  const seen = useRef({ openFolders, selection });
  useLayoutEffect(() => {
    const before = seen.current;
    if (before.openFolders === openFolders && before.selection === selection) return;
    seen.current = { openFolders, selection };
    look(before.openFolders === openFolders ? "here" : { maxZoom: getViewport().zoom });
  }, [openFolders, selection, look, getViewport]);

  return (
    <div ref={wrapper} className="h-full min-w-0">
      <MapActionsContext value={actions}>
        <FrameworkContext value={framework}>
          <LinkedEndpointContext value={linked}>
            <ToggledRefContext value={toggledRef}>
              <ReactFlow
                nodes={nodes}
                edges={flowEdges}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                onInit={() => look({ maxZoom: 1 })}
                onPaneClick={actions.deselect}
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
            </ToggledRefContext>
          </LinkedEndpointContext>
        </FrameworkContext>
      </MapActionsContext>
    </div>
  );
}
