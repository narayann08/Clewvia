// pnpm eval:prompts [--model <name>]    the current explanation prompt against the retired one

import { run } from "./setup";
import { parseArgs } from "node:util";
import { Client } from "langsmith";
import { evaluate } from "langsmith/evaluation";
import { contentKey } from "@/lib/ai/cache";
import { MODELS } from "@/lib/ai/client";
import { explain, shownToModel, type Explanation } from "@/lib/explain/explain";
import { checkPaths } from "@/lib/explain/invented";
import { describePaths, PATHS_KEY, pathScore } from "@/lib/explain/live";
import { fileQuestion, type Question } from "@/lib/explain/question";
import { findGaps } from "@/lib/map/coverage";
import { neighbourIndex } from "@/lib/map/details";
import { explanations as cache } from "./cache";
import { JUDGE, judge } from "./judge";
import { parsePinned, type Pinned } from "./repository";
import { RETIRED_FILE_INSTRUCTIONS } from "./retired-prompt";

// Few on purpose. Each is a call per prompt, and the free tier allows the
// app's model twenty a day. In each repository: a file much is built on, one
// that does one small thing, and one nothing was found to import.
const FILES: readonly (Pinned & { paths: readonly string[] })[] = [
  {
    owner: "sahat",
    name: "hackathon-starter",
    commit: "3a4549f5e2b68fa19a351747e79dd06fd176aa76",
    paths: ["config/nodemailer.js", "config/flash.js", "test/tools/start-with-memory-db.js"],
  },
  {
    owner: "pmndrs",
    name: "zustand",
    commit: "e76346b36c1e29e4de747996748fda3b22cda6d9",
    paths: ["src/middleware/persist.ts", "src/vanilla/shallow.ts", "examples/demo/vite.config.js"],
  },
  {
    owner: "shadcn-ui",
    name: "taxonomy",
    commit: "298a8857c7128a0d121e7f699dfd729f23b3966d",
    paths: ["lib/auth.ts", "hooks/use-mounted.ts", "contentlayer.config.js"],
  },
];

const EVAL_TIME_LIMIT = 180_000;

const VERSIONS = ["current", "retired"] as const;
type Version = (typeof VERSIONS)[number];

const JUDGED_KEY = "specific_sentences";

/** What an evaluator is handed, as far as these read it. */
interface Scored {
  inputs: Record<string, unknown>;
  outputs: Record<string, unknown>;
}

interface Item {
  repository: Pinned;
  question: Question;
  shown: string;
}

async function readItems(): Promise<Item[]> {
  const items: Item[] = [];
  for (const { paths, ...repository } of FILES) {
    const { result, notExtracted } = await parsePinned(repository);
    const fileAt = new Map(result.files.map((f) => [f.path, f]));
    const neighbours = neighbourIndex(result.files, result.edges);
    const gaps = findGaps(result.coverage, notExtracted);
    for (const path of paths) {
      const file = fileAt.get(path);
      const around = neighbours.get(path);
      if (file === undefined || around === undefined) throw new Error(`${path} isn't in ${repository.name}`);
      const question = fileQuestion(`${repository.owner}/${repository.name}`, file, around, fileAt, gaps);
      items.push({ repository, question, shown: await shownToModel(question, repository, repository.commit) });
    }
  }
  return items;
}

/** The same question, under one prompt or the other. Everything else it's given is identical. */
function answer({ question, repository }: Item, version: Version, model: string): Promise<Explanation> {
  const asked =
    version === "current"
      ? question
      : { ...question, instructions: RETIRED_FILE_INSTRUCTIONS, key: contentKey([RETIRED_FILE_INSTRUCTIONS, question.key]) };
  // The developer's own run from a terminal, not the app: no workspace's limit
  // applies, and nobody is waiting on one answer, so it gets three minutes. At
  // the app's 60 seconds, the retired prompt on nodemailer.js never finished.
  return explain(asked, repository, repository.commit, cache, async () => {}, model, EVAL_TIME_LIMIT);
}

/** Named after its contents, so two experiments on one dataset were always asked the same things. */
async function ensureDataset(client: Client, items: readonly Item[]): Promise<string> {
  const inputs = items.map((i) => ({ subject: i.question.subject, shown: i.shown }));
  const datasetName = `clewvia-explanations-${contentKey(inputs.map((i) => JSON.stringify(i))).slice(0, 8)}`;
  if (!(await client.hasDataset({ datasetName }))) {
    const { id } = await client.createDataset(datasetName, {
      description: "Files from pinned public repositories, with everything the model is shown about each.",
    });
    await client.createExamples(inputs.map((i) => ({ dataset_id: id, inputs: i })));
  }
  const { example_count: count } = await client.readDataset({ datasetName });
  if (count !== items.length) {
    throw new Error(`The dataset ${datasetName} has ${count} examples, not ${items.length}. Delete it in LangSmith and run this again.`);
  }
  return datasetName;
}

run(async () => {
  const { values } = parseArgs({ options: { model: { type: "string", default: MODELS.explain } } });
  const model = values.model;
  const items = await readItems();
  const itemOf = new Map(items.map((i) => [i.question.subject, i]));
  const find = (subject: unknown): Item => {
    const item = typeof subject === "string" ? itemOf.get(subject) : undefined;
    if (item === undefined) throw new Error(`The dataset has ${String(subject)}, which isn't one of the files`);
    return item;
  };

  // Everything is asked before either experiment exists. A daily limit reached
  // half way then leaves answers to carry on from, not half an experiment.
  console.log(`${items.length} files, each explained by ${model} under both prompts, then judged by ${JUDGE}.`);
  for (const item of items) {
    for (const version of VERSIONS) {
      const { body, cached, stored } = await answer(item, version, model);
      // The experiment would have to ask again, and could reach the daily limit half way.
      if (!stored) throw new Error(`The answer about ${item.question.subject} couldn't be kept. The reason is above.`);
      const { score } = await judge(item.question.subject, item.shown, body);
      console.log(`  ${version.padEnd(8)} ${item.question.subject}: ${percent(score)}${cached ? " (already written)" : ""}`);
    }
  }

  // Unbatched, each score is sent and answered for before the next. Batched,
  // the runner calls a score recorded while it's still waiting to be sent.
  const client = new Client({ autoBatchTracing: false });
  const datasetName = await ensureDataset(client, items);
  const scores = new Map<Version, Map<string, number>>();
  const invented = new Map<Version, number>();
  const experiments: string[] = [];
  for (const version of VERSIONS) {
    const judged = new Map<string, number>();
    let failed = 0;
    const results = await evaluate(
      async (inputs: { subject: string }) => ({ body: (await answer(find(inputs.subject), version, model)).body }),
      {
        data: datasetName,
        client,
        experimentPrefix: `${version}-prompt`,
        description: `The ${version} file prompt. ${JUDGED_KEY} is a model's opinion; ${PATHS_KEY} is exact.`,
        metadata: { prompt: version, model, judge: JUDGE },
        maxConcurrency: 2,
        evaluators: [
          async ({ inputs, outputs }: Scored) => {
            const { question, shown } = find(inputs.subject);
            const { score, reason } = await judge(question.subject, shown, String(outputs.body));
            judged.set(question.subject, score);
            return { key: JUDGED_KEY, score, comment: reason };
          },
          ({ inputs, outputs }: Scored) => {
            const check = checkPaths(String(outputs.body), find(inputs.subject).shown);
            if (pathScore(check) === 0) failed++;
            return { key: PATHS_KEY, score: pathScore(check), comment: describePaths(check) };
          },
        ],
      },
    );
    // LangSmith's runner logs a score it couldn't record and carries on, so
    // what it did record is counted.
    for (const key of [JUDGED_KEY, PATHS_KEY]) {
      const recorded = results.results.filter((r) => r.evaluationResults.results.some((e) => e.key === key)).length;
      if (recorded !== items.length) {
        throw new Error(`The ${version} experiment has ${key} for ${recorded} of ${items.length} files, so the two can't be compared.`);
      }
    }
    scores.set(version, judged);
    invented.set(version, failed);
    experiments.push((await client.readProject({ projectName: results.experimentName })).id);
  }

  const url = new URL(await client.getDatasetUrl({ datasetName }));
  report(items, scores, invented);
  console.log(`\nSide by side: ${url.origin}${url.pathname}/compare?selectedSessions=${experiments.join(",")}`);
});

const points = (share: number) => (share * 100).toFixed(0);
const percent = (share: number) => `${points(share)}%`;

function report(
  items: readonly Item[],
  scores: ReadonlyMap<Version, ReadonlyMap<string, number>>,
  invented: ReadonlyMap<Version, number>,
): void {
  const of = (version: Version) =>
    items.map(({ question }) => {
      const score = scores.get(version)?.get(question.subject);
      if (score === undefined) throw new Error(`${question.subject} has no score under the ${version} prompt`);
      return score;
    });
  const current = of("current");
  const retired = of("retired");
  const gaps = current.map((score, i) => score - (retired[i] ?? NaN));
  const mean = (xs: readonly number[]) => xs.reduce((sum, x) => sum + x, 0) / xs.length;
  const gap = mean(gaps);
  // How far the average would move by itself on another set of this many files.
  const spread = Math.sqrt(gaps.reduce((sum, g) => sum + (g - gap) ** 2, 0) / (gaps.length - 1) / gaps.length);

  const row = (a: string, b: string, what: string) => console.log(`${a.padStart(8)}${b.padStart(9)}  ${what}`);
  console.log();
  row("current", "retired", "");
  items.forEach(({ question }, i) => row(percent(current[i] ?? NaN), percent(retired[i] ?? NaN), question.subject));
  row(percent(mean(current)), percent(mean(retired)), "average: sentences the judge marked specific and supported");
  row(String(invented.get("current")), String(invented.get("retired")), "explanations with an invented path");

  const better = gap > 0 ? "current" : "retired";
  const count = (test: (g: number) => boolean) => gaps.filter(test).length;
  console.log(
    gap === 0
      ? "\nThe two prompts average the same."
      : `\nThe ${better} prompt scores higher by ${points(Math.abs(gap))} points out of 100, give or take ${points(2 * spread)}.`,
  );
  console.log(`File by file, current did better on ${count((g) => g > 0)}, worse on ${count((g) => g < 0)}, the same on ${count((g) => g === 0)}.`);
  if (gap !== 0 && Math.abs(gap) <= 2 * spread) {
    console.log(`That's inside the give or take, so ${items.length} files don't settle which is better.`);
  }
  console.log(`These scores are ${JUDGE}'s opinion, not a measurement. Only the invented-path count is exact.`);
}
