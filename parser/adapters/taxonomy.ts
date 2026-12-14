// The kinds of file each framework has, by name, and the order the rail lists
// them in. Kept apart from the adapters and importing nothing, so the browser
// can read the names without bundling a parser or a filesystem library.

/** Every adapter's name, in no particular order. "none" is what's left when no framework is recognised. */
export const FRAMEWORKS = ["nextjs", "nestjs", "express", "react", "none"] as const;
export type Framework = (typeof FRAMEWORKS)[number];

// Each name is the concrete role, never an abstraction over several: someone
// reading a NestJS repository wants "Controllers", not "Entry points".
export const ROLE_NAME = {
  // Next.js
  page: "Page routes",
  endpoint: "API endpoints",
  action: "Server actions",
  layout: "Layouts",
  fallback: "Loading & error UI",
  metadata: "Metadata files",
  instrumentation: "Instrumentation",
  // React, and Next.js, which is React underneath
  component: "Components",
  hook: "Hooks",
  // NestJS
  controller: "Controllers",
  resolver: "Resolvers",
  gateway: "Gateways",
  service: "Services",
  module: "Modules",
  repository: "Repositories",
  entity: "Entities",
  schema: "Schemas",
  dto: "DTOs",
  guard: "Guards",
  interceptor: "Interceptors",
  pipe: "Pipes",
  filter: "Filters",
  strategy: "Strategies",
  decorator: "Decorators",
  bootstrap: "Bootstrap",
  // Express
  router: "Routers",
  model: "Models",
  // Next.js's proxy and NestJS's middleware are the same thing by the same name.
  middleware: "Middleware",
  // Any repository: files a tool loads by name, whatever the framework.
  config: "Config files",
  test: "Tests",
  declaration: "Type declarations",
  // No convention names these. Only the model says it, so it's in no rail below.
  util: "Utilities",
} as const;

export type Role = keyof typeof ROLE_NAME;

/**
 * The only labels a model may give a file no convention named. None of them
 * is routable: pages, routes and controllers decide the route table and what
 * counts as an entry point, and only a convention may say those. The database
 * holds the same list (private.is_model_role).
 */
export const MODEL_ROLES = [
  "service",
  "repository",
  "model",
  "util",
  "config",
  "component",
  "hook",
] as const satisfies readonly Role[];
export type ModelRole = (typeof MODEL_ROLES)[number];

// Reading order, and fixed: what a request reaches first, then the layers
// behind it, then plumbing. A role a framework doesn't list can't be given to
// one of its files. Files with no role at all come after every list.
export const RAIL: Readonly<Record<Framework, readonly Role[]>> = {
  nextjs: [
    "page",
    "endpoint",
    "action",
    "layout",
    "fallback",
    "component",
    "hook",
    "middleware",
    "metadata",
    "instrumentation",
    "config",
    "test",
    "declaration",
  ],
  nestjs: [
    "controller",
    "resolver",
    "gateway",
    "service",
    "module",
    "repository",
    "entity",
    "schema",
    "dto",
    "guard",
    "interceptor",
    "pipe",
    "filter",
    "middleware",
    "strategy",
    "decorator",
    "bootstrap",
    "config",
    "test",
    "declaration",
  ],
  express: ["router", "controller", "service", "repository", "model", "middleware", "config", "test", "declaration"],
  react: ["component", "hook", "config", "test", "declaration"],
  none: ["config", "test", "declaration"],
};

/**
 * The categories someone opens a repository of this framework to find: the
 * routable surfaces and the layers right behind them. They're the only ones
 * with a colour.
 */
export const PRIMARY: Readonly<Record<Framework, readonly Role[]>> = {
  nextjs: ["page", "endpoint", "action"],
  nestjs: ["controller", "service", "module", "entity"],
  express: ["router", "controller", "service", "model"],
  react: ["component", "hook"],
  none: [],
};

export const FRAMEWORK_NAME: Readonly<Record<Framework, string>> = {
  nextjs: "Next.js",
  nestjs: "NestJS",
  express: "Express",
  react: "React",
  none: "none recognised",
};

/**
 * Whether the framework's adapter reads routes at all. Without it an empty
 * route table means nothing was looked for, which isn't the same as there
 * being no routes.
 */
export const EXTRACTS_ROUTES: Readonly<Record<Framework, boolean>> = {
  nextjs: true,
  nestjs: true,
  // Assembled at runtime from routers, variables and middleware chains.
  express: false,
  react: false,
  none: false,
};
