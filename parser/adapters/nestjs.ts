import { ts } from "ts-morph";
import type { Route, RouteGap, SkippedFile } from "../contract";
import type { Adapter } from "./index";
import { bare, boundNames, lineOf, literalString, literalStrings, parseSyntax, rootDependsOn } from "./syntax";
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
/** Nest's general route decorator, taking its path and method as options. */
const REQUEST_MAPPING = "RequestMapping";
const CORE = "@nestjs/core";

export const nestjs: Adapter = {
  name: "nestjs",

  detects: (root) => rootDependsOn(root, ["@nestjs/core", COMMON]),

  read(_root, sources, skipped) {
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

    const app = readApplication(sources, skipped);
    const routes: Route[] = [];
    const gaps: RouteGap[] = [];
    for (const source of sources) {
      // A file that never names @nestjs/common can't import its decorators.
      if (!source.text.includes(COMMON)) continue;
      const found = controllerRoutes(source.path, parseSyntax(source.path, source.text), app);
      // A route a test declares belongs to the application the test builds,
      // not this one.
      const inTest = isTestFile(source.path) || stemOf(source.path).endsWith(E2E_TEST);
      // Loops, not spreads: a spread of a very long list overflows the call stack.
      for (const route of found.routes) {
        if (inTest) gaps.push({ file: route.file, line: route.line, detail: "declared in a test" });
        else routes.push(route);
      }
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

/** The application's calls that register its routes: listen() calls init() when it hasn't been. */
const REGISTERS: readonly string[] = ["init", "listen"];

/** The calls that change every route's path, by method name. */
const APP_SETTINGS = ["setGlobalPrefix", "enableVersioning"] as const;

/** One application, where it's created, and each setting called on it. */
interface ApplicationSetup {
  at: string;
  prefixes: { value: Read<string>; at: string }[];
  versionings: { value: Read<Application["uri"]>; at: string }[];
}

/**
 * The global prefix and versioning, read from the files that create the
 * application with NestFactory.create. Each setting has to be literal and
 * called on the application that file creates. Any other mention of either
 * name (a call on something not traced to an application, a computed name, a
 * destructured method) leaves every route out, since it may be an
 * application's. Each file that creates one is taken as setting up the
 * application, so they have to agree: a repository that commits its build
 * creates it twice, once in src and once in dist, the same way. Two that
 * differ are two applications, and which controllers each serves isn't
 * followed. RouterModule puts module paths in front of controllers, and which
 * it reaches isn't followed either, so any reference to it leaves every route
 * out. A test sets up its own application, so tests aren't read. A source
 * file the walk couldn't read could set anything, so it leaves every route
 * out too.
 */
function readApplication(sources: readonly { path: string; text: string }[], skipped: readonly SkippedFile[]): Read<Application> {
  const isAppCode = (path: string) => !isTestFile(path) && !stemOf(path).endsWith(E2E_TEST);
  const unread = skipped.find((s) => SOURCE_EXTENSION.test(s.path) && isAppCode(s.path));
  if (unread !== undefined) {
    return { ok: false, detail: `${unread.path} wasn't read (${unread.detail}), and it could set what comes in front of every route` };
  }

  /** Settings that couldn't be tied to one application, wherever they are. */
  const unsure: { detail: string; at: string }[] = [];
  /** Per file that creates an application: the settings called on it. */
  const applications: ApplicationSetup[] = [];
  let routerModule: string | null = null;

  for (const { path, text } of sources) {
    if (!isAppCode(path)) continue;
    if (![...APP_SETTINGS, "RouterModule", "NestFactory"].some((word) => text.includes(word))) continue;
    const tree = parseSyntax(path, text, { parents: true });
    const nestName = commonNames(tree);
    const tracer = applicationTracer(tree);
    const at = (node: ts.Node) => `${path}:${lineOf(tree, node)}`;
    if (tracer.creates.length > 1) {
      unsure.push({ detail: `${path} creates ${tracer.creates.length} applications, and which controllers each serves isn't followed`, at: at(tracer.creates[1]) });
      continue;
    }
    const application: ApplicationSetup | null =
      tracer.creates.length === 1 ? { at: at(tracer.creates[0]), prefixes: [], versionings: [] } : null;
    if (application !== null) applications.push(application);
    // The name nodes of calls read below, so any other mention can be told apart.
    const read = new Set<ts.Node>();
    // Where the application first registers its routes. Nest reads the
    // settings then, so one set after it, in the order the file is written,
    // isn't settled.
    let registered: string | null = null;
    // A setting is only known to run if it's a statement of its own in the
    // same block the application is created in: one under an if, a loop or a
    // callback may not.
    const createdIn = tracer.creates.length === 1 ? blockOf(tracer.creates[0]) : null;

    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        const callee = calledMember(node.expression);
        if (callee !== null && REGISTERS.includes(callee.name) && application !== null && tracer.isApplication(callee.receiver)) {
          registered ??= at(node);
        }
        if (callee !== null && (APP_SETTINGS as readonly string[]).includes(callee.name)) {
          read.add(callee.nameNode);
          if (registered !== null) {
            unsure.push({ detail: `${callee.name} is called after the application registers its routes at ${registered}`, at: at(node) });
          } else if (application === null || !tracer.isApplication(callee.receiver)) {
            unsure.push({
              detail: `${callee.name} is called on ${callee.receiver.getText(tree)}, which isn't traced to an application NestFactory.create makes`,
              at: at(node),
            });
          } else if (createdIn === null || ownStatementIn(node) !== createdIn) {
            unsure.push({ detail: `${callee.name} isn't called as a statement in the block the application is created in, so whether it runs isn't settled`, at: at(node) });
          } else if (callee.name === "setGlobalPrefix") {
            application.prefixes.push({ value: readGlobalPrefix(tree, node.arguments), at: at(node) });
          } else {
            application.versionings.push({ value: readVersioning(node.arguments[0], nestName), at: at(node) });
          }
        }
      } else if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && !read.has(node)) {
        if (node.text === "RouterModule") routerModule ??= at(node);
        else if ((APP_SETTINGS as readonly string[]).includes(node.text)) {
          unsure.push({ detail: `${node.text} is referred to in a way that isn't a call read here`, at: at(node) });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
  }

  if (routerModule !== null) {
    return {
      ok: false,
      detail: `RouterModule, referred to at ${routerModule}, puts module paths in front of controllers' routes, and which controllers it reaches isn't followed`,
    };
  }
  const [firstUnsure] = unsure;
  if (firstUnsure !== undefined) return { ok: false, detail: `${firstUnsure.detail}, at ${firstUnsure.at}` };

  const settled: { at: string; value: Application }[] = [];
  for (const app of applications) {
    const globalPrefix = agreed(app.prefixes, "a global prefix", "");
    if (!globalPrefix.ok) return globalPrefix;
    const uri = agreed(app.versionings, "versioning", null);
    if (!uri.ok) return uri;
    settled.push({ at: app.at, value: { globalPrefix: globalPrefix.value, uri: uri.value } });
  }
  if (new Set(settled.map((s) => JSON.stringify(s.value))).size > 1) {
    return {
      ok: false,
      detail: `applications are created in ${settled.length} places (${settled.map((s) => s.at).join(", ")}) and set up differently, and which controllers each serves isn't followed`,
    };
  }
  return { ok: true, value: settled[0]?.value ?? { globalPrefix: "", uri: null } };
}

/** `a.b` or `a["b"]`: what's called, on what, and the node naming it. Null for anything else. */
function calledMember(callee: ts.Expression): { receiver: ts.Expression; name: string; nameNode: ts.Node } | null {
  if (ts.isPropertyAccessExpression(callee)) return { receiver: callee.expression, name: callee.name.text, nameNode: callee.name };
  if (ts.isElementAccessExpression(callee) && ts.isStringLiteralLike(callee.argumentExpression)) {
    return { receiver: callee.expression, name: callee.argumentExpression.text, nameNode: callee.argumentExpression };
  }
  return null;
}

/** What a name is given anywhere in a file: only an application, or something else at least once. */
type Given = "application" | "other";

/**
 * Every NestFactory.create call in a file, and whether an expression is the
 * application one made: the call itself, or a name that's only ever given
 * that call. A name declared more than once in the file, or assigned again,
 * isn't traced, so scope doesn't need following. An application handed to
 * another function isn't followed either.
 */
/** The block or file whose statement holds this node. */
function blockOf(node: ts.Node): ts.Node | null {
  for (let at: ts.Node = node; at.parent !== undefined; at = at.parent) {
    if (ts.isBlock(at.parent) || ts.isSourceFile(at.parent)) return at.parent;
  }
  return null;
}

/** The block a call is a whole statement of, through await, yield and parentheses; null if it's part of anything larger. */
function ownStatementIn(call: ts.Node): ts.Node | null {
  let at: ts.Node = call;
  while (ts.isAwaitExpression(at.parent) || ts.isYieldExpression(at.parent) || ts.isParenthesizedExpression(at.parent)) at = at.parent;
  if (!ts.isExpressionStatement(at.parent)) return null;
  const block = at.parent.parent;
  return ts.isBlock(block) || ts.isSourceFile(block) ? block : null;
}

function applicationTracer(tree: ts.SourceFile): { creates: ts.Node[]; isApplication: (receiver: ts.Expression) => boolean } {
  const core = moduleBindings(tree, CORE);
  const isCreate = (node: ts.Expression): boolean => {
    let call = bare(node);
    // Compiled output yields where the source awaited.
    while (ts.isYieldExpression(call) && call.expression !== undefined) call = bare(call.expression);
    if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)) return false;
    if (call.expression.name.text !== "create") return false;
    return core(call.expression.expression) === "NestFactory";
  };

  const creates: ts.Node[] = [];
  const givens = new Map<string, Given>();
  // A second value for a name, of any kind, makes it permanently untraceable.
  const give = (name: string, fromCreate: boolean) =>
    givens.set(name, givens.has(name) || !fromCreate ? "other" : "application");
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && isCreate(node)) creates.push(node);
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      give(node.name.text, node.initializer !== undefined && isCreate(node.initializer));
    } else if ((ts.isParameter(node) || ts.isBindingElement(node)) && ts.isIdentifier(node.name)) {
      give(node.name.text, false);
    } else if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name !== undefined) {
      give(node.name.text, false);
    } else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    ) {
      const left = bare(node.left);
      if (ts.isIdentifier(left)) give(left.text, node.operatorToken.kind === ts.SyntaxKind.EqualsToken && isCreate(node.right));
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);

  return {
    creates,
    isApplication: (receiver) => {
      const target = bare(receiver);
      if (isCreate(target)) return true;
      return ts.isIdentifier(target) && givens.get(target.text) === "application";
    },
  };
}

/**
 * How a file refers to a package's exports: by a named import, renamed or
 * not, a namespace import, or the CommonJS forms of both, `const { Get } =
 * require(...)` and `const common_1 = require(...)`, as compiled output has
 * them. Returns the export's name for an expression that is one, else null.
 * Anything else called Controller or Get isn't the package's.
 */
function moduleBindings(tree: ts.SourceFile, from: string): (node: ts.Expression) => string | null {
  const named = new Map<string, string>();
  const namespaces = new Set<string>();
  const isRequireOf = (node: ts.Expression | undefined) =>
    node !== undefined &&
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "require" &&
    node.arguments.length === 1 &&
    literalString(node.arguments[0]) === from;
  for (const statement of tree.statements) {
    if (ts.isImportDeclaration(statement) && literalString(statement.moduleSpecifier) === from) {
      const bindings = statement.importClause?.namedBindings;
      if (bindings === undefined) continue;
      if (ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text);
      else for (const element of bindings.elements) named.set(element.name.text, (element.propertyName ?? element.name).text);
    } else if (ts.isVariableStatement(statement)) {
      for (const d of statement.declarationList.declarations) {
        if (!isRequireOf(d.initializer)) continue;
        if (ts.isIdentifier(d.name)) namespaces.add(d.name.text);
        else if (ts.isObjectBindingPattern(d.name)) {
          for (const e of d.name.elements) {
            const imported = e.propertyName ?? e.name;
            if (ts.isIdentifier(e.name) && (ts.isIdentifier(imported) || ts.isStringLiteral(imported))) named.set(e.name.text, imported.text);
          }
        }
      }
    }
  }
  // A name bound to one of the package's exports that the file also
  // declares for itself somewhere, as a parameter or a local, may mean either
  // where it's used. Scope isn't followed, so it's neither.
  const declared = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && !isRequireOf(node.initializer)) {
      for (const id of boundNames(node.name)) declared.add(id.text);
    } else if (ts.isParameter(node)) {
      for (const id of boundNames(node.name)) declared.add(id.text);
    } else if ((ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isClassDeclaration(node) || ts.isClassExpression(node)) && node.name !== undefined) {
      declared.add(node.name.text);
    } else if (ts.isImportClause(node) && node.name !== undefined) {
      declared.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);

  return (node) => {
    if (ts.isIdentifier(node)) {
      const name = named.get(node.text);
      if (name === undefined) return null;
      return declared.has(node.text) ? SHADOWED : name;
    }
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && namespaces.has(node.expression.text)) {
      return declared.has(node.expression.text) ? SHADOWED : node.name.text;
    }
    return null;
  };
}

/** What moduleBindings gives for a name that's the package's in one place and the file's own in another. */
const SHADOWED = "(shadowed)";
const SHADOWED_DETAIL = "a decorator here has the name of one Nest exports, but the file declares that name for itself too, so whose it is isn't settled";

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
        if (read === null) {
          return { ok: false, detail: "the default version isn't a literal version read here, and a version can come in front of every route" };
        }
        defaultVersion = read;
        break;
      }
    }
  }
  if (type === "URI") return { ok: true, value: { prefix, defaultVersion } };
  if (type === "HEADER" || type === "MEDIA_TYPE" || type === "CUSTOM") return { ok: true, value: null };
  return unread;
}

/**
 * '1', ['1', '2'], VERSION_NEUTRAL, or a list mixing them. Null when any of
 * it isn't literal, and for a version that is only an empty string: what Nest
 * puts in the path for that isn't settled here.
 */
function readVersions(node: ts.Expression, nestName: NestName): Version[] | null {
  const one = (n: ts.Expression): Version | undefined =>
    literalString(n) ?? (nestName(n) === "VERSION_NEUTRAL" ? null : undefined);
  if (!ts.isArrayLiteralExpression(node)) {
    const version = one(node);
    return version === undefined || version === "" ? null : [version];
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
  const seen = new Set<string>();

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
      const controller: Read<Controller> | null =
        controllerDecorator !== undefined
          ? readController(tree, controllerDecorator.args, nestName)
          : own.some((d) => d.name === SHADOWED)
            ? { ok: false, detail: SHADOWED_DETAIL }
            : null;

      for (const member of node.members) {
        // Nest finds handlers on the controller's prototype, so a static method is never one.
        if (!ts.isMethodDeclaration(member)) continue;
        if (ts.getModifiers(member)?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword)) continue;
        const decorators = decoratorsOf(member);
        const methodVersion = decorators.find((d) => d.name === "Version");
        const shadowed = decorators.find((d) => d.name === SHADOWED);
        if (shadowed !== undefined) {
          gap(shadowed.node, SHADOWED_DETAIL);
          continue;
        }
        const mappings = decorators.filter((d) => HTTP_DECORATORS.has(d.name) || d.name === REQUEST_MAPPING);
        // Each of these sets the one path and method Nest keeps for a handler,
        // so with several, all but one are overwritten. Which survives isn't
        // decided here.
        if (mappings.length > 1) {
          gap(mappings[0].node, `${mappings.map((d) => `@${d.name}`).join(" and ")} on one handler: Nest keeps only one of them`);
          continue;
        }
        const [d] = mappings;
        if (d === undefined) continue;
        const method = HTTP_DECORATORS.get(d.name);
        if (method === undefined) {
          gap(d.node, "@RequestMapping's path and method aren't read");
          continue;
        }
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
        const { versions: listed, prefix } = versions.value;
        const count = (listed?.length ?? 1) * controller.value.paths.length * handlers.length;
        if (count > MAX_ROUTES_PER_DECLARATION) {
          gap(d.node, `declares ${count} routes, more than the ${MAX_ROUTES_PER_DECLARATION} read from one declaration`);
          continue;
        }
        const patterns = new Set<string>();
        const segments = listed === null ? [null] : listed.map((v) => (v === null ? null : `${prefix}${v}`));
        for (const version of segments) {
          for (const c of controller.value.paths) {
            for (const h of handlers) patterns.add(joinRoute(app.value.globalPrefix, version, c, h));
          }
        }
        // A path whose first segment is optional, as in {/:id}, is served at
        // more than one path, and a route here is one pattern from the root.
        const unrooted = [...patterns].filter((p) => !p.startsWith("/"));
        if (unrooted.length > 0) {
          gap(d.node, `${unrooted.join(", ")} starts with an optional segment, which a route here, written from the root, can't show`);
          continue;
        }
        // Postgres can't store U+0000, and no request path holds one.
        if ([...patterns].some((p) => p.includes("\u0000"))) {
          gap(d.node, "the path holds a NUL character, which no request path can");
          continue;
        }
        // The same route twice on one line, as a path listed twice or code
        // minified onto one line, is one route.
        const line = lineOf(tree, d.node);
        for (const pattern of patterns) {
          const key = JSON.stringify([line, method, pattern]);
          if (seen.has(key)) continue;
          seen.add(key);
          routes.push({ file: path, line, method, pattern });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return { routes, gaps };
}

/**
 * The versions a handler's path is served under, null for none, and what
 * comes before each in the path. Left unformatted, so the count of routes
 * can be checked first. As Nest has it: the handler's @Version, else the
 * controller's, else the application's default, and only under URI
 * versioning; otherwise a version leaves the path as it is.
 */
function versionsOf(
  app: Application,
  methodVersion: { args: readonly ts.Expression[] } | undefined,
  controllerVersion: Read<Version[]> | null,
  nestName: NestName,
): Read<{ versions: Version[] | null; prefix: string }> {
  if (app.uri === null) return { ok: true, value: { versions: null, prefix: "" } };
  // Nest takes the handler's version or else the controller's, so an empty
  // string on the handler leaves the controller's in place.
  const [first] = methodVersion?.args ?? [];
  const ownVersion = methodVersion !== undefined && !(first !== undefined && literalString(first) === "");
  let versions: Version[] | null;
  if (ownVersion) {
    versions = first === undefined ? null : readVersions(first, nestName);
    if (versions === null) return { ok: false, detail: "@Version isn't literal, and under URI versioning it comes in front of the route" };
  } else if (controllerVersion !== null) {
    if (!controllerVersion.ok) return controllerVersion;
    versions = controllerVersion.value;
  } else {
    versions = app.uri.defaultVersion;
  }
  return { ok: true, value: { versions, prefix: app.uri.prefix } };
}

/** How a file refers to @nestjs/common's exports. */
type NestName = (node: ts.Expression) => string | null;

function commonNames(tree: ts.SourceFile): NestName {
  return moduleBindings(tree, COMMON);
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
          ? { ok: false, detail: "the controller's version isn't a literal version read here, and under URI versioning it comes in front of its routes" }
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
