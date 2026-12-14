// The model's answer, read into what the pane can draw: paragraphs, bullets,
// bold, inline code, and paths to click. The prompt allows three pieces of
// markdown, and models don't reliably keep to it, so anything else is taken
// apart here rather than printed: markup is dropped and its words are kept.
// Pure.

export type Inline =
  | { kind: "text"; text: string; bold: boolean }
  | { kind: "code"; text: string; bold: boolean }
  /** A file or a folder on the map. `text` is how it was written. */
  | { kind: "file" | "folder"; text: string; path: string; bold: boolean };

export type Block = { kind: "paragraph"; content: Inline[] } | { kind: "list"; items: Inline[][] };

/** What can be linked to: every file, and the folders drawn on the map. */
export interface Places {
  files: { has(path: string): boolean };
  folders: { has(path: string): boolean };
}

const FENCE = /^\s*(```|~~~)/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
// One # with no space after it can be a word, like #define. More can't.
const HEADING = /^\s*(?:#{2,6}\s*|#(?:\s+|$))/;
const BULLET = /^\s*(?:[-*+•]|\d+[.)])\s+/;

export function formatExplanation(body: string, places: Places): Block[] {
  const raw: ({ kind: "paragraph"; text: string } | { kind: "list"; items: string[] })[] = [];
  // Whether the next plain line carries on the block before it.
  let open = false;
  for (const line of body.split(/\r?\n/)) {
    const last = raw.at(-1);
    if (line.trim() === "" || FENCE.test(line) || RULE.test(line)) {
      open = false;
    } else if (HEADING.test(line)) {
      const text = line.replace(HEADING, "").replace(/\s+#+\s*$/, "");
      if (text !== "") raw.push({ kind: "paragraph", text });
      open = false;
    } else if (BULLET.test(line)) {
      const text = line.replace(BULLET, "");
      if (last?.kind === "list") last.items.push(text);
      else raw.push({ kind: "list", items: [text] });
      open = true;
    } else {
      const text = line.trim().replace(/^>\s*/, "");
      if (!open || last === undefined) raw.push({ kind: "paragraph", text });
      else if (last.kind === "paragraph") last.text += ` ${text}`;
      else last.items.push(`${last.items.pop() ?? ""} ${text}`);
      open = true;
    }
  }
  return raw.map((b) =>
    b.kind === "paragraph"
      ? { kind: "paragraph", content: inline(b.text, places) }
      : { kind: "list", items: b.items.map((item) => inline(item, places)) },
  );
}

function inline(text: string, places: Places): Inline[] {
  // Code first, so asterisks inside it stay the code's own. A run of
  // backticks with no partner isn't code, and goes.
  const parts: { code: boolean; text: string }[] = [];
  let from = 0;
  for (const match of text.matchAll(/(`+)(.+?)\1(?!`)/g)) {
    parts.push({ code: false, text: text.slice(from, match.index) });
    parts.push({ code: true, text: (match[2] ?? "").trim() });
    from = match.index + match[0].length;
  }
  parts.push({ code: false, text: text.slice(from) });

  // An odd number of ** leaves the last one closing nothing.
  const marks = parts.reduce((sum, p) => sum + (p.code ? 0 : p.text.split("**").length - 1), 0);
  let left = marks - (marks % 2);
  let bold = false;
  const out: Inline[] = [];
  for (const part of parts) {
    if (part.code) {
      if (part.text !== "") out.push(code(part.text, bold, places));
      continue;
    }
    for (const [i, piece] of part.text.split("**").entries()) {
      if (i > 0 && left > 0) {
        bold = !bold;
        left--;
      }
      out.push(...prose(piece.replace(/[`*]/g, ""), bold, places));
    }
  }
  return out;
}

function code(text: string, bold: boolean, places: Places): Inline {
  // A line number after a path is about the path.
  const path = text.replace(/:\d+(?:-\d+)?$/, "");
  return place(text, path, bold, places, true) ?? { kind: "code", text, bold };
}

/** Plain words, with any that are a path made into one. */
function prose(text: string, bold: boolean, places: Places): Inline[] {
  const out: Inline[] = [];
  const words = (plain: string) => {
    const last = out.at(-1);
    if (plain === "") return;
    if (last?.kind === "text") last.text += plain;
    else out.push({ kind: "text", text: plain, bold });
  };
  for (const token of text.split(/(\s+)/)) {
    const found = pathIn(token, bold, places);
    if (found === null) {
      words(token);
      continue;
    }
    words(token.slice(0, found.start));
    out.push(found.link);
    words(token.slice(found.start + found.link.text.length));
  }
  return out;
}

/** Characters tried off each end of a word. */
const MOST_TRIMMED = 8;

/**
 * The path in a word, if it holds one. Punctuation comes off the ends a
 * character at a time, trying what's left each time, because brackets and dots
 * are also how real paths begin and end: app/(shop)/[id]/page.tsx. Only so
 * many come off each end: every pairing is tried, and a model stuck repeating
 * a bracket would otherwise hold up the page.
 */
function pathIn(token: string, bold: boolean, places: Places): { start: number; link: Inline } | null {
  for (let start = 0; start === 0 || /[([{"'“‘]/.test(token[start - 1] ?? ""); start++) {
    if (start >= token.length || start > MOST_TRIMMED) return null;
    for (let end = token.length; end > start && end >= token.length - MOST_TRIMMED; end--) {
      const text = token.slice(start, end);
      const link = place(text, text, bold, places, false);
      if (link !== null) return { start, link };
      if (!/[)\]}"'”’.,;:!?]$/.test(text) && !/['’]s$/.test(text)) break;
    }
  }
  return null;
}

/** Only an exact match is a link. A near one would be a guess about which file was meant. */
function place(text: string, path: string, bold: boolean, places: Places, isCode: boolean): Inline | null {
  // The map calls the root folder "."; "./" is how it's written.
  const plain = path === "./" ? "." : path.replace(/^\.?\//, "");
  if (places.files.has(plain)) return { kind: "file", text, path: plain, bold };
  // In prose, "lib" is also a word: a folder needs a slash to be one.
  const folder = plain.replace(/\/$/, "");
  if ((isCode || plain.includes("/")) && places.folders.has(folder)) return { kind: "folder", text, path: folder, bold };
  return null;
}
