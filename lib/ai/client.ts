import { wrapOpenAI } from "langsmith/wrappers";
import OpenAI from "openai";
import { env } from "../env";
import { tracing } from "./tracing";

// The only place an AI client is constructed. One made anywhere else would
// work, and silently skip tracing.
//
// The models are Gemini's, through the endpoint it offers for OpenAI's SDK.

/**
 * Exact versions, never a "-latest" name that changes underneath. The name is
 * part of every cache key, so re-pinning one sets aside only its own answers.
 */
export const MODELS = {
  explain: "gemini-3.5-flash",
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
    throw new Error(`${asked} was asked, but ${answered} answered, and the answer would be kept under the wrong name`);
  }
}

export const ai = wrapOpenAI(
  new OpenAI({
    apiKey: env.geminiApiKey,
    baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
    timeout: 60_000,
    // Gemini turns calls away for seconds at a time when it's busy. The SDK
    // waits longer before each try, about fifteen seconds over all of them.
    maxRetries: 5,
  }),
  { tracingEnabled: tracing },
);
