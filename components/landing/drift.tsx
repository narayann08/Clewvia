import type { CSSProperties, ReactNode } from "react";
import { AppWindow } from "./app-window";
import {
  AskPanel,
  DependedFigure,
  EvalsFigure,
  ExplainPanel,
  KindsFigure,
  ModelWrote,
  ParsedFigure,
  ParserFound,
  PullRequestFigure,
  ReachFigure,
  ResolveFigure,
} from "./figures";

// The page's own drawings, small and faint, rising past either side of the
// headline. They're the real ones from further down rather than pictures of
// them, so they follow the theme and can't fall behind the product. All of it
// is decoration: it can't be reached by a pointer, a keyboard, a screen reader
// or the browser's find.

/** Clear space either side of the page's middle: half the headline, and a gap. */
const CLEAR = 410;

/**
 * How far back a drawing is. Further is slower, and has more of the page's own
 * colour laid over it. That's a veil rather than transparency, so a near one
 * covers a far one instead of the two being read through each other. Light needs
 * far less of it: the same veil that dims a drawing at night washes it out by day.
 * Everything at one depth takes the same time over the same distance, so none
 * catches another up.
 */
const DEPTH = {
  near: { lap: 48, veil: { light: 0.15, dark: 0.5 } },
  far: { lap: 76, veil: { light: 0.4, dark: 0.7 } },
} as const;

type Drawing = {
  figure: ReactNode;
  side: "left" | "right";
  depth: keyof typeof DEPTH;
  /** The width it's laid out at, then how much of that it's shown at. */
  width: number;
  size: number;
  /** How far out it sits, from the clear space (0) to the edge of the window (1). */
  out: number;
  /** How far through its rise it starts, so they're spread out from the first frame. */
  at: number;
  /** Degrees it leans. It rights itself on the way up and leans the other way. */
  lean: number;
};

/** The card the page sets a drawing on when it has no frame of its own. */
function Framed({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl border border-line bg-panel p-6">{children}</div>;
}

// Far ones first, so the near ones pass in front.
const DRAWINGS: Drawing[] = [
  { figure: <Framed><DependedFigure /></Framed>, side: "left", depth: "far", width: 520, size: 0.42, out: 0.42, at: 0.2, lean: -3 },
  { figure: <Framed><ParsedFigure /></Framed>, side: "left", depth: "far", width: 760, size: 0.32, out: 0.04, at: 0.53, lean: 3 },
  { figure: <Framed><ParserFound /></Framed>, side: "left", depth: "far", width: 480, size: 0.42, out: 0.5, at: 0.87, lean: -2 },
  { figure: <Framed><KindsFigure /></Framed>, side: "right", depth: "far", width: 520, size: 0.42, out: 0.06, at: 0.08, lean: 3 },
  { figure: <Framed><EvalsFigure /></Framed>, side: "right", depth: "far", width: 440, size: 0.42, out: 0.5, at: 0.42, lean: -3 },
  { figure: <Framed><ModelWrote /></Framed>, side: "right", depth: "far", width: 480, size: 0.42, out: 0.1, at: 0.75, lean: 2 },

  { figure: <AppWindow />, side: "left", depth: "near", width: 1138, size: 0.28, out: 0.04, at: 0.7, lean: 3 },
  { figure: <AskPanel />, side: "left", depth: "near", width: 440, size: 0.48, out: 0.2, at: 0.37, lean: -3 },
  { figure: <Framed><ReachFigure /></Framed>, side: "left", depth: "near", width: 1080, size: 0.28, out: 0.1, at: 0.03, lean: 2 },
  { figure: <ExplainPanel />, side: "right", depth: "near", width: 440, size: 0.48, out: 0.22, at: 0.55, lean: 3 },
  { figure: <Framed><PullRequestFigure /></Framed>, side: "right", depth: "near", width: 1138, size: 0.28, out: 0.05, at: 0.22, lean: -3 },
  { figure: <Framed><ResolveFigure /></Framed>, side: "right", depth: "near", width: 600, size: 0.48, out: 0.14, at: 0.88, lean: -2 },
];

function styleOf({ side, depth, width, size, out, at, lean }: Drawing): CSSProperties {
  const { lap, veil } = DEPTH[depth];
  // Held by the edge nearest the headline, so on a narrower window it runs off
  // the outside and never in under the words.
  const inner = `calc(50% + ${CLEAR}px + ${out} * (50vw - ${CLEAR}px))`;
  const left = side === "left";
  return {
    [left ? "right" : "left"]: inner,
    width,
    transformOrigin: left ? "100% 0" : "0 0",
    "--lap": `${lap}s`,
    "--veil-light": veil.light,
    "--veil-dark": veil.dark,
    "--at": at,
    "--size": size,
    "--lean": `${lean}deg`,
    // Turned to face the middle, the way pictures hang on the walls of a corridor.
    "--turned": left ? "20deg" : "-20deg",
  } as CSSProperties;
}

/** Goes behind the hero. Only where there's room beside the headline. */
export function Drift() {
  return (
    <div
      aria-hidden
      inert
      // As tall as the first screen, less the header. content-visibility leaves
      // all of it undrawn once it's scrolled away. overflow-anchor stops the
      // browser holding its place by a drawing that has moved since, which
      // pulled the top of the page out of view on a refresh.
      className="arrive pointer-events-none absolute inset-x-0 top-0 -z-10 h-[calc(100svh-4rem)] overflow-hidden mask-[linear-gradient(to_bottom,transparent,black_16%,black_88%,transparent)] select-none [animation-duration:1200ms] [content-visibility:auto] [overflow-anchor:none] max-lg:hidden"
    >
      {DRAWINGS.map((drawing, i) => (
        <div key={i} className="drift absolute top-0 after:absolute after:inset-0 after:rounded-2xl after:bg-canvas after:opacity-(--veil-light) dark:after:opacity-(--veil-dark)" style={styleOf(drawing)}>
          {drawing.figure}
        </div>
      ))}
    </div>
  );
}
