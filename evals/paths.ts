// pnpm eval:paths [--days <n>]       check recent real explanations for paths the model made up
// pnpm eval:paths --splice <name>    put a made-up filename into a real one, and check it's caught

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

/**
 * Fresh explanations from the app's own traces, newest first. One served from
 * the cache has no message in its trace, and repeats an answer already here.
 */
async function recent(client: Client, projectId: string, days: number): Promise<{ answered: Answered[]; cached: number }> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const query = { project_ids: [projectId], min_start_time: since, has_error: false, page_size: 100 };

  const shownIn = new Map<string, string>();
  for await (const call of client.runs.query({ ...query, run_type: "LLM", selects: ["ID", "INPUTS", "PARENT_RUN_IDS"] })) {
    const shown = userMessage(call.inputs);
    for (const parent of call.parent_run_ids ?? []) if (shown !== null) shownIn.set(parent, shown);
  }

  const answered: Answered[] = [];
  let cached = 0;
  const filter = `in(name, ${JSON.stringify(NAMES)})`;
  for await (const r of client.runs.query({ ...query, filter, selects: ["ID", "INPUTS", "OUTPUTS", "START_TIME"] })) {
    if (field(r.outputs, "cached") === true) {
      cached++;
      continue;
    }
    const body = field(r.outputs, "body");
    const subject = field(r.inputs, "subject");
    const shown = r.id === undefined ? undefined : shownIn.get(r.id);
    if (r.id === undefined || typeof body !== "string" || typeof subject !== "string" || shown === undefined) {
      throw new Error(`Run ${r.id ?? "(no id)"} succeeded, but its trace lacks the answer or what the model was shown.`);
    }
    answered.push({ runId: r.id, subject, at: r.start_time ?? "", body, shown });
  }
  answered.sort((a, b) => b.at.localeCompare(a.at));
  return { answered, cached };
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
  const { values } = parseArgs({ options: { days: { type: "string", default: "30" }, splice: { type: "string" } } });
  const days = Number(values.days);
  if (!Number.isInteger(days) || days < 1) throw new Error("--days takes a whole number of days.");

  const client = new Client();
  const project = await client.readProject({ projectName: TRAFFIC_PROJECT });
  const { answered, cached } = await recent(client, project.id, days);
  const latest = answered[0];
  if (latest === undefined) {
    throw new Error(`No fresh explanations in the LangSmith project "${TRAFFIC_PROJECT}" in ${days} days. Explain something in the app first.`);
  }

  if (values.splice !== undefined) {
    splice(latest, values.splice);
    return;
  }

  console.log(`${answered.length} explanations the model wrote in the last ${days} days, from "${TRAFFIC_PROJECT}".`);
  console.log(`${cached} more were served from the cache, so they repeat one already checked.\n`);
  let clean = 0;
  for (const one of answered) {
    const check = checkPaths(one.body, one.shown);
    clean += pathScore(check);
    console.log(`${pathScore(check) === 1 ? "pass" : "FAIL"}  ${one.subject}\n      ${describePaths(check)}`);
    if (check.invented.length > 0) {
      console.log(`      search what it was shown: ${await client.getRunUrl({ runId: one.runId })}`);
    }
    await recordPaths(client, { runId: one.runId, sessionId: project.id }, check);
  }
  console.log(`\n${clean} of ${answered.length} name no invented path: ${((clean / answered.length) * 100).toFixed(0)}%`);
  console.log("Each score is on its run in LangSmith, as no_invented_paths.");
});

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
