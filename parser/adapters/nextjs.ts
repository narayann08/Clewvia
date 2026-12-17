import { statSync } from "node:fs";
import { ts } from "ts-morph";
import type { Route, RouteGap, SkippedFile } from "../contract";
import type { Adapter } from "./index";
import { reactRole } from "./react";
import { bare, boundNames, lineOf, literalString, literalStrings, moduleDirectives, parseSyntax, rootDependsOn } from "./syntax";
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

/** The root files Next looks for by the configured page extensions rather than its defaults. */
const PAGE_EXTENSION_ROOT_FILES = new Set(["proxy", "middleware", "instrumentation"]);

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

const SPLIT_ROUTERS = "app/ and pages/ are in different folders, one at the root and one under src/, and Next refuses to start like that";

export const nextjs: Adapter = {
  name: "nextjs",

  detects: (root) => rootDependsOn(root, ["next"]),

  read(root, sources, skipped) {
    const config = readNextConfig(sources, skipped);
    const extensions = config.pageExtensions;
    // Next looks for app and pages each at the root first, then under src/,
    // and refuses to start when the two it finds aren't in the same folder.
    // The root files, such as middleware, sit beside them.
    const rootApp = isDirectory(`${root}/app`);
    const rootPages = isDirectory(`${root}/pages`);
    const srcApp = isDirectory(`${root}/src/app`);
    const srcPages = isDirectory(`${root}/src/pages`);
    const split = (rootApp && !rootPages && srcPages) || (rootPages && !rootApp && srcApp);
    const inSrc = !rootApp && !rootPages && (srcApp || srcPages);
    const base = inSrc ? "src/" : "";
    const appDir = `${base}app`;
    const pagesDir = `${base}pages`;

    const entries = new Set<string>();
    const roles = new Map<string, Role>();
    const routes: Route[] = [];
    const gaps: RouteGap[] = [];
    if (!extensions.ok) {
      // A gap is about a file in the map. A config the walk couldn't read
      // isn't one, so the gap goes on each file that may be a page instead.
      const { gap } = extensions;
      if (sources.some((s) => s.path === gap.file)) gaps.push(gap);
      else {
        for (const s of sources) {
          if (s.path.startsWith(`${appDir}/`) || s.path.startsWith(`${pagesDir}/`)) gaps.push({ file: s.path, line: null, detail: gap.detail });
        }
      }
    }

    for (const source of sources) {
      const { path } = source;
      // Without knowing the page extensions, nothing in app or pages can be
      // told apart from a file that merely sits there.
      const place = extensions.ok
        ? (appPlace(path, appDir, extensions.value) ?? pagesPlace(path, pagesDir, extensions.value))
        : null;
      const rootRole = rootFile(path, base, extensions);

      if (place !== null) {
        entries.add(path);
        if (place.role !== null) roles.set(path, place.role);
        if (place.unsettled !== undefined) gaps.push({ file: path, line: null, detail: place.unsettled });
        if (place.route !== undefined && split) {
          gaps.push({ file: path, line: null, detail: SPLIT_ROUTERS });
        } else if (place.route !== undefined) {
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
  // pages/api.ts and everything under pages/api/ are API routes.
  if (named[0] === "api") return { role: "endpoint", route: { router: "pages", kind: "endpoint", segments: named } };
  // Only _app, _document and _error are documented. What Next makes of any
  // other name starting with an underscore isn't settled here, so it gets no
  // role and no route.
  if (named.some((s) => s.startsWith("_"))) {
    return { role: null, unsettled: "named with a leading underscore, which Next documents only for _app, _document and _error" };
  }
  return { role: "page", route: { router: "pages", kind: "page", segments: named } };
}

/**
 * undefined when the path isn't one of the root files. Next finds proxy,
 * middleware and instrumentation by the configured page extensions, so with
 * those unknown, none of the three is named.
 */
function rootFile(path: string, base: string, extensions: Setting<readonly string[]>): NextRole | null | undefined {
  if (!path.startsWith(base)) return undefined;
  const relative = path.slice(base.length);
  if (relative.includes("/")) return undefined;
  const configured = extensions.ok ? stem(relative, extensions.value) : null;
  if (configured !== null && PAGE_EXTENSION_ROOT_FILES.has(configured)) return ROOT_FILES.get(configured);
  const name = stem(relative, DEFAULT_PAGE_EXTENSIONS);
  return name === null || PAGE_EXTENSION_ROOT_FILES.has(name) ? undefined : ROOT_FILES.get(name);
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
  if (from.router === "pages") {
    const { i18n } = config;
    if (!i18n.ok) {
      gap(null, i18n.gap.detail);
      return { routes, gaps };
    }
    if (i18n.value !== null) {
      gap(null, `i18n, set in ${i18n.value.file}:${i18n.value.line}, puts a locale in front of Pages Router routes`);
      return { routes, gaps };
    }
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
    // %5F is how an underscore is written in a folder's name, since a folder
    // starting with one is private. Next turns every one back.
    kept.push(segment.replace(/%5F/gi, "_"));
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
    // `export declare function GET()` is erased: it handles nothing at runtime.
    if (modifiers.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)) continue;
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


// next.config ------------------------------------------------------------------

type Setting<T> = { ok: true; value: T } | { ok: false; gap: RouteGap };

interface NextConfig {
  basePath: Setting<string>;
  pageExtensions: Setting<readonly string[]>;
  /** Where i18n is set, if anywhere. */
  i18n: Setting<{ file: string; line: number } | null>;
}

const KEYS = ["basePath", "pageExtensions", "i18n"] as const;
type Key = (typeof KEYS)[number];

/** Where a key is given a value: the value's expression, or null when it isn't one that can be read. */
interface Site {
  value: ts.Expression | null;
  line: number;
}

/**
 * The three settings that change which files are routes or what their URLs
 * are, read from the syntax of the config the root's next.config exports:
 * nothing else in the file counts. Each is a literal or it's unreadable. A
 * config this can't follow (imported, built by a function that isn't one
 * plain return, or spread from something unfollowed) leaves every setting
 * unread, since any of them could be in it.
 *
 * A config passed through a plugin, as in withMDX({ ... }), is read from what
 * the repository passes in. A plugin can change the config on its way to
 * Next, but changing these three isn't what the common ones do, and refusing
 * every wrapped config would leave most Next repositories with no pages at
 * all. That's the one way this can be wrong.
 */
function readNextConfig(sources: readonly { path: string; text: string }[], skipped: readonly SkippedFile[]): NextConfig {
  const configs = sources.filter((s) => !s.path.includes("/") && CONFIG_NAME.test(s.path));
  const unreadConfig = skipped.find((s) => !s.path.includes("/") && CONFIG_NAME.test(s.path));
  if (configs.length === 0 && unreadConfig === undefined) {
    return { basePath: { ok: true, value: "" }, pageExtensions: { ok: true, value: DEFAULT_PAGE_EXTENSIONS }, i18n: { ok: true, value: null } };
  }
  const unreadAll = (file: string, line: number | null, why: string): NextConfig => {
    const gap = (setting: string): RouteGap => ({ file, line, detail: `${why}, so which ${setting} applies isn't settled here` });
    return {
      basePath: { ok: false, gap: gap("basePath") },
      pageExtensions: { ok: false, gap: gap("pageExtensions") },
      i18n: { ok: false, gap: gap("i18n") },
    };
  };
  if (unreadConfig !== undefined) return unreadAll(unreadConfig.path, null, `${unreadConfig.path} wasn't read (${unreadConfig.detail})`);
  if (configs.length > 1) {
    return unreadAll(configs[0].path, null, `there are ${configs.length} next.config files (${configs.map((c) => c.path).join(", ")})`);
  }

  const [config] = configs;
  // With parents: whether a name is a function's own is read from what encloses it.
  const tree = parseSyntax(config.path, config.text, { parents: true });
  const exported = exportedConfig(tree);
  if (!exported.ok) return unreadAll(config.path, exported.line, `${config.path} ${exported.detail}`);

  const found = new Map<Key, Site[]>(KEYS.map((key) => [key, []]));
  const unfollowed = configReader(tree, found).read(exported.value);
  if (unfollowed !== null) return unreadAll(config.path, unfollowed.line, `${config.path}:${unfollowed.line} ${unfollowed.detail}`);

  const setting = <T>(key: Key, read: (value: ts.Expression) => T | null, fallback: T, consequence: string): Setting<T> => {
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
    i18n: { ok: true, value: i18n === undefined ? null : { file: config.path, line: i18n.line } },
  };
}

type Unfollowed = { line: number | null; detail: string };
type Followed = { ok: true; value: ts.Expression } | ({ ok: false } & Unfollowed);

/** What the config file exports: `export default x`, `export = x` or `module.exports = x`, exactly once. */
function exportedConfig(tree: ts.SourceFile): Followed {
  const found: Followed[] = [];
  const unfollowed = (node: ts.Node, detail: string) => found.push({ ok: false, line: lineOf(tree, node), detail });
  const visit = (node: ts.Node): void => {
    if (ts.isExportAssignment(node)) {
      found.push({ ok: true, value: node.expression });
    } else if (ts.isBinaryExpression(node) && isAssignment(node.operatorToken.kind)) {
      const plain = node.operatorToken.kind === ts.SyntaxKind.EqualsToken;
      if (isModuleExports(node.left)) {
        // Only a statement of its own at the top of the file certainly runs,
        // and only once. One inside a function or a condition may not.
        const topLevel = ts.isExpressionStatement(node.parent) && ts.isSourceFile(node.parent.parent);
        if (!plain) unfollowed(node, "adds to module.exports rather than setting it, which isn't followed");
        else if (!topLevel) unfollowed(node, "sets module.exports somewhere that may not run, which isn't followed");
        else found.push({ ok: true, value: node.right });
      } else if (ts.isPropertyAccessExpression(node.left) || ts.isElementAccessExpression(node.left)) {
        const target = node.left.expression;
        if (isModuleExports(target) || (ts.isIdentifier(target) && target.text === "exports")) {
          unfollowed(node, "sets part of its export on its own, which isn't followed");
        }
      }
    } else if (ts.isExportDeclaration(node) && node.exportClause !== undefined && ts.isNamedExports(node.exportClause)) {
      if (node.exportClause.elements.some((e) => e.name.text === "default")) unfollowed(node, "exports its config by name, which isn't followed");
    } else if (ts.isFunctionDeclaration(node) && hasModifier(node, ts.SyntaxKind.DefaultKeyword)) {
      const returned = node.body === undefined ? null : soleReturn(node.body);
      if (returned === null) unfollowed(node, "exports a function that builds its config, which isn't followed");
      else found.push({ ok: true, value: returned });
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  if (found.length === 0) return { ok: false, line: null, detail: "exports no config that's found here" };
  // Something that can't be followed says why, rather than being counted as one more export.
  const unread = found.find((f) => !f.ok);
  if (unread !== undefined) return unread;
  if (found.length > 1) return { ok: false, line: null, detail: `exports its config ${found.length} times` };
  return found[0];
}

function isModuleExports(node: ts.Expression): boolean {
  return (
    ts.isPropertyAccessExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "module" &&
    node.name.text === "exports"
  );
}

/** `=` and every compound form of it, `+=` to `??=`. */
function isAssignment(kind: ts.SyntaxKind): boolean {
  return kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment;
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some((m) => m.kind === kind) ?? false);
}

/** A function body that's one `return x`: x. Null for anything else. */
function soleReturn(body: ts.ConciseBody): ts.Expression | null {
  if (!ts.isBlock(body)) return body;
  const [only] = body.statements;
  return body.statements.length === 1 && ts.isReturnStatement(only) && only.expression !== undefined ? only.expression : null;
}

/** A property's name as written, or null for a computed one. */
function propertyName(name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text;
  if (ts.isComputedPropertyName(name)) return literalString(name.expression);
  return null;
}

/**
 * Reads the exported config for every place it gives one of the settings a
 * value, following names declared at the top of the file, spreads,
 * plain-return functions and the config a plugin is given.
 *
 * A name followed here is read as it's declared, so anything else done to it
 * in the file (a property set or deleted, an alias, a call it's passed to)
 * could change what's exported, and leaves the config unfollowed. Uses of
 * the same name that a function or block declares for itself, such as
 * webpack's own `config` parameter, aren't uses of it.
 *
 * Each name is read once, however many times it's spread, so the work stays
 * in proportion to the file.
 */
function configReader(tree: ts.SourceFile, found: Map<Key, Site[]>) {
  /** Identifiers read as references to a followed name. */
  const consumed = new Set<ts.Node>();
  /** Top-level names followed, each read once. */
  const followed = new Set<string>();

  const site = (key: string, value: ts.Expression | null, at: ts.Node) => {
    const known = KEYS.find((k) => k === key);
    if (known !== undefined) found.get(known)?.push({ value, line: lineOf(tree, at) });
  };

  const initializers = topLevelInitializers(tree);
  const topLevelInitializer = (name: string) => initializers.get(name) ?? null;

  /**
   * invoked: whether Next calls this value if it's a function. Only the
   * export is called; a function spread into an object or handed to a plugin
   * isn't, so what it returns isn't the config.
   */
  const read = (node: ts.Expression, following: ReadonlySet<string>, invoked: boolean): Unfollowed | null => {
    const expression = bare(node);
    const line = lineOf(tree, expression);

    if (ts.isObjectLiteralExpression(expression)) {
      for (const property of expression.properties) {
        if (ts.isSpreadAssignment(property)) {
          const inner = read(property.expression, following, false);
          if (inner !== null) return inner;
          continue;
        }
        const name = propertyName(property.name);
        if (name === null) return { line: lineOf(tree, property), detail: "names a setting with a computed key, which isn't followed" };
        if (ts.isPropertyAssignment(property)) site(name, property.initializer, property);
        else if (ts.isShorthandPropertyAssignment(property)) {
          // { basePath }: the value of a name declared at the top of the
          // file, unless a function or block around it declares its own,
          // such as a parameter, whose value isn't known here.
          if (declaredInside(property.name)) {
            site(name, null, property);
            continue;
          }
          consumed.add(property.name);
          followed.add(name);
          site(name, topLevelInitializer(name), property);
        }
        // A method or accessor: its value comes from running it.
        else site(name, null, property);
      }
      return null;
    }

    if (ts.isIdentifier(expression)) {
      consumed.add(expression);
      const name = expression.text;
      if (following.has(name)) return { line, detail: `refers to ${name} from inside itself, which isn't followed` };
      if (followed.has(name)) return null;
      followed.add(name);
      const initializer = topLevelInitializer(name);
      if (initializer === null) return { line, detail: `takes its config from ${name}, which isn't declared with a value at the top of the file` };
      return read(initializer, new Set([...following, name]), invoked);
    }

    if (ts.isArrowFunction(expression) || ts.isFunctionExpression(expression)) {
      if (!invoked) return { line, detail: "spreads or passes on a function, which Next doesn't call, so what it holds isn't followed" };
      const returned = soleReturn(expression.body);
      if (returned === null) return { line, detail: "builds its config in a function, which isn't followed" };
      return read(returned, following, false);
    }

    if (ts.isCallExpression(expression)) {
      const [config] = expression.arguments;
      if (config === undefined) return { line, detail: `takes its config from ${expression.expression.getText(tree)}(), which isn't followed` };
      return read(config, following, false);
    }

    return { line, detail: `exports ${expression.getText(tree)}, which isn't followed` };
  };

  /** Any use of a followed name that wasn't the reading itself. */
  const otherUse = (): Unfollowed | null => {
    let use: Unfollowed | null = null;
    const visit = (node: ts.Node): void => {
      if (use !== null) return;
      if (ts.isIdentifier(node) && followed.has(node.text) && !consumed.has(node) && isReference(node) && !declaredInside(node)) {
        use = { line: lineOf(tree, node), detail: `uses ${node.text} other than as the config it exports, and what that does to it isn't followed` };
        return;
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
    return use;
  };

  return { read: (node: ts.Expression) => read(node, new Set(), true) ?? otherUse() };
}

/**
 * Whether an identifier refers to a value rather than naming something: not
 * a property's name, a label, or the name a declaration gives.
 */
function isReference(node: ts.Identifier): boolean {
  const { parent } = node;
  if (ts.isPropertyAccessExpression(parent)) return parent.expression === node;
  if (ts.isQualifiedName(parent)) return parent.left === node;
  if (ts.isLabeledStatement(parent) || ts.isBreakStatement(parent) || ts.isContinueStatement(parent)) return false;
  if (ts.isBindingElement(parent)) return parent.name !== node && parent.propertyName !== node;
  if (
    ts.isPropertyAssignment(parent) ||
    ts.isMethodDeclaration(parent) ||
    ts.isPropertyDeclaration(parent) ||
    ts.isGetAccessorDeclaration(parent) ||
    ts.isSetAccessorDeclaration(parent) ||
    ts.isPropertySignature(parent) ||
    ts.isMethodSignature(parent) ||
    ts.isVariableDeclaration(parent) ||
    ts.isParameter(parent) ||
    ts.isFunctionDeclaration(parent) ||
    ts.isFunctionExpression(parent) ||
    ts.isClassDeclaration(parent) ||
    ts.isClassExpression(parent) ||
    ts.isImportSpecifier(parent) ||
    ts.isImportClause(parent) ||
    ts.isNamespaceImport(parent) ||
    ts.isTypeAliasDeclaration(parent) ||
    ts.isInterfaceDeclaration(parent)
  ) {
    return parent.name !== node;
  }
  return true;
}

/** Whether a function, block or loop between the identifier and the top of the file declares the same name. */
function declaredInside(node: ts.Identifier): boolean {
  const name = node.text;
  const binds = (n: ts.BindingName | undefined) => n !== undefined && boundNames(n).some((id) => id.text === name);
  for (let scope = node.parent; !ts.isSourceFile(scope); scope = scope.parent) {
    if (ts.isFunctionLike(scope)) {
      if (scope.parameters.some((p) => binds(p.name))) return true;
      if (ts.isFunctionExpression(scope) && scope.name?.text === name) return true;
    }
    if (ts.isClassExpression(scope) && scope.name?.text === name) return true;
    if (ts.isCatchClause(scope) && binds(scope.variableDeclaration?.name)) return true;
    if ((ts.isForStatement(scope) || ts.isForInStatement(scope) || ts.isForOfStatement(scope)) && scope.initializer !== undefined && ts.isVariableDeclarationList(scope.initializer)) {
      if (scope.initializer.declarations.some((d) => binds(d.name))) return true;
    }
    if (ts.isBlock(scope) || ts.isCaseClause(scope) || ts.isDefaultClause(scope) || ts.isModuleBlock(scope)) {
      for (const statement of scope.statements) {
        if (ts.isVariableStatement(statement) && statement.declarationList.declarations.some((d) => binds(d.name))) return true;
        if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name?.text === name) return true;
      }
    }
  }
  return false;
}

/**
 * The value each name is declared with at the top of the file, built once.
 * Null for a name declared there more than once, or without a value.
 */
function topLevelInitializers(tree: ts.SourceFile): Map<string, ts.Expression | null> {
  const index = new Map<string, ts.Expression | null>();
  for (const statement of tree.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const d of statement.declarationList.declarations) {
      if (!ts.isIdentifier(d.name)) continue;
      index.set(d.name.text, index.has(d.name.text) ? null : (d.initializer ?? null));
    }
  }
  return index;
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
