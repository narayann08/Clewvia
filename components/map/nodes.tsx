"use client";

import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { createContext, useContext, useEffect, useRef, type RefObject } from "react";
import { swatchClass } from "@/lib/map/categories";
import type { Framework } from "@/parser/adapters/taxonomy";
import { folderStats, incomingLabel, METRICS, moreLabel, outgoingLabel } from "@/lib/map/layout";
import { tintClass } from "@/lib/map/tint";
import {
  endpointKey,
  handleId,
  MORE_ROW,
  nextPage,
  type Endpoint,
  type FolderNode,
  type Hover,
  type PanelNode,
  type Tone,
} from "@/lib/map/view";

// What a click or the pointer on the canvas can do. Passed by context rather
// than in node data, so node data stays plain values.
export interface MapActions {
  open(folder: string): void;
  close(folder: string): void;
  showPage(folder: string, page: number): void;
  selectFile(path: string): void;
  deselect(): void;
  hover(target: Hover): void;
}

export const MapActionsContext = createContext<MapActions | null>(null);

/** Whose conventions named the files, which decides each category's colour. */
export const FrameworkContext = createContext<Framework | null>(null);

function useFramework(): Framework {
  const framework = useContext(FrameworkContext);
  if (framework === null) throw new Error("Map nodes render inside FrameworkContext");
  return framework;
}

/**
 * The endpoint showing whatever the pointer is on in the detail pane. Its own
 * context, because it changes on every pointer move and the actions don't.
 */
export const LinkedEndpointContext = createContext<string | null>(null);

/**
 * The folder last opened or closed by its own button. That button goes with the
 * node it was on, so the one drawn in its place takes the focus: somebody on a
 * keyboard carries on from there, not from the top of the page.
 */
export const ToggledRefContext = createContext<RefObject<string | null> | null>(null);

function useToggle(folder: string) {
  const toggledRef = useContext(ToggledRefContext);
  if (toggledRef === null) throw new Error("Map nodes render inside ToggledRefContext");
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (toggledRef.current !== folder) return;
    toggledRef.current = null;
    button.current?.focus({ preventScroll: true });
  }, [toggledRef, folder]);
  const pressed = () => {
    toggledRef.current = folder;
  };
  return { button, pressed };
}

function useMapActions(): MapActions {
  const actions = useContext(MapActionsContext);
  if (actions === null) throw new Error("Map nodes render inside MapActionsContext");
  return actions;
}

function useLinked(endpoint: Endpoint): boolean {
  return useContext(LinkedEndpointContext) === endpointKey(endpoint);
}

// `matched` is how many of the node's files the rail's lens holds, on every
// page; null with no lens.
export type FolderFlowNode = Node<{ node: FolderNode; tone: Tone; matched: number | null }, "folder">;
export type PanelFlowNode = Node<
  { node: PanelNode; tone: Tone; rowTones: Record<string, Tone>; matched: number | null },
  "panel"
>;

// Quiet enough to fall behind what's lit, and still readable: the rest of the
// map is where somebody goes next.
const DIM = "opacity-80";

/** Where lines meet a row or node: in on the left, out on the right, and lines within one panel loop on the right. */
function Handles({ row }: { row: string | null }) {
  return (
    <>
      <Handle className="map-handle" type="target" position={Position.Left} id={handleId("in", row)} isConnectable={false} />
      <Handle className="map-handle" type="source" position={Position.Right} id={handleId("out", row)} isConnectable={false} />
      {row !== null && (
        <Handle className="map-handle" type="target" position={Position.Right} id={handleId("loop", row)} isConnectable={false} />
      )}
    </>
  );
}

/**
 * A node's second line: its files, then how many files elsewhere import from it
 * and how many it imports. In the node's own ink: the arrows say which way, and
 * on a tinted folder green or amber would be a second colour to read.
 */
function Stats({ node, matched }: { node: FolderNode | PanelNode; matched: number | null }) {
  return (
    <>
      {folderStats(node, matched)}
      <span
        className="ml-1.5"
        title={`${node.fanIn} ${node.fanIn === 1 ? "file elsewhere imports" : "files elsewhere import"} from this folder · it imports ${node.fanOut} ${node.fanOut === 1 ? "file" : "files"} elsewhere`}
      >
        <span aria-hidden>
          {incomingLabel(node.fanIn)} {outgoingLabel(node.fanOut)}
        </span>
        <span className="sr-only">
          , imported by {node.fanIn}, imports {node.fanOut}
        </span>
      </span>
    </>
  );
}

export function FolderNodeView({ data: { node, tone, matched } }: NodeProps<FolderFlowNode>) {
  const { open, hover } = useMapActions();
  const endpoint = { node: node.id, row: null };
  // The pointer is on one of its files in the pane.
  const linked = useLinked(endpoint);
  const { button, pressed } = useToggle(node.folder);
  return (
    <div className={`relative h-full w-full ${tone === "dim" && !linked ? DIM : ""}`}>
      <Handles row={null} />
      <button
        ref={button}
        type="button"
        title={node.folder}
        onClick={() => {
          pressed();
          open(node.folder);
        }}
        onPointerEnter={() => hover({ kind: "endpoint", endpoint })}
        onPointerLeave={() => hover(null)}
        style={{ paddingInline: METRICS.PAD_X }}
        className={`flex h-full w-full flex-col justify-center rounded-lg border text-left hover:border-ink/60 ${
          tone === "selected" ? "border-accent ring-1 ring-accent" : "border-ink/15"
        } ${linked ? "bg-linked ring-2 ring-accent" : tintClass(node.fanIn)}`}
      >
        <span className="truncate font-mono leading-4 font-medium" style={{ fontSize: METRICS.NODE_FONT }}>
          {node.label}
        </span>
        <span className="leading-4 tabular-nums" style={{ fontSize: METRICS.ROW_FONT }}>
          <Stats node={node} matched={matched} />
        </span>
      </button>
    </div>
  );
}

export function PanelNodeView({ data: { node, tone, rowTones, matched } }: NodeProps<PanelFlowNode>) {
  const { close, showPage, selectFile, hover } = useMapActions();
  const rowTone = (row: string): Tone => rowTones[row] ?? "rest";
  const { button, pressed } = useToggle(node.folder);
  return (
    <div
      className={`flex h-full w-full flex-col rounded-lg border bg-panel ${
        tone === "selected" ? "border-accent ring-1 ring-accent" : "border-ink/60"
      }`}
    >
      <button
        ref={button}
        type="button"
        title={node.folder}
        aria-label={`Close ${node.folder}`}
        onClick={() => {
          pressed();
          close(node.folder);
        }}
        onPointerEnter={() => hover({ kind: "folder", folder: node.folder })}
        onPointerLeave={() => hover(null)}
        style={{ height: METRICS.HEADER_HEIGHT, paddingInline: METRICS.PAD_X }}
        className={`ring-inside flex shrink-0 flex-col justify-center rounded-t-[7px] text-left hover:underline ${tintClass(node.fanIn)} ${
          tone === "dim" ? DIM : ""
        }`}
      >
        <span className="truncate font-mono leading-4 font-medium" style={{ fontSize: METRICS.NODE_FONT }}>
          {node.label}
        </span>
        <span className="truncate leading-4 tabular-nums" style={{ fontSize: METRICS.ROW_FONT }}>
          <Stats node={node} matched={matched} />
        </span>
      </button>
      <ul className="flex flex-1 flex-col [&>li:last-child>button]:rounded-b-[7px]" style={{ fontSize: METRICS.ROW_FONT }}>
        {node.rows.map((row) => (
          <FileRowView
            key={row.row}
            node={node}
            row={row}
            tone={rowTone(row.row)}
            onSelect={() => selectFile(row.path)}
          />
        ))}
        {node.hidden > 0 && (
          <MoreRowView node={node} tone={rowTone(MORE_ROW)} onNext={() => showPage(node.folder, nextPage(node, node.page))} />
        )}
      </ul>
    </div>
  );
}

function FileRowView({
  node,
  row,
  tone,
  onSelect,
}: {
  node: PanelNode;
  row: PanelNode["rows"][number];
  tone: Tone;
  onSelect(): void;
}) {
  const { hover } = useMapActions();
  const framework = useFramework();
  const endpoint = { node: node.id, row: row.row };
  const linked = useLinked(endpoint);
  return (
    <li className={`relative ${tone === "dim" && !linked ? DIM : ""}`} style={{ height: METRICS.ROW_HEIGHT }}>
      <Handles row={row.row} />
      <button
        type="button"
        title={row.path}
        onClick={onSelect}
        onPointerEnter={() => hover({ kind: "endpoint", endpoint })}
        onPointerLeave={() => hover(null)}
        style={{ paddingInline: METRICS.PAD_X }}
        className={`ring-inside flex h-full w-full items-center gap-2 text-left ${
          // Linked first: pointing at the selected file in the pane still finds it.
          linked ? "bg-linked" : tone === "selected" ? "bg-accent text-on-accent" : "hover:bg-raised"
        }`}
      >
        <span
          aria-hidden
          className={`size-1.5 shrink-0 rounded-[1px] ${
            tone === "selected" && !linked ? "bg-on-accent" : swatchClass(framework, row.category)
          }`}
        />
        <span className="truncate font-mono">{row.label}</span>
      </button>
    </li>
  );
}

function MoreRowView({ node, tone, onNext }: { node: PanelNode; tone: Tone; onNext(): void }) {
  const { hover } = useMapActions();
  const endpoint = { node: node.id, row: MORE_ROW };
  const linked = useLinked(endpoint);
  return (
    // Pinned to the bottom, so on a short last page it stays under the
    // pointer and the next click lands on it again.
    <li className={`relative mt-auto ${tone === "dim" && !linked ? DIM : ""}`} style={{ height: METRICS.ROW_HEIGHT }}>
      <Handles row={MORE_ROW} />
      <button
        type="button"
        onClick={onNext}
        onPointerEnter={() => hover({ kind: "endpoint", endpoint })}
        onPointerLeave={() => hover(null)}
        // Inset to line up with the labels above, past where a swatch would be.
        style={{ paddingLeft: METRICS.PAD_X + METRICS.ROW_INSET, paddingRight: METRICS.PAD_X }}
        className={`ring-inside flex h-full w-full items-center text-left ${
          linked ? "bg-linked text-ink" : "text-ink-muted hover:bg-raised hover:text-ink"
        }`}
      >
        <span className="truncate tabular-nums">{moreLabel(node, node.page)}</span>
      </button>
    </li>
  );
}
