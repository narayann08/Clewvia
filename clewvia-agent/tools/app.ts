import type { ToolRuntime } from "langchain";
import type { AgentContext } from "../context";

const TIMEOUT_MS = 15_000;

// Past about 80,000 characters the runtime swaps a result for a pointer to a
// file this agent has no tool to open. Saying so beats a half-read answer.
const MAX_CHARS = 60_000;

const THIS_MACHINE = ["localhost", "127.0.0.1", "[::1]"];

/**
 * Where the app is. From the environment, never from a request: the token is
 * sent there, so it only goes unencrypted to an app on this machine.
 */
export function appUrl(): string {
  const url = process.env.CLEWVIA_URL;
  if (!url) throw new Error("CLEWVIA_URL isn't set in clewvia-agent/.env");
  const { protocol, hostname } = new URL(url);
  if (protocol !== "https:" && !(protocol === "http:" && THIS_MACHINE.includes(hostname))) {
    throw new Error("CLEWVIA_URL has to be an https address, or http on this machine");
  }
  return url;
}

/**
 * Asks the app to look something up in the analysis the token names, and hands
 * the model its answer as it came. The app does the graph work. Nothing here
 * adds to a result, orders it or fills one in.
 */
export async function lookUp(
  runtime: ToolRuntime<unknown, AgentContext>,
  lookup: string,
  params: Record<string, string> = {},
): Promise<string> {
  const url = new URL(`/api/agent/${lookup}`, appUrl());
  url.search = new URLSearchParams(params).toString();

  const response = await fetch(url, {
    headers: { authorization: `Bearer ${runtime.context.accessToken}`, accept: "application/json" },
    // A redirect would be a sign-in page, which is not an answer.
    redirect: "error",
    signal: AbortSignal.any([AbortSignal.timeout(TIMEOUT_MS), ...(runtime.signal ? [runtime.signal] : [])]),
  });
  const isJson = response.headers.get("content-type")?.includes("application/json") ?? false;

  // A path or role that isn't in this analysis. The app says which, and the model can look again.
  if ((response.status === 400 || response.status === 404) && isJson) return response.text();
  if (!response.ok || !isJson) throw new Error(`the lookup was not answered (status ${response.status})`);

  const body = await response.text();
  if (body.length > MAX_CHARS) throw new Error("the result is too long to read; ask for something narrower");
  return body;
}
