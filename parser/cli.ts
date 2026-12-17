// pnpm parse <directory> [--out <file>]   parse a directory, print what was found
// pnpm parse --read <file>                read a written result back and print it

import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { RAIL, ROLE_NAME } from "./adapters/taxonomy";
import { EDGE_KINDS, type ParseResult } from "./contract";
import { parseRepository } from "./index";
import { readParseResult } from "./validate";

const USAGE = "usage: pnpm parse <directory> [--out <file>]\n       pnpm parse --read <file>";

// The terminal shows a few examples per group; the --out file has every one.
const EXAMPLES = 5;

class UsageError extends Error {}

function main(): void {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { out: { type: "string" }, read: { type: "string" } },
  });

  if (values.read !== undefined) {
    if (positionals.length > 0 || values.out !== undefined) throw new UsageError(USAGE);
    const result = readParseResult(readFileSync(values.read, "utf8"));
    console.log(`read ${values.read}: every field matches the contract, every invariant holds\n`);
    print(result);
    return;
  }

  if (positionals.length !== 1) throw new UsageError(USAGE);
  const started = performance.now();
  const result = parseRepository(positionals[0]);
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.log(`parsed ${positionals[0]} in ${seconds}s\n`);
  print(result);

  if (values.out !== undefined) {
    writeFileSync(values.out, `${JSON.stringify(result, null, 2)}\n`);
    console.log(`\nwrote ${values.out}`);
  }
}

function print(result: ParseResult): void {
  const { files, edges, coverage } = result;
  // Paths, specifiers and route patterns come from the repository, and a
  // control character in one would be obeyed by the terminal, not shown.
  const line = (label: string, text: string) => console.log(printable(`${label.padEnd(14)}${text}`));
  const sub = (label: string, text: string) => console.log(printable(`  ${label.padEnd(17)} ${text}`));
  const example = (text: string) => console.log(printable(`      ${text}`));

  line("adapter", result.adapter);

  const f = coverage.files;
  line("files", `${f.found} found = ${f.parsed} parsed + ${f.skipped} skipped`);
  for (const [reason, skipped] of groupBy(coverage.skippedFiles, (s) => s.reason)) {
    const details = [...groupBy(skipped, (s) => s.detail)]
      .sort((a, b) => b[1].length - a[1].length)
      .map(([detail, group]) => (group.length === 1 ? `${detail} (${group[0].path})` : `${detail} ×${group.length}`));
    sub(`${reason} ${skipped.length}`, details.join(", "));
  }

  line(
    "not entered",
    coverage.directoriesNotEntered.length === 0
      ? "none"
      : coverage.directoriesNotEntered.map((d) => `${d.path}/ (${d.reason})`).join(", "),
  );

  const entries = files.filter((file) => file.entry);
  line(
    "entry points",
    `${entries.length}, loaded by convention; ${entries.filter((file) => file.fanIn === 0).length} of them nothing imports`,
  );

  const folders = new Set(files.map((file) => file.folder));
  line("folders", `${folders.size} distinct, one per file`);

  console.log();
  const columns = ["seen", "resolved", "external", "excluded", "unresolved"] as const;
  line("imports", `${"".padEnd(10)}${columns.map((c) => c.padStart(11)).join("")}`);
  for (const kind of EDGE_KINDS) {
    const counts = coverage.imports[kind];
    sub(kind, `${"".padEnd(6)}${columns.map((c) => String(counts[c]).padStart(11)).join("")}`);
  }

  const resolvedImports = EDGE_KINDS.reduce((sum, kind) => sum + coverage.imports[kind].resolved, 0);
  line(
    "edges",
    `${edges.length}, from ${resolvedImports} resolved imports less ${resolvedImports - edges.length} duplicates`,
  );

  const top = (key: "fanIn" | "fanOut") =>
    [...files]
      .filter((file) => file[key] > 0)
      .sort((a, b) => b[key] - a[key])
      .slice(0, EXAMPLES)
      .map((file) => `${file.path} ${file[key]}`)
      .join(", ") || "none";
  line("fan-in", top("fanIn"));
  line("fan-out", top("fanOut"));

  console.log();
  const externalTotal = coverage.external.reduce((sum, e) => sum + e.count, 0);
  line("external", `${externalTotal} imports of ${coverage.external.length} names`);
  for (const [reason, targets] of groupBy(coverage.external, (e) => e.reason)) {
    const names = targets.slice(0, 12).map((t) => `${t.name} ${t.count}`);
    if (targets.length > 12) names.push(`${targets.length - 12} more`);
    sub(reason, names.join(", "));
  }

  line("excluded", String(coverage.excluded.length));
  for (const [key, group] of groupBy(coverage.excluded, (e) => `${e.reason}: ${e.detail}`)) {
    sub(String(group.length), key);
    for (const e of group.slice(0, EXAMPLES)) example(`${e.from}:${e.line}  ${e.specifier} → ${e.target}`);
    if (group.length > EXAMPLES) example(`… ${group.length - EXAMPLES} more`);
  }

  line("unresolved", String(coverage.unresolved.length));
  for (const [reason, group] of groupBy(coverage.unresolved, (u) => u.reason)) {
    sub(`${reason} ${group.length}`, "");
    for (const u of group.slice(0, EXAMPLES)) example(`${u.from}:${u.line}  ${u.specifier}  — ${u.detail}`);
    if (group.length > EXAMPLES) example(`… ${group.length - EXAMPLES} more`);
  }

  console.log();
  const roles = groupBy(files, (file) => file.role ?? "");
  const named = RAIL[result.adapter].filter((role) => roles.has(role));
  line(
    "roles",
    [...named.map((role) => `${ROLE_NAME[role]} ${roles.get(role)?.length}`), `unclassified ${roles.get("")?.length ?? 0}`].join(
      ", ",
    ),
  );

  const at = (file: string, n: number | null) => (n === null ? file : `${file}:${n}`);
  line("routes", String(result.routes.length));
  for (const r of result.routes.slice(0, EXAMPLES * 4)) example(`${r.method.padEnd(8)}${r.pattern}  ${at(r.file, r.line)}`);
  if (result.routes.length > EXAMPLES * 4) example(`… ${result.routes.length - EXAMPLES * 4} more`);
  line("not extracted", String(coverage.routesNotExtracted.length));
  for (const [detail, group] of groupBy(coverage.routesNotExtracted, (g) => g.detail)) {
    sub(String(group.length), detail);
    for (const g of group.slice(0, EXAMPLES)) example(at(g.file, g.line));
    if (group.length > EXAMPLES) example(`… ${group.length - EXAMPLES} more`);
  }

  console.log();
  line("configs", coverage.configs.length === 0 ? "none found" : "");
  for (const config of coverage.configs) {
    sub(config.path, config.problems.length === 0 ? "ok" : config.problems.join("; "));
  }
}

/** Control characters written out as escapes, so they show instead of acting. */
function printable(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f-\u009f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group) group.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}

try {
  main();
} catch (error) {
  if (error instanceof UsageError) console.error(error.message);
  else console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exitCode = 1;
}
