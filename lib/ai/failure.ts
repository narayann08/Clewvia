import { APIError } from "openai";

/**
 * Why a model call failed, in words. Gemini's errors arrive through OpenAI's
 * SDK as the status followed by a block of JSON, and the sentence worth
 * reading is the "message" inside it. Anything else reads as it is.
 */
export function describeFailure(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  if (!(error instanceof APIError) || error.status === undefined) return error.message;
  const quoted = /"message"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(error.message)?.[1];
  const parsed: unknown = quoted === undefined ? error.message : JSON.parse(quoted);
  const said = String(parsed).trim();
  // Its quota message is a paragraph of links. What matters is which limit, and until when.
  if (error.status === 429 && /per day/i.test(said)) {
    const limit = /limit: (\d+)/.exec(said)?.[1];
    const wait = /retry in ((?:\d+h)?(?:\d+m)?)/.exec(said)?.[1];
    return `Gemini's daily limit for this key${limit === undefined ? "" : `, ${limit} requests,`} is used up${wait ? `. It resets in ${wait}` : ""}`;
  }
  return `Gemini answered ${error.status}: ${said.replace(/\.$/, "")}`;
}
