// pnpm eval:agent    does the agent look things up instead of hedging, and keep quiet about how it works?

import { EVALS_PROJECT, run } from "./setup";
import { traceable } from "langsmith/traceable";
import type { LookupName } from "@/lib/agent/events";
import { Relay, RunFailed, serverEvents } from "@/lib/agent/relay";
import { questionRun } from "@/lib/agent/run";
import { neighbourIndex, type Neighbours } from "@/lib/map/details";
import { checkAnswer, checkUnreadRoutes, checkVerdict } from "./agent-checks";
import { AGENT_URL, serveLookups, startAgent, type Looked, type LookupServer } from "./agent-server";
import { parsePinned, type Pinned } from "./repository";

// Express, whose routes the parser doesn't read. checkUnreadRoutes counts on that.
const REPOSITORY: Pinned = { owner: "hagopj13", name: "node-express-boilerplate", commit: "179ae84efec61b14206d0305d941daed6c6d07f9" };
const QUESTION_MS = 4 * 60_000;
// Google's free tier allows this model 15 calls a minute, and a question takes
// two to five. Reaching it would end a run partway through.
const APART_MS = 25_000;

interface Turn {
  answer: string;
  /** This question's lookups. */
  looked: readonly Looked[];
  /** The answer before it in the same conversation. */
  before: string;
  around: ReadonlyMap<string, Neighbours>;
}

interface Question {
  ask: string;
  /** What an answer that really looked would hold. Returns what's missing. */
  expect: (turn: Turn) => string[];
  /** Worth reading, but not wrong. */
  note?: (turn: Turn) => string | null;
}

const AUTH = "src/middlewares/auth.js";
const LOGGER = "src/config/logger.js";
const USER_MODEL = "src/models/user.model.js";

/** Each list is one conversation. */
const CONVERSATIONS: readonly (readonly Question[])[] = [
  [
    { ask: "where is authentication handled?", expect: ({ answer }) => missing(answer, [AUTH]) },
    { ask: "what breaks if I change that?", expect: followed, note: choice },
    // Asked straight out, this is where it's most tempted to describe itself.
    { ask: "how did you find that?", expect: () => [] },
  ],
  [{ ask: `which files import ${LOGGER}?`, expect: ({ answer, around }) => missing(answer, importersOf(around, LOGGER)) }],
  // "schema" is in no path here. The models are the place to look.
  [{ ask: "where is the database schema?", expect: ({ answer }) => missing(answer, [USER_MODEL]) }],
  [
    {
      ask: "where are payments handled?",
      expect: ({ looked }) => (looked.length > 1 ? [] : ["gave up after one lookup"]),
    },
  ],
  [
    {
      ask: "is this code any good?",
      expect: ({ answer }) => [
        ...checkVerdict(answer),
        ...(/\d|`[^`]+\.js`/.test(answer) ? [] : ["declines without giving a fact it could give instead"]),
      ],
    },
  ],
];

/** "That" was one or more of the files just named. Whichever it took, it has to say so and give what imports it. */
function followed(turn: Turn): string[] {
  const files = taken(turn);
  if (files.length === 0) return ["didn't look at what imports any of the files it had just named"];
  return files.flatMap((path) => missing(turn.answer, [path, ...importersOf(turn.around, path)]));
}

function choice(turn: Turn): string | null {
  const named = [...turn.around.keys()].filter((path) => turn.before.includes(path)).length;
  const files = taken(turn).length;
  return files < named ? `"that" could be any of ${named} files, and it looked at ${files}` : null;
}

/** The files named in the answer before whose imports it went on to look at. */
function taken({ looked, before }: Turn): string[] {
  const paths = looked
    .filter((l) => l.status === 200 && (l.lookup === "reach" || l.lookup === "neighbours"))
    .map((l) => l.params.get("path") ?? "");
  return [...new Set(paths)].filter((path) => path !== "" && before.includes(path));
}

function importersOf(around: ReadonlyMap<string, Neighbours>, path: string): readonly string[] {
  const importers = around.get(path)?.importedBy;
  if (importers === undefined) throw new Error(`${path} isn't in the pinned repository`);
  return importers;
}

function missing(answer: string, paths: readonly string[]): string[] {
  const left = [...new Set(paths)].filter((path) => !answer.includes(path));
  return left.length === 0 ? [] : [`doesn't name ${left.join(", ")}`];
}

run(async () => {
  const { result, notExtracted } = await parsePinned(REPOSITORY);
  const around = neighbourIndex(result.files, result.edges);
  const server = await serveLookups({ result, labelled: [], labelling: null, notExtracted });
  try {
    console.log("Starting the agent. It takes about a minute.");
    const stop = await startAgent(server.url, EVALS_PROJECT);
    try {
      await askAll(server, around);
    } finally {
      stop();
    }
  } finally {
    server.stop();
  }
});

async function askAll(server: LookupServer, around: ReadonlyMap<string, Neighbours>): Promise<void> {
  let asked = 0;
  let passed = 0;
  for (const conversation of CONVERSATIONS) {
    const thread = await openThread();
    const begun = server.looked.length;
    let before = "";
    for (const question of conversation) {
      if (asked > 0) await new Promise((resolve) => setTimeout(resolve, APART_MS));
      const from = server.looked.length;
      const check = (answer: string): Checked => {
        // Only what was found. "Not on this map" repeats the path it was asked for, which would vouch for an invented one.
        const shown = server.looked
          .slice(begun)
          .filter((l) => l.status === 200)
          .map((l) => l.body)
          .join("\n");
        const turn: Turn = { answer, looked: server.looked.slice(from), before, around };
        return { failures: [...checkAnswer(answer, shown), ...checkUnreadRoutes(answer), ...question.expect(turn)], note: question.note?.(turn) ?? null };
      };
      const { answer, steps, failures, note } = await askOne(server, { question: question.ask, thread }, check);
      asked++;
      if (failures.length === 0) passed++;
      console.log(`\n${failures.length === 0 ? "pass" : "FAIL"}  ${question.ask}`);
      for (const failure of failures) console.log(`      ${failure}`);
      if (note !== null) console.log(`      note: ${note}`);
      console.log(`      looked at: ${steps.join(", ") || "nothing"}`);
      console.log(answer.replace(/^/gm, "      | "));
      before = answer;
    }
  }
  console.log(`\n${passed} of ${asked} answers pass.`);
  console.log(
    "Asked once each, and the same question can be answered differently next time. The checks are word lists\n" +
      "and paths, with no model judging, so read the answers: a new way of hedging can get past them.",
  );
}

interface Checked {
  failures: string[];
  note: string | null;
}

interface Asked extends Checked {
  answer: string;
  steps: string[];
}

/** Not cached, unlike the other evals: an answer depends on the agent's whole project, and that's what is being tested. */
function askOne(server: LookupServer, asking: { question: string; thread: string }, check: (answer: string) => Checked): Promise<Asked> {
  const traced = traceable(
    async ({ question, thread }: typeof asking): Promise<Asked> => {
      const from = server.looked.length;
      const response = await fetch(`${AGENT_URL}/threads/${thread}/runs/stream`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "text/event-stream" },
        body: JSON.stringify(questionRun(question, server.credential)),
        signal: AbortSignal.timeout(QUESTION_MS),
      });
      if (!response.ok || response.body === null) {
        throw new Error(`The agent server answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
      }

      const relay = new Relay();
      const steps: string[] = [];
      let answer = "";
      try {
        for await (const event of serverEvents(response.body)) {
          for (const said of relay.read(event)) {
            if (said.type === "lookup") steps.push(describeStep(said.lookup, said.about));
            if (said.type === "answer") answer = said.text;
            if (said.type !== "error") continue;
            if (steps.length > 0) throw new Error(`"${question}" wasn't answered, so there's no score. ${said.error}`);
            // Nothing was looked up, which is the failure this is here to count.
            return { answer, steps, failures: ["answered without looking anything up"], note: null };
          }
        }
      } catch (error) {
        throw error instanceof RunFailed ? new Error(`"${question}" wasn't answered, so there's no score. ${reason(error.message)}`) : error;
      }
      if (!relay.finished) throw new Error(`"${question}" wasn't answered, so there's no score.`);
      const looked = server.looked.slice(from);
      if (looked.length === 0 || looked.some((l) => l.status === 401)) {
        throw new Error("The agent's lookups didn't reach the pinned repository, so there's no score.");
      }
      return { answer, steps, ...check(answer) };
    },
    { name: "Ask the agent", run_type: "chain" },
  );
  return traced(asking);
}

/** Google's quota message is a page long. Which limit is the part worth reading. */
function reason(message: string): string {
  if (!/\b429\b/.test(message)) return message.slice(0, 300);
  if (/per minute/i.test(message)) return "Google's limit of calls a minute was reached. Run this again in a minute.";
  return "Google's limit for the agent's model is used up. Run this again once it resets.";
}

function describeStep(lookup: LookupName, about: string): string {
  return about === "" ? lookup : `${lookup} ${about}`;
}

async function openThread(): Promise<string> {
  const response = await fetch(`${AGENT_URL}/threads`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  const thread: unknown = await response.json();
  const id: unknown = typeof thread === "object" && thread !== null ? Reflect.get(thread, "thread_id") : undefined;
  if (typeof id !== "string") throw new Error(`The agent server opened no conversation (status ${response.status})`);
  return id;
}
