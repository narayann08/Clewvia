import { ts } from "ts-morph";
import type { Route, RouteGap } from "../contract";
import type { Adapter } from "./index";
import { lineOf, literalString, literalStrings, parseSyntax, rootDependsOn } from "./syntax";
import type { Role } from "./taxonomy";
import { isTestFile } from "./tooling";

// NestJS conventions. A file's role is the suffix its name ends in, the way
// the Nest CLI names what it generates. A route is the controller's path and
// the handler's path together, read from the two decorators, behind whatever
// the application puts in front of every route.

/** users.controller.ts, jwt-auth.guard.ts: the part after the last dot of the name. */
const SUFFIX_ROLES = new Map<string, Role>([
  ["controller", "controller"],
  ["resolver", "resolver"],
  ["gateway", "gateway"],
  ["service", "service"],
  ["module", "module"],
  ["repository", "repository"],
  ["entity", "entity"],
  ["schema", "schema"],
  ["dto", "dto"],
  ["guard", "guard"],
  ["interceptor", "interceptor"],
  ["pipe", "pipe"],
  ["filter", "filter"],
  ["middleware", "middleware"],
  ["strategy", "strategy"],
  ["decorator", "decorator"],
]);

const SOURCE_EXTENSION = /\.[cm]?[jt]sx?$/;
/** What `nest start` runs, and what the Nest CLI's end-to-end test setup looks for. */
const BOOTSTRAP = "main";
const E2E_TEST = ".e2e-spec";

/** Each @nestjs/common decorator that declares a route, and the method it registers. */
const HTTP_DECORATORS = new Map<string, string>([
  ["Get", "GET"],
  ["Post", "POST"],
  ["Put", "PUT"],
  ["Delete", "DELETE"],
  ["Patch", "PATCH"],
  ["Options", "OPTIONS"],
  ["Head", "HEAD"],
  ["All", "ALL"],
  ["Search", "SEARCH"],
  ["Propfind", "PROPFIND"],
  ["Proppatch", "PROPPATCH"],
  ["Mkcol", "MKCOL"],
  ["Copy", "COPY"],
  ["Move", "MOVE"],
  ["Lock", "LOCK"],
  ["Unlock", "UNLOCK"],
  // Server-sent events are registered as a GET.
  ["Sse", "GET"],
]);

/** What URI versioning puts before the version unless told otherwise: /v1. */
const DEFAULT_VERSION_PREFIX = "v";

const COMMON = "@nestjs/common";

const MAX_ROUTES_PER_DECLARATION = 1000;
const CORE = "@nestjs/core";

export const nestjs: Adapter = {
  name: "nestjs",

  detects: (root) => rootDependsOn(root, ["@nestjs/core", COMMON]),

  read(_root, sources) {
    const entries = new Set<string>();
    const roles = new Map<string, Role>();
    for (const { path } of sources) {
      const name = stemOf(path);
      if (name === BOOTSTRAP) {
        roles.set(path, "bootstrap");
        entries.add(path);
      } else if (name.endsWith(E2E_TEST)) {
        roles.set(path, "test");
        entries.add(path);
      } else if (name.includes(".")) {
        const role = SUFFIX_ROLES.get(name.slice(name.lastIndexOf(".") + 1));
        if (role !== undefined) roles.set(path, role);
      }
    }

    const app = readApplication(sources);
    const routes: Route[] = [];
    const gaps: RouteGap[] = [];
    for (const source of sources) {
      // A file that never names @nestjs/common can't import its decorators.
      if (!source.text.includes(COMMON)) continue;
      const found = controllerRoutes(source.path, parseSyntax(source.path, source.text), app);
      // Loops, not spreads: a spread of a very long list overflows the call stack.
      for (const route of found.routes) routes.push(route);
      for (const gap of found.gaps) gaps.push(gap);
    }
    return { entries, roles, routes, routesNotExtracted: gaps };
  },
};

/** The file's name without its extension: users.controller for users.controller.ts. */
function stemOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1).replace(SOURCE_EXTENSION, "");
}

type Read<T> = { ok: true; value: T } | { ok: false; detail: string };

/** A version a route is served under. Null is VERSION_NEUTRAL: served with no version in the path. */
type Version = string | null;

/** What the application does to every route's path, set where it starts. */
interface Application {
  /** Comes first in every route. */
  globalPrefix: string;
  /**
   * URI versioning, when it's on: a version goes into the path, after the
   * global prefix. Null when versioning is off or reads the version from the
   * request instead, which leaves every path as its decorators make it.
   */
  uri: { prefix: string; defaultVersion: Version[] | null } | null;
}

/**
 * The global prefix and versioning, read from wherever the application sets
 * them. Each has to be literal, and the same wherever it's set, or every
 * route is left out: either one changes every path. RouterModule puts module paths in front of
 * controllers, and which controllers each reaches isn't followed, so it
 * leaves every route out too. A test sets up its own application, so tests
 * aren't read.
 */
function readApplication(sources: readonly { path: string; text: string }[]): Read<Application> {
  const prefixes: { value: Read<string>; at: string }[] = [];
  const versionings: { value: Read<Application["uri"]>; at: string }[] = [];
  let routerModule: string | null = null;

  for (const { path, text } of sources) {
    if (isTestFile(path) || stemOf(path).endsWith(E2E_TEST)) continue;
    if (!["setGlobalPrefix", "enableVersioning", "RouterModule"].some((word) => text.includes(word))) continue;
    const tree = parseSyntax(path, text);
    const nestName = commonNames(tree);
    const at = (node: ts.Node) => `${path}:${lineOf(tree, node)}`;
    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node) && literalString(node.moduleSpecifier) === CORE) {
        const named = node.importClause?.namedBindings;
        if (named && ts.isNamedImports(named)) {
          for (const element of named.elements) {
            if ((element.propertyName ?? element.name).text === "RouterModule") routerModule ??= at(node);
          }
        }
      } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const method = node.expression.name.text;
        if (method === "setGlobalPrefix") prefixes.push({ value: readGlobalPrefix(tree, node.arguments), at: at(node) });
        else if (method === "enableVersioning") {
          versionings.push({ value: readVersioning(node.arguments[0], nestName), at: at(node) });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }

  if (routerModule !== null) {
    return {
      ok: false,
      detail: `RouterModule, imported at ${routerModule}, puts module paths in front of controllers' routes, and which controllers it reaches isn't followed`,
    };
  }
  const globalPrefix = agreed(prefixes, "a global prefix", "");
  if (!globalPrefix.ok) return globalPrefix;
  const uri = agreed(versionings, "versioning", null);
  if (!uri.ok) return uri;
  return { ok: true, value: { globalPrefix: globalPrefix.value, uri: uri.value } };
}

/**
 * A setting read from everywhere it's set: the fallback if nowhere, its value
 * if every place reads the same, unsettled otherwise. A repository that
 * commits its build sets it twice, once in src and once in dist.
 */
function agreed<T>(sites: readonly { value: Read<T>; at: string }[], what: string, fallback: T): Read<T> {
  if (sites.length === 0) return { ok: true, value: fallback };
  const unread = sites.find((s) => !s.value.ok);
  if (unread !== undefined && !unread.value.ok) return { ok: false, detail: `${unread.value.detail}, at ${unread.at}` };
  const values = new Set(sites.map((s) => (s.value.ok ? JSON.stringify(s.value.value) : "")));
  if (values.size > 1) {
    return { ok: false, detail: `${what} is set differently in ${sites.length} places (${sites.map((s) => s.at).join(", ")}), and which applies isn't settled here` };
  }
  return sites[0].value;
}

function readGlobalPrefix(tree: ts.SourceFile, args: readonly ts.Expression[]): Read<string> {
  const [first] = args;
  const value = first === undefined ? null : literalString(first);
  if (value === null) {
    return { ok: false, detail: `the global prefix isn't a literal string${first === undefined ? "" : ` (${first.getText(tree)})`}, and it comes first in every route` };
  }
  // The second argument's exclude list takes some routes back out of the prefix.
  if (args.length > 1) return { ok: false, detail: "the global prefix leaves out the routes its options exclude, and which those are isn't followed" };
  return { ok: true, value };
}

/**
 * enableVersioning's options, for what they do to paths. Only URI versioning
 * changes a path; header, media type and custom versioning read the request.
 * Called with nothing, it's URI versioning with no default version.
 */
function readVersioning(options: ts.Expression | undefined, nestName: NestName): Read<Application["uri"]> {
  if (options === undefined) return { ok: true, value: { prefix: DEFAULT_VERSION_PREFIX, defaultVersion: null } };
  const unread: Read<Application["uri"]> = {
    ok: false,
    detail: "the versioning options aren't all written out, and a version can come in front of every route",
  };
  if (!ts.isObjectLiteralExpression(options)) return unread;
  let type: string | null = null;
  let prefix = DEFAULT_VERSION_PREFIX;
  let defaultVersion: Version[] | null = null;
  for (const property of options.properties) {
    if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name)) return unread;
    const value = property.initializer;
    switch (property.name.text) {
      case "type":
        if (!ts.isPropertyAccessExpression(value) || nestName(value.expression) !== "VersioningType") return unread;
        type = value.name.text;
        break;
      case "prefix": {
        // false: the version alone, with nothing in front of it.
        const text = value.kind === ts.SyntaxKind.FalseKeyword ? "" : literalString(value);
        if (text === null) return unread;
        prefix = text;
        break;
      }
      case "defaultVersion": {
        const read = readVersions(value, nestName);
        if (read === null) return unread;
        defaultVersion = read;
        break;
      }
    }
  }
  if (type === "URI") return { ok: true, value: { prefix, defaultVersion } };
  if (type === "HEADER" || type === "MEDIA_TYPE" || type === "CUSTOM") return { ok: true, value: null };
  return unread;
}

/** '1', ['1', '2'], VERSION_NEUTRAL, or a list mixing them. Null when any of it isn't literal. */
function readVersions(node: ts.Expression, nestName: NestName): Version[] | null {
  const one = (n: ts.Expression): Version | undefined =>
    literalString(n) ?? (nestName(n) === "VERSION_NEUTRAL" ? null : undefined);
  if (!ts.isArrayLiteralExpression(node)) {
    const version = one(node);
    return version === undefined ? null : [version];
  }
  const versions: Version[] = [];
  for (const element of node.elements) {
    const version = one(element);
    if (version === undefined) return null;
    versions.push(version);
  }
  return versions;
}

/** Routes declared by the controllers in one file. */
function controllerRoutes(path: string, tree: ts.SourceFile, app: Read<Application>): { routes: Route[]; gaps: RouteGap[] } {
  const routes: Route[] = [];
  const gaps: RouteGap[] = [];
  const nestName = commonNames(tree);
  const gap = (node: ts.Node, detail: string) => gaps.push({ file: path, line: lineOf(tree, node), detail });

  /** A decorator called as one from @nestjs/common: its exported name and its arguments. */
  const decorator = (d: ts.Decorator): { name: string; args: readonly ts.Expression[] } | null => {
    if (!ts.isCallExpression(d.expression)) return null;
    const name = nestName(d.expression.expression);
    return name === null ? null : { name, args: d.expression.arguments };
  };
  const decoratorsOf = (node: ts.Node) =>
    (ts.canHaveDecorators(node) ? (ts.getDecorators(node) ?? []) : []).flatMap((d) => {
      const found = decorator(d);
      return found === null ? [] : [{ ...found, node: d }];
    });

  const visit = (node: ts.Node): void => {
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
      const own = decoratorsOf(node);
      const controllerDecorator = own.find((d) => d.name === "Controller");
      const base = node.heritageClauses?.find((h) => h.token === ts.SyntaxKind.ExtendsKeyword)?.types[0];
      if (controllerDecorator !== undefined && base !== undefined) {
        gap(base, `extends ${base.expression.getText(tree)}, and any route it inherits from there isn't followed`);
      }
      const controller =
        controllerDecorator === undefined ? null : readController(tree, controllerDecorator.args, nestName);

      for (const member of node.members) {
        if (!ts.isMethodDeclaration(member)) continue;
        const decorators = decoratorsOf(member);
        const methodVersion = decorators.find((d) => d.name === "Version");
        for (const d of decorators) {
          const method = HTTP_DECORATORS.get(d.name);
          if (method === undefined) continue;
          if (controller === null) {
            gap(d.node, "a handler in a class with no @Controller: its routes exist only in controllers that extend it, which aren't followed");
            continue;
          }
          if (!app.ok) {
            gap(d.node, app.detail);
            continue;
          }
          if (!controller.ok) {
            gap(d.node, controller.detail);
            continue;
          }
          const handlerPaths = readPaths(tree, d.args, `@${d.name}`);
          if (!handlerPaths.ok) {
            gap(d.node, handlerPaths.detail);
            continue;
          }
          const versions = versionsOf(app.value, methodVersion, controller.value.version, nestName);
          if (!versions.ok) {
            gap(d.node, versions.detail);
            continue;
          }
          // A handler given an empty list answers at the controller's own path, as Nest has it.
          const handlers = handlerPaths.value.length === 0 ? ["/"] : handlerPaths.value;
          // Every version, controller path and handler path multiply. A real
          // controller stays far below this; past it the declaration is left
          // out rather than letting one file exhaust the server's memory.
          const count = versions.value.length * controller.value.paths.length * handlers.length;
          if (count > MAX_ROUTES_PER_DECLARATION) {
            gap(d.node, `declares ${count} routes, more than the ${MAX_ROUTES_PER_DECLARATION} read from one declaration`);
            continue;
          }
          for (const version of versions.value) {
            for (const c of controller.value.paths) {
              for (const h of handlers) {
                routes.push({
                  file: path,
                  line: lineOf(tree, d.node),
                  method,
                  pattern: joinRoute(app.value.globalPrefix, version, c, h),
                });
              }
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return { routes, gaps };
}

/**
 * The version segments a handler's path is served under, each with its
 * prefix, or null for none. As Nest has it: the handler's @Version, else the
 * controller's, else the application's default, and only under URI
 * versioning; otherwise a version leaves the path as it is.
 */
function versionsOf(
  app: Application,
  methodVersion: { args: readonly ts.Expression[] } | undefined,
  controllerVersion: Read<Version[]> | null,
  nestName: NestName,
): Read<(string | null)[]> {
  if (app.uri === null) return { ok: true, value: [null] };
  let versions: Version[] | null;
  if (methodVersion !== undefined) {
    const [first] = methodVersion.args;
    versions = first === undefined ? null : readVersions(first, nestName);
    if (versions === null) return { ok: false, detail: "@Version isn't literal, and under URI versioning it comes in front of the route" };
  } else if (controllerVersion !== null) {
    if (!controllerVersion.ok) return controllerVersion;
    versions = controllerVersion.value;
  } else {
    versions = app.uri.defaultVersion;
  }
  const { prefix } = app.uri;
  return { ok: true, value: versions === null ? [null] : versions.map((v) => (v === null ? null : `${prefix}${v}`)) };
}

/**
 * How this file refers to @nestjs/common's exports: by a named import,
 * renamed or not, or through a namespace import. Anything else called
 * Controller or Get isn't Nest's.
 */
type NestName = (node: ts.Expression) => string | null;

function commonNames(tree: ts.SourceFile): NestName {
  const named = new Map<string, string>();
  const namespaces = new Set<string>();
  for (const statement of tree.statements) {
    if (!ts.isImportDeclaration(statement) || literalString(statement.moduleSpecifier) !== COMMON) continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings === undefined) continue;
    if (ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
    else for (const element of bindings.elements) named.set(element.name.text, (element.propertyName ?? element.name).text);
  }
  return (callee) => {
    if (ts.isIdentifier(callee)) return named.get(callee.text) ?? null;
    if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && namespaces.has(callee.expression.text)) {
      return callee.name.text;
    }
    return null;
  };
}

interface Controller {
  paths: string[];
  /** Null when the controller doesn't give one. */
  version: Read<Version[]> | null;
}

/** @Controller(), @Controller('users'), @Controller(['a', 'b']), @Controller({ path: 'users', version: '1' }). */
function readController(tree: ts.SourceFile, args: readonly ts.Expression[], nestName: NestName): Read<Controller> {
  const [options] = args;
  // Nest's own default when no path is given.
  if (options === undefined) return { ok: true, value: { paths: ["/"], version: null } };
  if (!ts.isObjectLiteralExpression(options)) {
    const paths = readPaths(tree, args, "@Controller");
    return paths.ok ? { ok: true, value: { paths: paths.value, version: null } } : paths;
  }
  let paths: Read<string[]> = { ok: true, value: ["/"] };
  let version: Read<Version[]> | null = null;
  for (const property of options.properties) {
    if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name)) {
      return { ok: false, detail: "@Controller's options aren't all written out, so its path isn't settled" };
    }
    const key = property.name.text;
    if (key === "path") paths = readPaths(tree, [property.initializer], "@Controller");
    else if (key === "host") return { ok: false, detail: "the controller only answers on a given host, which a path pattern can't show" };
    else if (key === "version") {
      const read = readVersions(property.initializer, nestName);
      version =
        read === null
          ? { ok: false, detail: "the controller's version isn't literal, and under URI versioning it comes in front of its routes" }
          : { ok: true, value: read };
    }
  }
  return paths.ok ? { ok: true, value: { paths: paths.value, version } } : paths;
}

/** A decorator's path argument: absent, one literal string, or a literal list of them. */
function readPaths(tree: ts.SourceFile, args: readonly ts.Expression[], what: string): Read<string[]> {
  const [first] = args;
  if (first === undefined) return { ok: true, value: ["/"] };
  const one = literalString(first);
  if (one !== null) return { ok: true, value: [one] };
  const several = literalStrings(first);
  if (several !== null) return { ok: true, value: several };
  return { ok: false, detail: `${what}'s path isn't a literal string: ${first.getText(tree)}` };
}

// Nest's own joining, from its RoutePathFactory: the version first, then each
// part with a leading slash, a trailing slash coming off before the next is
// added, then the global prefix in front. The whole keeps a leading slash and
// loses a trailing one.

function addLeadingSlash(path: string): string {
  return path === "" ? "" : path.startsWith("/") || path.startsWith("{/") ? path : `/${path}`;
}

function stripEndSlash(path: string): string {
  return path.endsWith("/") ? path.slice(0, -1) : path;
}

/** version: the version segment with its prefix, as in "v1", or null for none. */
function joinRoute(globalPrefix: string, version: string | null, controller: string, handler: string): string {
  let path = version === null ? "" : `/${version}`;
  for (const part of [controller, handler]) {
    const fragment = addLeadingSlash(part);
    if (fragment !== "") path = stripEndSlash(path) + fragment;
  }
  if (globalPrefix !== "") path = stripEndSlash(addLeadingSlash(globalPrefix)) + path;
  path = addLeadingSlash(path === "" ? "/" : path);
  return path === "/" ? path : stripEndSlash(path);
}
