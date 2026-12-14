import { formatExplanation } from "./format";

// Which paths in an explanation the model made up. Plain string matching
// against the text it was shown: no model has a say, so a failure can be
// confirmed by searching that text by hand.

export interface Invented {
  /** As it's written in the explanation. */
  path: string;
  /** A path it was shown that ends the same way: shortened, then, rather than made up whole. */
  shownAs: string | null;
}

export interface PathCheck {
  /** Distinct path-shaped tokens found. */
  paths: string[];
  invented: Invented[];
}

const FILE =
  /[^/]\.(?:tsx?|jsx?|[mc][tj]s|jsonc?|mdx?|s?css|sass|less|html|ya?ml|toml|prisma|graphql|gql|sql|vue|svelte|astro|sh|ejs|pug|hbs|txt|svg|png)$/i;

/** Products named like files, and a method on an object: Next.js, res.json. With a folder in front, they're files again. */
const NOT_A_FILE =
  /^(?:(?:next|nextauth|node|react|vue|nuxt|express|nest|three|d3|chart|passport|discord|moment|day|alpine|ember|backbone)\.js|(?:res|response|req|request|reply|ctx|context|c|express|bodyParser|NextResponse)\.(?:json|html|txt))$/i;

/**
 * An asterisk that's part of a glob, src/*.ts or src/**\/a.ts, rather than
 * emphasis around a path. Formatting takes asterisks out, and would leave a
 * path nobody wrote, so these are swapped for a mark it keeps.
 */
const GLOB = /(?<=[\w/.\-\])])\*(?=\w|\.\w|\/)|(?<=\/)\*\*(?=\/)/g;
const GLOB_MARK = "\uE000";

/** Kinds of content, which have a path's shape: application/json. */
const MEDIA_TYPE = /^(?:application|text|image|audio|video|multipart|font)\/[\w.+-]+$/;

/**
 * Checks every path-shaped token of an explanation against everything the
 * model was shown: the message itself, with its lists and its source.
 */
export function checkPaths(body: string, shown: string): PathCheck {
  const shownPaths = pathsShown(shown);
  const firstSegments = new Set(
    [...shownPaths].flatMap((p) => /^([^./][^/]*)\//.exec(p)?.[1] ?? []),
  );

  const paths = new Set<string>();
  const none = { files: new Set<string>(), folders: new Set<string>() };
  for (const block of formatExplanation(body.replace(GLOB, GLOB_MARK), none)) {
    for (const inline of block.kind === "paragraph" ? block.content : block.items.flat()) {
      for (const path of pathsIn(inline.text, inline.kind === "code", shown, firstSegments)) paths.add(path);
    }
  }

  const invented = [...paths]
    .filter((path) => !wasShown(path, shown))
    .map((path) => {
      const ending = `/${path.replace(/^(?:\.{0,2}\/)+/, "")}`;
      return { path, shownAs: [...shownPaths].find((p) => p.endsWith(ending)) ?? null };
    });
  return { paths: [...paths], invented };
}

function pathsIn(text: string, isCode: boolean, shown: string, firstSegments: ReadonlySet<string>): string[] {
  // A whole code span first: a real path can hold a space or a comma.
  const whole = clean(text);
  if (isCode && FILE.test(whole) && wasShown(whole, shown)) return [whole];
  return text
    .split(/[\s"“”`,;|=→]+/)
    .map(clean)
    .filter((token) => isPath(token, firstSegments, isCode));
}

/**
 * Takes off what surrounds a path in a sentence, and a line number after it.
 * Brackets go only when they aren't the path's own: app/(shop)/[id] keeps both.
 */
function clean(token: string): string {
  let text = token.trim();
  for (;;) {
    const before = text;
    text = text
      .replace(/^['‘]+/, "")
      .replace(/(?:['’]s|[.,;:!?'’…]+)$/, "")
      .replace(/:\d+(?:[-:]\d+)?$/, "");
    for (const [open, close] of [["(", ")"], ["[", "]"], ["{", "}"]] as const) {
      const depth = text.split(open).length - text.split(close).length;
      if (text.startsWith(open) && (depth > 0 || wraps(text, open, close))) text = text.slice(1);
      if (text.endsWith(close) && text.split(open).length < text.split(close).length) text = text.slice(0, -1);
    }
    if (text === before) return text;
  }
}

/** Whether the bracket it starts with is closed by the one it ends with. */
function wraps(text: string, open: string, close: string): boolean {
  let depth = 0;
  for (const [i, char] of [...text].entries()) {
    if (char === open) depth++;
    else if (char === close && --depth === 0) return i === [...text].length - 1;
  }
  return false;
}

function isPath(token: string, firstSegments: ReadonlySet<string>, isCode: boolean): boolean {
  // A URL, a glob, a template or a call isn't naming one file.
  if (token.includes(GLOB_MARK) || /\/\/|^\w+:|[*<>{}$\\]|\(\)/.test(token)) return false;
  if (FILE.test(token)) return !NOT_A_FILE.test(token);
  if (/^\.{1,2}\/./.test(token)) return true;
  // No extension: a folder, or an import as it's written. A leading slash is a
  // route. In prose "and/or" has the same shape, so there it has to begin
  // where a path the model was shown begins.
  const at = token.indexOf("/");
  if (at <= 0) return false;
  if (firstSegments.has(token.slice(0, at))) return true;
  return isCode && /^@?[a-z][\w.-]*(?:\/[\w.()[\]@-]+)+\/?$/.test(token) && !MEDIA_TYPE.test(token);
}

/** Every file named in what the model was shown, for where paths begin and for saying what a shortened one was short for. */
function pathsShown(shown: string): Set<string> {
  const paths = new Set<string>();
  for (const token of shown.split(/[\s"'`,;]+/)) {
    if (FILE.test(token) && !token.includes("://")) paths.add(token);
  }
  return paths;
}

/**
 * Whether it's in there whole, not as a piece of something longer. Its source
 * counts: an import quoted as it's written was shown, as it's written.
 */
function wasShown(path: string, shown: string): boolean {
  // "./lib/a.ts" and "/lib/a.ts" are other ways to write lib/a.ts.
  return occurs(path, shown) || occurs(path.replace(/^\.?\//, ""), shown);
}

function occurs(path: string, shown: string): boolean {
  const plain = path.replace(/\/$/, "");
  if (plain === "") return false;
  for (let at = shown.indexOf(plain); at !== -1; at = shown.indexOf(plain, at + 1)) {
    const before = shown[at - 1] ?? " ";
    const after = shown.slice(at + plain.length, at + plain.length + 2);
    // After it, a dot ends a sentence unless a letter follows, and a slash
    // means this is the folder of something that was shown. A plus or a dollar
    // is part of a name: +page.ts, $id.tsx.
    if (!/[\w./@+$-]/.test(before) && !/^(?:[\w+$-]|\.\w)/.test(after)) return true;
  }
  return false;
}
