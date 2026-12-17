import type { Change, NotDrawnReason } from "../map/pull-request";

// How a change and a missing file are said, the same on the page, to the
// model and to the agent. Pure, so the browser uses it too.

export function describeStatus(change: Pick<Change, "status" | "previousPath">): string {
  if (change.status === "renamed" && change.previousPath !== null) return `renamed from ${change.previousPath}`;
  return change.status;
}

export function describeNotDrawn(reason: NotDrawnReason): string {
  switch (reason.kind) {
    case "added":
      return "added by the pull request, so not on the map";
    case "not-read":
      return `not a file the parser reads (${reason.detail})`;
    case "not-at-commit":
      return "not in the repository at the commit the map was read from";
  }
}
