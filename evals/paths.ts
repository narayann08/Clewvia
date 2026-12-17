// pnpm eval:paths [--days <n>]       check recent real explanations for paths the model made up
// pnpm eval:paths --splice <name>    put a made-up filename into a real one, and check it's caught
// pnpm eval:paths --drop <part>       take the answer or what the model was shown out of a real trace, and check it stops

import { run, TRAFFIC_PROJECT } from "./setup";
import { parseArgs } from "node:util";
import { Client } from "langsmith";
import { checkPaths } from "@/lib/explain/invented";
import { describePaths, pathScore, recordPaths } from "@/lib/explain/live";

const NAMES = ["Explain file", "Explain folder"];

interface Answered {
  runId: string;
  subject: string;
  at: string;
  body: string;
  /** The message the model was sent, exactly as the trace kept it. */
  shown: string;
}

/** One fresh explanation's trace as it was read, any part of it possibly missing. */
interface Traced {
  runId: string | undefined;
  subject: unknown;
  at: string;
  body: unknown;
  shown: string | undefined;
}

const PARTS = ["answer", "shown"] as const;
type Part = (typeof PARTS)[number];

/** A trace with everything the check needs, or what it lacks. */
function readTraced(t: Traced): Answered | string {
  const lacks = [
    ...(typeof t.body === "string" ? [] : ["the answer"]),
    ...(t.shown === undefined ? ["what the model was shown"] : []),
    ...(typeof t.subject === "string" ? [] : ["the subject"]),
  ];
  if (t.runId === undefined || typeof t.body !== "string" || typeof t.subject !== "string" || t.shown === undefined) {
    const name = typeof t.subject === "string" ? t.subject : "(no subject)";
    return `${name}, run ${t.runId ?? "(no id)"}: its trace lacks ${lacks.length > 0 ? lacks.join(" and ") : "a run id"}, so it can't be checked`;
  }
  return { runId: t.runId, subject: t.subject, at: t.at, body: t.body, shown: t.shown };
}

/**
 * Fresh explanations from the app's own traces, newest first. One served from
 * the cache has no message in its trace, and repeats an answer already here.
 */
async function recent(client: Client, projectId: string, days: number): Promise<{ traced: Traced[]; cached: number }> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const query = { project_ids: [projectId], min_start_time: since, has_error: false, page_size: 100 };

  const shownIn = new Map<string, string>();
  for await (const call of client.runs.query({ ...query, run_type: "LLM", selects: ["ID", "INPUTS", "PARENT_RUN_IDS"] })) {
    const shown = userMessage(call.inputs);
    for (const parent of call.parent_run_ids ?? []) if (shown !== null) shownIn.set(parent, shown);
  }

  const traced: Traced[] = [];
  let cached = 0;
  const filter = `in(name, ${JSON.stringify(NAMES)})`;
  for await (const r of client.runs.query({ ...query, filter, selects: ["ID", "INPUTS", "OUTPUTS", "START_TIME"] })) {
    if (field(r.outputs, "cached") === true) {
      cached++;
      continue;
    }
    traced.push({
      runId: r.id,
      subject: field(r.inputs, "subject"),
      at: r.start_time ?? "",
      body: field(r.outputs, "body"),
      shown: r.id === undefined ? undefined : shownIn.get(r.id),
    });
  }
  traced.sort((a, b) => b.at.localeCompare(a.at));
  return { traced, cached };
}

function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
}

function userMessage(inputs: unknown): string | null {
  // A call made with options beside the request is traced as a list of both.
  const args = field(inputs, "args");
  const messages = field(Array.isArray(args) ? args[0] : inputs, "messages");
  if (!Array.isArray(messages)) return null;
  const message: unknown = messages.find((m: unknown) => field(m, "role") === "user");
  const content = field(message, "content");
  return typeof content === "string" ? content : null;
}

run(async () => {
  const { values } = parseArgs({
    options: { days: { type: "string", default: "30" }, splice: { type: "string" }, drop: { type: "string" } },
  });
  const days = Number(values.days);
  if (!Number.isInteger(days) || days < 1) throw new Error("--days takes a whole number of days.");
  const drop = values.drop;
  if (drop !== undefined && !isPart(drop)) throw new Error(`--drop takes ${PARTS.join(" or ")}.`);

  const client = new Client();
  const project = await client.readProject({ projectName: TRAFFIC_PROJECT });
  const { traced, cached } = await recent(client, project.id, days);
  const read = traced.map(readTraced);
  const answered = read.filter((r): r is Answered => typeof r !== "string");
  const incomplete = read.filter((r): r is string => typeof r === "string");
  const latest = answered[0];
  if (latest === undefined) {
    if (incomplete.length > 0) throw new Error(`Nothing could be checked:\n  ${incomplete.join("\n  ")}`);
    throw new Error(`No fresh explanations in the LangSmith project "${TRAFFIC_PROJECT}" in ${days} days. Explain something in the app first.`);
  }

  if (values.splice !== undefined) {
    splice(latest, values.splice);
    return;
  }
  if (drop !== undefined) {
    dropPart(latest, drop);
    return;
  }

  console.log(`${answered.length} explanations the model wrote in the last ${days} days, from "${TRAFFIC_PROJECT}".`);
  console.log(`${cached} more were served from the cache, so they repeat one already checked.\n`);
  const problems = [...incomplete];
  let clean = 0;
  for (const one of answered) {
    const check = checkPaths(one.body, one.shown);
    clean += pathScore(check);
    console.log(`${pathScore(check) === 1 ? "pass" : "FAIL"}  ${one.subject}\n      ${describePaths(check)}`);
    try {
      await recordPaths(client, { runId: one.runId, sessionId: project.id }, check);
    } catch (error) {
      problems.push(`${one.subject}, run ${one.runId}: checked, but its score wasn't recorded: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (check.invented.length > 0) {
      // Only a convenience: the run can be found by its id too.
      const where = await client.getRunUrl({ runId: one.runId }).catch(() => `run ${one.runId} in LangSmith (no link: the lookup failed)`);
      console.log(`      search what it was shown: ${where}`);
    }
  }
  console.log(`\n${clean} of ${answered.length} name no invented path: ${((clean / answered.length) * 100).toFixed(0)}%`);
  // One bad run doesn't hide the others, but it isn't passed over either.
  if (problems.length > 0) throw new Error(`${problems.length} not checked or not recorded:\n  ${problems.join("\n  ")}`);
  console.log("Each score is on its run in LangSmith, as no_invented_paths.");
});

function isPart(value: string): value is Part {
  return PARTS.some((p) => p === value);
}

/**
 * Takes one part out of a copy of a real trace and reads it as a trace is
 * read, which has to refuse it. Records nothing.
 */
function dropPart(latest: Answered, part: Part): never {
  const copy: Traced = { ...latest, ...(part === "answer" ? { body: undefined } : { shown: undefined }) };
  const read = readTraced(copy);
  if (typeof read !== "string") throw new Error(`NOT CAUGHT: ${latest.subject} without its ${part} was read as checkable.`);
  const taken = part === "answer" ? "its answer" : "what the model was shown";
  throw new Error(`1 not checked (forced, by taking out ${taken}):\n  ${read}`);
}

/** Changes a copy, and records nothing. */
function splice({ subject, body, shown }: Answered, name: string): void {
  if (checkPaths(`\`${name}\``, "").paths.length === 0) throw new Error(`${name} isn't shaped like a filename. Try src/made-up.ts.`);
  // Into the middle of a sentence, not tacked on the end where it would be easy to find.
  const end = body.indexOf(". ");
  const spliced = end === -1 ? `${body} It relies on \`${name}\`.` : `${body.slice(0, end)}, with help from \`${name}\`${body.slice(end)}`;
  const { invented } = checkPaths(spliced, shown);
  console.log(`${subject}, with ${name} spliced in:\n\n${spliced}\n`);
  const caught = invented.some((i) => i.path === name);
  if (!caught) throw new Error(`NOT CAUGHT: ${name}. If the model really was shown that path, pick another.`);
  console.log(`caught: ${invented.map((i) => i.path).join(", ")}`);
}
