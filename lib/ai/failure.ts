import { APIError } from "openai";

/** A reason written for the person waiting, to be shown as it is. */
export class ReadableError extends Error {}

/**
 * Why a model call failed, in words. Gemini's errors arrive through OpenAI's
 * SDK as the status followed by a block of JSON, and the sentence worth
 * reading is the "message" inside it. Anything nobody wrote for a reader, such
 * as a database error, stays on the server: the caller logs it.
 */
export function describeFailure(error: unknown): string {
  if (error instanceof ReadableError) return error.message;
  if (!(error instanceof APIError)) return "something went wrong on the server. Try again in a moment";
  // It never got as far as an answer: the SDK's own words, such as "Connection error."
  if (error.status === undefined) return error.message;
  const quoted = /"message"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(error.message)?.[1];
  const parsed: unknown = quoted === undefined ? error.message : JSON.parse(quoted);
  const said = String(parsed).trim();
  // Its quota message is a paragraph of links, about an account that isn't the
  // reader's. What matters to them is which limit, and until when.
  if (error.status === 429 && /per day/i.test(said)) {
    const limit = /limit: (\d+)/.exec(said)?.[1];
    const wait = /retry in ((?:\d+h)?(?:\d+m)?)/.exec(said)?.[1];
    return `Google allows Clewvia ${limit === undefined ? "a fixed number of" : limit} requests a day to this model, and today's are used up${wait ? `. More in ${wait}` : ""}`;
  }
  if (error.status === 429 && /quota/i.test(said)) {
    return "Google is taking only a few requests a minute from Clewvia, and those are used up. Try again in a minute";
  }
  return `Gemini answered ${error.status}: ${said.replace(/\.$/, "")}`;
}
