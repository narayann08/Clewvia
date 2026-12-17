import type { Change } from "@/lib/map/pull-request";

// A real pull request on the landing page's sample repository, as GitHub lists
// it: closed without merging, based on the very commit the sample was analysed
// at. Its title is the author's text and would name the repository, so the page
// shows only its number and its files. Taken again rather than edited if the
// sample changes.

export const PULL_REQUEST = {
  number: 282,
  state: "Closed",
  baseSha: "179ae84efec61b14206d0305d941daed6c6d07f9",
  changes: [
    { path: "src/services/auth.service.js", status: "changed", previousPath: null },
    { path: "src/services/user.service.js", status: "changed", previousPath: null },
  ] satisfies Change[],
};
