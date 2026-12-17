import { FILES, IMPORTS } from "./sample";

// The sample in the shape the map's own functions take.

export const files = FILES.map(([path, role]) => ({
  path,
  role,
  folder: path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ".",
}));

export const edges = IMPORTS.flatMap(([source, targets]) => targets.map((target) => ({ source, target })));
