import { neighbourIndex } from "@/lib/map/details";
import { foldFolders } from "@/lib/map/fold";
import { groupFans } from "@/lib/map/view";
import { edges, files } from "./sample-graph";

// What the app works out from the sample before anything is opened or picked,
// and the one file every figure on the landing page is about.

export const folding = foldFolders(files);
export const fans = groupFans(folding, edges);
export const neighbours = neighbourIndex(files, edges);

export const SELECTED = "src/services/user.service.js";
/** As the same analysis counted them. */
export const SELECTED_LINES = 89;

export function around(path: string) {
  const found = neighbours.get(path);
  if (found === undefined) throw new Error(`${path} isn't in the sample`);
  return found;
}

export function roleOf(path: string) {
  const file = files.find((f) => f.path === path);
  if (file === undefined) throw new Error(`${path} isn't in the sample`);
  return file.role;
}
