import { traceable } from "langsmith/traceable";
import type { ExplanationCache } from "../ai/cache";
import { ai, checkAnsweredBy, MODELS } from "../ai/client";
import { ReadableError } from "../ai/failure";
import { tracing } from "../ai/tracing";
import type { RepositoryName } from "../repository-address";
import { readSource } from "./github";
import { scoreRun } from "./live";
import type { Question } from "./question";

export interface Explanation {
  body: string;
  model: string;
  /** It was already written, so no model was asked. */
  cached: boolean;
  /** False when it couldn't be kept: the next click will ask again. */
  stored: boolean;
}

/**
 * Called after the cache misses and before anything is fetched or asked: the
 * place a daily limit is taken, or a demo visitor turned away. It throws to
 * refuse. A stored answer never reaches it, so serving one costs nothing.
 */
export type BeforeModel = () => Promise<void>;

/**
 * Answers a question, as one recorded run. The cache is read inside the run,
 * so a hit is a run with no model call in it. Read outside, a hit would leave
 * no trace, and a working cache would look the same as a broken one.
 */
export function explain(
  question: Question,
  repository: RepositoryName,
  commit: string,
  cache: ExplanationCache,
  beforeModel: BeforeModel,
  model: string = MODELS.explain,
  timeLimit: number = TIME_LIMIT,
): Promise<Explanation> {
  const run = traceable(
    async ({ key, model }: { subject: string; key: string; model: string }): Promise<Explanation> => {
      const stored = await cache.read(key, model);
      if (stored !== null) return { body: stored, model, cached: true, stored: true };

      // Counted even if the call then fails: by then it may have been paid for.
      await beforeModel();

      const shown = await shownToModel(question, repository, commit);
      const body = await ask(question.instructions, shown, model, timeLimit);
      // Only a fresh answer: a stored one was scored when it was written.
      scoreRun(body, shown);
      let kept = true;
      try {
        await cache.write(key, model, body);
      } catch (error) {
        // It's been paid for and it's good, so it's shown, and said not to be kept.
        console.error(`${question.subject}:`, error);
        kept = false;
      }
      return { body, model, cached: false, stored: kept };
    },
    { name: question.name, run_type: "chain", tracingEnabled: tracing },
  );
  return run({ subject: question.subject, key: question.key, model });
}

/**
 * Someone is waiting. Retries of a busy model, each slow to fail, could
 * otherwise take minutes. An evaluation run from a terminal, with nobody
 * waiting, may give it longer.
 */
export const TIME_LIMIT = 60_000;

/** Everything the model is given to answer from. A path that isn't in here is one it wasn't shown. */
export async function shownToModel(question: Question, repository: RepositoryName, commit: string): Promise<string> {
  const sources = await Promise.all(
    question.sources.map(async ({ path, limit }) => {
      const bytes = await readSource(repository, commit, path);
      if (bytes === null) throw new ReadableError(`GitHub no longer has ${path} at the commit that was analysed.`);
      const text = new TextDecoder().decode(bytes);
      return limit !== null && text.length > limit
        ? `<source path="${path}" shown="its first ${limit} of ${text.length} characters">\n${text.slice(0, limit)}\n</source>`
        : `<source path="${path}">\n${text}\n</source>`;
    }),
  );
  return `${question.facts}\n\n${sources.join("\n\n")}`;
}

async function ask(instructions: string, shown: string, model: string, timeLimit: number): Promise<string> {
  const signal = AbortSignal.timeout(timeLimit);
  const completion = await ai.chat.completions
    .create(
      {
        model,
        reasoning_effort: "low",
        messages: [
          { role: "system", content: instructions },
          { role: "user", content: shown },
        ],
      },
      // The client's own per-try limit is the app's 60 seconds; a longer
      // limit has to lift it too, or each try still stops there.
      { signal, timeout: timeLimit },
    )
    .catch((error: unknown) => {
      if (signal.aborted) throw new ReadableError(`Gemini didn't answer within ${timeLimit / 1000} seconds. Try again.`);
      throw error;
    });
  checkAnsweredBy(model, completion.model);
  const choice = completion.choices[0];
  const body = choice?.message.content?.trim();
  // Half an answer would be kept, and served from then on.
  if (!body || choice?.finish_reason !== "stop") {
    throw new ReadableError(`The model didn't finish its answer (${choice?.finish_reason ?? "no answer"}).`);
  }
  return body;
}
