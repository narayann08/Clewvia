import { wrapOpenAI } from "langsmith/wrappers";
import OpenAI from "openai";
import { env } from "../env";
import { ReadableError } from "./failure";
import { tracing } from "./tracing";

// The only place an AI client is constructed. One made anywhere else would
// work, and silently skip tracing.
//
// The models are Gemini's, through the endpoint it offers for OpenAI's SDK.

/**
 * Exact versions, never a "-latest" name that changes underneath. The name is
 * part of every cache key, so re-pinning one sets aside only its own answers.
 *
 * Explain was gemini-3.5-flash until 2026-12-23. Google had retired that name
 * and was answering it with 3.6, which its quota errors name, so explanations
 * were being kept and shown under a model that no longer wrote them.
 */
export const MODELS = {
  explain: "gemini-3.6-flash",
  label: "gemini-3.5-flash-lite",
  ask: "gemini-3.5-flash-lite",
} as const;

/**
 * Checks the model that answered is the one asked for. The name asked for is
 * the one kept with the answer, in its cache key and on the explanation, so an
 * answer from another can't be used under it. Checked on 2026-12-17: Gemini
 * answers as the exact name asked for, so this only fails if that changes.
 */
export function checkAnsweredBy(asked: string, answered: string): void {
  if (answered !== asked) {
    throw new ReadableError(`${asked} was asked, but ${answered} answered, and the answer would be kept under the wrong name`);
  }
}

/**
 * The SDK tries any 429 again. A day's allowance won't come back in seconds,
 * so its refusal is marked as final, with the header the SDK looks for.
 */
async function fetchFromGemini(url: string | URL | Request, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (response.status !== 429) return response;
  const body = await response.text();
  const headers = new Headers(response.headers);
  if (/per day/i.test(body)) headers.set("x-should-retry", "false");
  return new Response(body, { status: response.status, statusText: response.statusText, headers });
}

export const ai = wrapOpenAI(
  new OpenAI({
    apiKey: env.geminiApiKey,
    baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
    timeout: 60_000,
    fetch: fetchFromGemini,
    // Gemini turns calls away for seconds at a time when it's busy. Few tries,
    // because the ones it turns away seem to count towards the day's allowance.
    maxRetries: 2,
  }),
  { tracingEnabled: tracing },
);
