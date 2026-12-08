import { statSync } from "node:fs";
import { readRepositoryFile } from "../read";
import type { Adapter } from "./index";

// Next.js conventions, as its own documentation lists them. For now this only
// names the files the framework loads by their position; roles and routes
// come later.

/** Next's default pageExtensions. A project can change them; this assumes it didn't. */
const PAGE_EXTENSION = /\.(js|jsx|ts|tsx)$/;
const DECLARATION = /\.d\.[cm]?ts$/;

/** Files the App Router loads from any segment of the app directory, by name. */
const APP_FILES = new Set([
  "page",
  "layout",
  "template",
  "loading",
  "error",
  "not-found",
  "forbidden",
  "unauthorized",
  "default",
  "route",
  // Metadata generated in code.
  "sitemap",
]);

/** Metadata images, in any segment. Next also takes one digit after the name, as in icon1, for several of a kind. */
const METADATA_IMAGE = /^(icon|apple-icon|opengraph-image|twitter-image)\d?$/;

/** Files Next only loads from the app directory itself, never from a segment inside it. */
const APP_ROOT_FILES = new Set(["global-error", "global-not-found", "robots", "manifest"]);

/** Files Next loads from beside the app or pages directory: the project root, or src/ when they live there. */
const ROOT_FILES = new Set(["proxy", "middleware", "instrumentation", "instrumentation-client", "mdx-components"]);

export const nextjs: Adapter = {
  name: "nextjs",

  detects(root) {
    const manifest = readJson(root, `${root}/package.json`);
    return dependsOn(manifest, "dependencies", "next") || dependsOn(manifest, "devDependencies", "next");
  },

  entries(root, paths) {
    // src/app and src/pages are only used when the root has no app or pages.
    const appDir = isDirectory(`${root}/app`) ? "app" : "src/app";
    const pagesDir = isDirectory(`${root}/pages`) ? "pages" : "src/pages";
    // Where the root files sit: beside app or pages, so src/ only when neither is at the root.
    const base = appDir === "app" || pagesDir === "pages" ? "" : "src/";
    const entries = new Set<string>();
    for (const path of paths) {
      if (isAppFile(path, appDir) || isPage(path, pagesDir) || isRootFile(path, base) || path.startsWith("public/")) {
        entries.add(path);
      }
    }
    return entries;
  },
};

function stem(name: string): string | null {
  if (!PAGE_EXTENSION.test(name) || DECLARATION.test(name)) return null;
  return name.slice(0, name.lastIndexOf("."));
}

function isAppFile(path: string, appDir: string): boolean {
  if (!path.startsWith(`${appDir}/`)) return false;
  const segments = path.slice(appDir.length + 1).split("/");
  // A folder starting with an underscore is private: nothing in it is routed.
  if (segments.slice(0, -1).some((s) => s.startsWith("_"))) return false;
  const name = stem(segments[segments.length - 1]);
  if (name === null) return false;
  return APP_FILES.has(name) || METADATA_IMAGE.test(name) || (segments.length === 1 && APP_ROOT_FILES.has(name));
}

/** Every file in the Pages Router's directory is a page, an API route or one of its special files. */
function isPage(path: string, pagesDir: string): boolean {
  return path.startsWith(`${pagesDir}/`) && stem(path.slice(path.lastIndexOf("/") + 1)) !== null;
}

function isRootFile(path: string, base: string): boolean {
  if (!path.startsWith(base)) return false;
  const relative = path.slice(base.length);
  if (relative.includes("/")) return false;
  const name = stem(relative);
  return name !== null && ROOT_FILES.has(name);
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function readJson(root: string, path: string): unknown {
  const text = readRepositoryFile(root, path);
  if (text === undefined) return null;
  try {
    return JSON.parse(text);
  } catch {
    // No manifest, or one that doesn't parse: nothing here says Next.js.
    return null;
  }
}

function dependsOn(manifest: unknown, field: string, name: string): boolean {
  if (typeof manifest !== "object" || manifest === null) return false;
  const deps: unknown = Reflect.get(manifest, field);
  return typeof deps === "object" && deps !== null && Object.hasOwn(deps, name);
}
