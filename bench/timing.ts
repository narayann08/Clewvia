// pnpm timing [owner/name ...]    parse a fixed list of public repositories and report what was found and how long it took
//                                 (or only the named ones from the list)

import { cpus, totalmem, tmpdir } from "node:os";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { extractArchive } from "@/lib/pipeline/archive";
import { downloadArchive } from "@/lib/pipeline/github";
import { findGaps } from "@/lib/map/coverage";
import type { RepositoryName } from "@/lib/repository-address";
import { parseSelection, selectFiles } from "@/parser/index";

// Each pinned to the default branch's head on 2026-12-17, so the counts never
// drift. The app analyses a repository's current head, so a row can be checked
// in the app for as long as that repository hasn't moved on.
const REPOSITORIES: readonly (RepositoryName & { commit: string })[] = [
  { owner: "hagopj13", name: "node-express-boilerplate", commit: "179ae84efec61b14206d0305d941daed6c6d07f9" },
  { owner: "sahat", name: "hackathon-starter", commit: "8bfdc1a025ec3d9f2ce3e3d042f13557fe66db1a" },
  { owner: "parse-community", name: "parse-server", commit: "f8dea765be2cb96428e0f3ee5436b7225cdba99c" },
  { owner: "brocoders", name: "nestjs-boilerplate", commit: "9620f159eefe38f47747d02ab162852367c5472c" },
  { owner: "shadcn-ui", name: "taxonomy", commit: "298a8857c7128a0d121e7f699dfd729f23b3966d" },
  { owner: "pmndrs", name: "zustand", commit: "e76346b36c1e29e4de747996748fda3b22cda6d9" },
  { owner: "bluesky-social", name: "social-app", commit: "9ff9fe7e2f56ad35fa60b8813c40be08bc02d3c4" },
];

// Each repository is parsed this many times; the time shown is the median.
// The first run reads files from disk cold, so a single run would mostly
// measure the disk.
const RUNS = 5;

interface Row {
  repository: string;
  commit: string;
  adapter: string;
  files: number;
  inside: number;
  followed: number;
  notFollowed: number;
  routes: number;
  routesLeftOut: number;
  seconds: number[];
}

async function measure(repository: RepositoryName & { commit: string }): Promise<Row> {
  const label = `${repository.owner}/${repository.name}`;
  const work = mkdtempSync(path.join(tmpdir(), "clewvia-timing-"));
  try {
    // Downloading and unpacking aren't timed: they measure the network.
    const tarPath = path.join(work, "archive.tar");
    const root = path.join(work, "repository");
    mkdirSync(root);
    await downloadArchive(repository, tarPath, repository.commit);
    const archive = extractArchive(tarPath, root);
    rmSync(tarPath);
    if (archive.commit !== repository.commit) throw new Error(`${label}: asked for ${repository.commit}, got ${archive.commit}`);

    let row: Row | null = null;
    const seconds: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      // The same two steps the app runs between unpacking and labelling.
      const started = performance.now();
      const result = parseSelection(selectFiles(root));
      seconds.push((performance.now() - started) / 1000);

      // The figures the app's map shows: its file count, its route count, and
      // the coverage banner's share of imports inside the repository followed.
      const gaps = findGaps(result.coverage, archive.notExtracted);
      const counts = {
        adapter: result.adapter,
        files: result.files.length,
        inside: gaps.inside,
        followed: gaps.followed,
        notFollowed: gaps.inside - gaps.followed,
        routes: result.routes.length,
        // Declarations the adapter saw but couldn't settle, so a 0 in routes
        // can be told apart from a repository with none.
        routesLeftOut: result.coverage.routesNotExtracted.length,
      };
      if (row === null) {
        row = { repository: label, commit: repository.commit.slice(0, 7), ...counts, seconds };
      } else {
        // Parsing the same files twice has to find the same things.
        for (const [key, value] of Object.entries(counts)) {
          if (Reflect.get(row, key) !== value) throw new Error(`${label}: run ${i + 1} found ${key} ${value}, run 1 found ${Reflect.get(row, key)}`);
        }
      }
    }
    if (row === null) throw new Error(`${label}: never parsed`);
    return row;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const count = new Intl.NumberFormat("en-US");
const secs = (n: number) => n.toFixed(2);

function table(rows: readonly Row[]): string {
  const header = ["Repository", "Commit", "Adapter", "Files", "Imports inside", "Followed", "Not followed", "Routes", "Left out", "Median s", "Range s"];
  const right = new Set([3, 4, 5, 6, 7, 8, 9, 10]);
  const body = rows.map((r) => [
    r.repository,
    r.commit,
    r.adapter,
    count.format(r.files),
    count.format(r.inside),
    count.format(r.followed),
    count.format(r.notFollowed),
    count.format(r.routes),
    count.format(r.routesLeftOut),
    secs(median(r.seconds)),
    `${secs(Math.min(...r.seconds))}–${secs(Math.max(...r.seconds))}`,
  ]);
  const widths = header.map((h, i) => Math.max(h.length, ...body.map((cells) => cells[i].length)));
  const line = (cells: readonly string[]) =>
    `| ${cells.map((c, i) => (right.has(i) ? c.padStart(widths[i]) : c.padEnd(widths[i]))).join(" | ")} |`;
  const rule = `| ${widths.map((w, i) => (right.has(i) ? `${"-".repeat(w - 1)}:` : "-".repeat(w))).join(" | ")} |`;
  return [line(header), rule, ...body.map(line)].join("\n");
}

async function main(): Promise<void> {
  const { positionals } = parseArgs({ allowPositionals: true });
  const unknown = positionals.filter((p) => !REPOSITORIES.some((r) => `${r.owner}/${r.name}` === p));
  if (unknown.length > 0) throw new Error(`Not in the list: ${unknown.join(", ")}`);
  const chosen = REPOSITORIES.filter((r) => positionals.length === 0 || positionals.includes(`${r.owner}/${r.name}`));

  const cpu = cpus();
  console.log(
    `${cpu[0]?.model.trim() ?? "unknown CPU"}, ${cpu.length} threads, ${Math.round(totalmem() / 1024 ** 3)} GB, ` +
      `${process.platform}, Node ${process.versions.node}; ${RUNS} runs per repository\n`,
  );
  const rows: Row[] = [];
  for (const repository of chosen) {
    process.stderr.write(`${repository.owner}/${repository.name}… `);
    const row = await measure(repository);
    process.stderr.write(`${count.format(row.files)} files, ${secs(median(row.seconds))}s\n`);
    rows.push(row);
  }
  console.log(`\n${table(rows)}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exitCode = 1;
});
