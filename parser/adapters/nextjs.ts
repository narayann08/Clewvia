import { statSync } from "node:fs";
import { ts } from "ts-morph";
import type { Route, RouteGap } from "../contract";
import type { Adapter } from "./index";
import { reactRole } from "./react";
import { lineOf, literalString, literalStrings, moduleDirectives, parseSyntax, rootDependsOn } from "./syntax";
import type { Role } from "./taxonomy";

// Next.js conventions, as its own documentation lists them. Where a file sits
// says what it is, and for a page or a route handler, the URL it answers. The
// one thing that comes from inside a file is which methods a route handler
// exports, and whether a module says "use server".

type NextRole = Extract<
  Role,
  "page" | "endpoint" | "layout" | "fallback" | "metadata" | "middleware" | "instrumentation"
>;

/** Files the App Router loads from any segment of the app directory, by name. */
const APP_FILES = new Map<string, NextRole>([
  ["page", "page"],
  ["route", "endpoint"],
  ["layout", "layout"],
  ["template", "layout"],
  // What a parallel route's slot shows when nothing else matches.
  ["default", "layout"],
  ["loading", "fallback"],
  ["error", "fallback"],
  ["not-found", "fallback"],
  ["forbidden", "fallback"],
  ["unauthorized", "fallback"],
  // Metadata generated in code.
  ["sitemap", "metadata"],
]);

/** Metadata images, in any segment. Next also takes one digit after the name, as in icon1, for several of a kind. */
const METADATA_IMAGE = /^(icon|apple-icon|opengraph-image|twitter-image)\d?$/;

/** Files Next only loads from the app directory itself, never from a segment inside it. */
const APP_ROOT_FILES = new Map<string, NextRole>([
  ["global-error", "fallback"],
  ["global-not-found", "fallback"],
  ["robots", "metadata"],
  ["manifest", "metadata"],
]);

/** The Pages Router's own files, which only count at the top of its directory. */
const PAGES_ROOT_FILES = new Map<string, NextRole>([
  ["_app", "layout"],
  ["_document", "layout"],
  ["_error", "fallback"],
  ["404", "fallback"],
  ["500", "fallback"],
]);

/**
 * Files Next loads from beside the app or pages directory: the project root,
 * or src/ when they live there. mdx-components is loaded but has no role of
 * its own here.
 */
const ROOT_FILES = new Map<string, NextRole | null>([
  ["proxy", "middleware"],
  ["middleware", "middleware"],
  ["instrumentation", "instrumentation"],
  ["instrumentation-client", "instrumentation"],
  ["mdx-components", null],
]);

/** Next's default pageExtensions, used unless next.config sets its own. */
const DEFAULT_PAGE_EXTENSIONS: readonly string[] = ["tsx", "ts", "jsx", "js"];
const DECLARATION = /\.d\.[cm]?ts$/;

/** The methods a route handler answers, each exported by its own name. */
const HANDLER_METHODS = new Set(["GET", "HEAD", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"]);

/** (group): organises folders without appearing in the URL. */
const ROUTE_GROUP = /^\(.+\)$/;
/** (.)photo, (..)photo, (..)(..)photo, (...)photo. */
const INTERCEPTING = /^\(\.{1,3}\)/;

const CONFIG_NAME = /^next\.config\.[cm]?[jt]s$/;

export const nextjs: Adapter = {
  name: "nextjs",

  detects: (root) => rootDependsOn(root, ["next"]),

  read(root, sources) {
    const config = readNextConfig(sources);
    const extensions = config.pageExtensions;
    // Next ignores src/app and src/pages when either app or pages is at the
    // root, so it's one place or the other for both. The root files, such as
    // middleware, sit beside them.
    const inSrc =
      !isDirectory(`${root}/app`) &&
      !isDirectory(`${root}/pages`) &&
      (isDirectory(`${root}/src/app`) || isDirectory(`${root}/src/pages`));
    const base = inSrc ? "src/" : "";
    const appDir = `${base}app`;
    const pagesDir = `${base}pages`;

    const entries = new Set<string>();
    const roles = new Map<string, Role>();
    const routes: Route[] = [];
    const gaps: RouteGap[] = [];
    if (!extensions.ok) gaps.push(extensions.gap);

    for (const source of sources) {
      const { path } = source;
      // Without knowing the page extensions, nothing in app or pages can be
      // told apart from a file that merely sits there.
      const place = extensions.ok
        ? (appPlace(path, appDir, extensions.value) ?? pagesPlace(path, pagesDir, extensions.value))
        : null;
      const rootRole = rootFile(path, base);

      if (place !== null) {
        entries.add(path);
        if (place.role !== null) roles.set(path, place.role);
        if (place.unsettled !== undefined) gaps.push({ file: path, line: null, detail: place.unsettled });
        if (place.route !== undefined) {
          const found = routesOf(source, place.route, config);
          // Loops, not spreads: a spread of a very long list overflows the call stack.
          for (const route of found.routes) routes.push(route);
          for (const gap of found.gaps) gaps.push(gap);
        }
      } else if (rootRole !== undefined) {
        entries.add(path);
        if (rootRole !== null) roles.set(path, rootRole);
      } else if (path.startsWith("public/")) {
        entries.add(path);
      }

      if (roles.has(path)) continue;
      // A module that starts with "use server" is made of server actions.
      // Checked in the syntax, not the text, so the words in a comment or a
      // string elsewhere don't count.
      if (source.text.includes("use server") && moduleDirectives(parseSyntax(path, source.text)).includes("use server")) {
        roles.set(path, "action");
        continue;
      }
      const react = reactRole(path);
      if (react !== null) roles.set(path, react);
    }

    return { entries, roles, routes, routesNotExtracted: gaps };
  },
};

/** Where a page's or a route handler's URL comes from: the folders it sits in, and for the Pages Router its name. */
interface RouteSource {
  router: "app" | "pages";
  /** A page is served on GET; a route handler answers what it exports. */
  kind: "page" | "endpoint";
  /** Path segments under the router's directory, file extension removed. */
  segments: string[];
}

interface Place {
  /** Null for a file Next loads that no role names. */
  role: NextRole | null;
  route?: RouteSource;
  /** Why a file Next loads has no route, when that isn't settled here. */
  unsettled?: string;
}

function appPlace(path: string, appDir: string, extensions: readonly string[]): Place | null {
  if (!path.startsWith(`${appDir}/`)) return null;
  const segments = path.slice(appDir.length + 1).split("/");
  const folders = segments.slice(0, -1);
  // A folder starting with an underscore is private: nothing in it is routed.
  if (folders.some((s) => s.startsWith("_"))) return null;
  const name = stem(segments[segments.length - 1], extensions);
  if (name === null) return null;
  const role =
    APP_FILES.get(name) ??
    (METADATA_IMAGE.test(name) ? "metadata" : undefined) ??
    (folders.length === 0 ? APP_ROOT_FILES.get(name) : undefined);
  if (role === undefined) return null;
  return role === "page" || role === "endpoint" ? { role, route: { router: "app", kind: role, segments: folders } } : { role };
}

/** Every file in the Pages Router's directory is a page, an API route or one of its special files. */
function pagesPlace(path: string, pagesDir: string, extensions: readonly string[]): Place | null {
  if (!path.startsWith(`${pagesDir}/`)) return null;
  const rest = path.slice(pagesDir.length + 1);
  const segments = rest.split("/");
  const name = stem(segments[segments.length - 1], extensions);
  if (name === null) return null;
  const named = [...segments.slice(0, -1), name];

  const special = segments.length === 1 ? PAGES_ROOT_FILES.get(name) : undefined;
  if (special !== undefined) return { role: special };
  if (rest.startsWith("api/")) return { role: "endpoint", route: { router: "pages", kind: "endpoint", segments: named } };
  // Only _app, _document and _error are documented. What Next makes of any
  // other name starting with an underscore isn't settled here, so it gets no
  // role and no route.
  if (named.some((s) => s.startsWith("_"))) {
    return { role: null, unsettled: "named with a leading underscore, which Next documents only for _app, _document and _error" };
  }
  return { role: "page", route: { router: "pages", kind: "page", segments: named } };
}

/** undefined when the path isn't one of the root files. */
function rootFile(path: string, base: string): NextRole | null | undefined {
  if (!path.startsWith(base)) return undefined;
  const relative = path.slice(base.length);
  if (relative.includes("/")) return undefined;
  const name = stem(relative, DEFAULT_PAGE_EXTENSIONS);
  return name === null ? undefined : ROOT_FILES.get(name);
}

/** The name without whichever page extension it ends in, longest first, or null for one it doesn't. */
function stem(name: string, extensions: readonly string[]): string | null {
  if (DECLARATION.test(name)) return null;
  const extension = [...extensions].sort((a, b) => b.length - a.length).find((e) => name.endsWith(`.${e}`));
  return extension === undefined ? null : name.slice(0, -(extension.length + 1));
}

function routesOf(
  source: { path: string; text: string },
  from: RouteSource,
  config: NextConfig,
): { routes: Route[]; gaps: RouteGap[] } {
  const routes: Route[] = [];
  const gaps: RouteGap[] = [];
  const file = source.path;
  const gap = (line: number | null, detail: string) => gaps.push({ file, line, detail });

  if (from.router === "pages" && from.kind === "endpoint") {
    gap(null, "a Pages Router API route: one handler takes every method and decides at runtime which it answers");
    return { routes, gaps };
  }
  const path = from.router === "app" ? appPath(from.segments) : pagesPath(from.segments);
  if (!path.ok) {
    gap(null, path.detail);
    return { routes, gaps };
  }
  if (from.router === "pages" && config.i18n !== null) {
    gap(null, `i18n, set in ${config.i18n.file}:${config.i18n.line}, puts a locale in front of Pages Router routes`);
    return { routes, gaps };
  }

  // A page is served on GET. A route handler answers the methods it exports by name.
  const declared: { method: string; line: number | null }[] = [];
  if (from.kind === "endpoint") {
    const tree = parseSyntax(file, source.text);
    const exported = exportedNames(tree);
    for (const e of exported.names) if (HANDLER_METHODS.has(e.name)) declared.push({ method: e.name, line: e.line });
    for (const w of exported.wildcards) {
      gap(w.line, `re-exports everything from ${w.from}, so any method handler it brings in isn't visible here`);
    }
  } else {
    declared.push({ method: "GET", line: null });
  }

  for (const d of declared) {
    if (!config.basePath.ok) gap(d.line, config.basePath.gap.detail);
    else routes.push({ file, line: d.line, method: d.method, pattern: withBase(config.basePath.value, path.pattern) });
  }
  return { routes, gaps };
}

type PathResult = { ok: true; pattern: string } | { ok: false; detail: string };

/** Folders under app become the path, less route groups and parallel-route slots. Dynamic segments stay as written. */
function appPath(folders: readonly string[]): PathResult {
  const kept: string[] = [];
  for (const segment of folders) {
    if (INTERCEPTING.test(segment)) {
      return {
        ok: false,
        detail: `an intercepting route (${segment}): it shows in place of another route on navigation, and which one isn't followed`,
      };
    }
    if (ROUTE_GROUP.test(segment) || segment.startsWith("@")) continue;
    // %5F is how a URL segment starting with an underscore is written, since a folder starting with one is private.
    kept.push(segment.replace(/^%5F/i, "_"));
  }
  return { ok: true, pattern: `/${kept.join("/")}` };
}

/** The file's path under pages, without its extension, and an index file is its folder. */
function pagesPath(segments: readonly string[]): PathResult {
  const kept = segments[segments.length - 1] === "index" ? segments.slice(0, -1) : segments;
  return { ok: true, pattern: `/${kept.join("/")}` };
}

function withBase(basePath: string, pattern: string): string {
  if (basePath === "") return pattern;
  return pattern === "/" ? basePath : `${basePath}${pattern}`;
}

interface ExportedName {
  name: string;
  line: number;
}

/** Every name a module exports by itself, and every `export *` that could add more. Type-only exports are left out. */
function exportedNames(file: ts.SourceFile): { names: ExportedName[]; wildcards: { from: string; line: number }[] } {
  const names: ExportedName[] = [];
  const wildcards: { from: string; line: number }[] = [];
  const add = (node: ts.Node, name: string) => names.push({ name, line: lineOf(file, node) });

  for (const statement of file.statements) {
    if (ts.isExportDeclaration(statement)) {
      if (statement.isTypeOnly) continue;
      const clause = statement.exportClause;
      if (clause === undefined) {
        const from = statement.moduleSpecifier;
        wildcards.push({ from: from === undefined ? "a module" : from.getText(file), line: lineOf(file, statement) });
      } else if (ts.isNamedExports(clause)) {
        for (const element of clause.elements) if (!element.isTypeOnly) add(element.name, element.name.text);
      } else {
        add(clause.name, clause.name.text);
      }
      continue;
    }
    const modifiers = ts.canHaveModifiers(statement) ? (ts.getModifiers(statement) ?? []) : [];
    if (!modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (modifiers.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) continue;
    if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) {
      add(statement.name, statement.name.text);
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        for (const identifier of boundNames(declaration.name)) add(identifier, identifier.text);
      }
    }
  }
  return { names, wildcards };
}

/** The identifiers a declaration binds, through any destructuring: `export const { GET, POST } = handlers`. */
function boundNames(name: ts.BindingName): ts.Identifier[] {
  if (ts.isIdentifier(name)) return [name];
  return name.elements.flatMap((element) => (ts.isBindingElement(element) ? boundNames(element.name) : []));
}

// next.config ------------------------------------------------------------------

type Setting<T> = { ok: true; value: T } | { ok: false; gap: RouteGap };

interface NextConfig {
  basePath: Setting<string>;
  pageExtensions: Setting<readonly string[]>;
  /** Where i18n is set, if anywhere. */
  i18n: { file: string; line: number } | null;
}

const KEYS = ["basePath", "pageExtensions", "i18n"] as const;
type Key = (typeof KEYS)[number];

/**
 * The three settings that change which files are routes or what their URLs
 * are, read from the syntax of the config at the root. Each is a literal or
 * it's unreadable: a value computed at runtime, or set by a plugin, can't be
 * known here. A setting arriving through a spread object (...shared) isn't
 * seen at all; that's the one way this can be wrong, and it's left as it is
 * rather than refusing every config with a spread in it.
 */
function readNextConfig(sources: readonly { path: string; text: string }[]): NextConfig {
  const defaults: NextConfig = {
    basePath: { ok: true, value: "" },
    pageExtensions: { ok: true, value: DEFAULT_PAGE_EXTENSIONS },
    i18n: null,
  };
  const configs = sources.filter((s) => !s.path.includes("/") && CONFIG_NAME.test(s.path));
  if (configs.length === 0) return defaults;
  if (configs.length > 1) {
    const gap = (setting: string): RouteGap => ({
      file: configs[0].path,
      line: null,
      detail: `there are ${configs.length} next.config files (${configs.map((c) => c.path).join(", ")}), so which ${setting} applies isn't settled here`,
    });
    return {
      basePath: { ok: false, gap: gap("basePath") },
      pageExtensions: { ok: false, gap: gap("pageExtensions") },
      i18n: null,
    };
  }

  const [config] = configs;
  if (!KEYS.some((key) => config.text.includes(key))) return defaults;
  const tree = parseSyntax(config.path, config.text);
  const found = new Map<Key, { value: ts.Expression | null; line: number }[]>(KEYS.map((key) => [key, []]));
  const record = (name: ts.Node, value: ts.Expression | null, at: ts.Node) => {
    const key = KEYS.find((k) => (ts.isIdentifier(name) || ts.isStringLiteral(name)) && name.text === k);
    if (key !== undefined) found.get(key)?.push({ value, line: lineOf(tree, at) });
  };
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node)) record(node.name, node.initializer, node);
    else if (ts.isShorthandPropertyAssignment(node)) record(node.name, null, node);
    else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left)
    ) {
      record(node.left.name, node.right, node);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);

  const setting = <T>(
    key: Key,
    read: (value: ts.Expression) => T | null,
    fallback: T,
    consequence: string,
  ): Setting<T> => {
    const sites = found.get(key) ?? [];
    if (sites.length === 0) return { ok: true, value: fallback };
    const values = sites.map((s) => (s.value === null ? null : read(s.value)));
    const first = values[0];
    if (first !== null && values.every((v) => v !== null && JSON.stringify(v) === JSON.stringify(first))) {
      return { ok: true, value: first };
    }
    const at = sites[values.findIndex((v) => v === null)] ?? sites[0];
    return {
      ok: false,
      gap: {
        file: config.path,
        line: at.line,
        detail: `${key}, set in ${config.path}:${at.line} to ${values.some((v) => v === null) ? "something other than a literal value Next accepts" : "different values"}, ${consequence}`,
      },
    };
  };

  const i18n = found.get("i18n")?.[0];
  return {
    basePath: setting("basePath", basePathValue, "", "comes first in every route"),
    pageExtensions: setting(
      "pageExtensions",
      literalStrings,
      DEFAULT_PAGE_EXTENSIONS,
      "decides which files are pages and route handlers, so none are named",
    ),
    i18n: i18n === undefined ? null : { file: config.path, line: i18n.line },
  };
}

/** A literal basePath Next would accept: empty, or a path starting with a slash and not ending in one. */
function basePathValue(value: ts.Expression): string | null {
  const text = literalString(value);
  if (text === null) return null;
  return text === "" || (text.startsWith("/") && !text.endsWith("/")) ? text : null;
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}
