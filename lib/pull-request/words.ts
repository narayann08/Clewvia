import type { Change, NotDrawnReason } from "../map/pull-request";

// How a change and a missing file are said, the same on the page, to the
// model and to the agent. Pure, so the browser uses it too.

/** What happened to a file, said beside the path it's listed under: a rename gives the other one. */
export function describeStatus({ path, status, previousPath }: Change, listedAs: string): string {
  if (status !== "renamed" || previousPath === null) return status;
  return listedAs === previousPath ? `renamed to ${path}` : `renamed from ${previousPath}`;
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
