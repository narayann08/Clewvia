import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { parseEnv } from "node:util";
import type { StoredGraph } from "@/lib/analyses";
import { answerLookup } from "@/lib/agent/lookups";
import { AGENT } from "@/lib/agent/run";

// The real agent, pointed at a graph held in memory instead of at the app. The
// answers to its lookups are the app's own function, so only the database and
// its credential are left out, and nobody has to be signed in.

/** Fixed in clewvia-agent/dev.mjs. */
export const AGENT_URL = "http://127.0.0.1:2024";
const LOG = path.resolve("temp", "evals", "agent.log");
// The first start installs the built agent's packages.
const START_MS = 5 * 60_000;

export interface Looked {
  lookup: string;
  params: URLSearchParams;
  status: number;
  body: string;
}

export interface LookupServer {
  url: string;
  credential: string;
  /** Every lookup so far, in order. */
  looked: Looked[];
  stop: () => void;
}

export async function serveLookups(graph: StoredGraph): Promise<LookupServer> {
  const credential = randomUUID();
  const looked: Looked[] = [];
  const server: Server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const lookup = /^\/api\/agent\/(\w+)$/.exec(url.pathname)?.[1] ?? "";
    const allowed = request.headers.authorization === `Bearer ${credential}`;
    const answer = allowed ? answerLookup(graph, lookup, url.searchParams) : null;
    const status = allowed ? (answer?.status ?? 404) : 401;
    const body = JSON.stringify(answer?.body ?? { error: "no such lookup" });
    looked.push({ lookup, params: url.searchParams, status, body });
    response.writeHead(status, { "content-type": "application/json" }).end(body);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("The lookup server has no port");
  return {
    url: `http://127.0.0.1:${address.port}`,
    credential,
    looked,
    stop: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}

/** Starts the agent and waits until it answers. Returns how to stop it. */
export async function startAgent(lookupsUrl: string, project: string): Promise<() => void> {
  // One already there reads from the app, so it would be asked about something else.
  if ((await ready()) !== null) throw new Error(`Something is already running on ${AGENT_URL}. Stop the agent first: this starts its own, reading a pinned repository.`);

  mkdirSync(path.dirname(LOG), { recursive: true });
  const log = openSync(LOG, "w");
  const child = spawn(process.execPath, ["dev.mjs"], {
    cwd: path.resolve("clewvia-agent"),
    // Beats its .env, as anything set in the shell does.
    env: { ...withoutAppSettings(), CLEWVIA_URL: lookupsUrl, LANGSMITH_TRACING: "true", LANGSMITH_PROJECT: project },
    stdio: ["ignore", log, log],
    windowsHide: true,
    // Its own group, so the servers it starts can be stopped with it.
    detached: process.platform !== "win32",
  });
  closeSync(log);
  const stop = () => stopTree(child);
  process.once("SIGINT", () => {
    stop();
    process.exit(130);
  });

  let failed: Error | null = null;
  child.once("error", (error) => (failed = error));
  const until = Date.now() + START_MS;
  while ((await ready()) !== true) {
    if (failed !== null || child.exitCode !== null || Date.now() > until) {
      stop();
      throw new Error(`The agent didn't start. What it said is in ${LOG}.`);
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return stop;
}

/** Null when nothing is listening. Otherwise whether the agent is ready there. */
async function ready(): Promise<boolean | null> {
  try {
    const response = await fetch(`${AGENT_URL}/assistants/search`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ graph_id: AGENT }),
      signal: AbortSignal.timeout(5000),
    });
    return response.ok && JSON.stringify(await response.json()).includes(AGENT);
  } catch (error) {
    // Slow to answer is still there.
    return error instanceof DOMException && error.name === "TimeoutError" ? false : null;
  }
}

/** The agent has its own .env. It isn't handed the app's keys as well. */
function withoutAppSettings(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of Object.keys(parseEnv(readFileSync(path.resolve(".env.local"), "utf8")))) delete env[key];
  return env;
}

function stopTree(child: ChildProcess): void {
  if (child.pid === undefined) return;
  // Stopping only the one that was started would leave the server up.
  if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  else if (child.exitCode === null) process.kill(-child.pid, "SIGTERM");
}
