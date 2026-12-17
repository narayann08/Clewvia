import { traceable } from "langsmith/traceable";
import type { ExplanationCache } from "../ai/cache";
import { ai, checkAnsweredBy, MODELS } from "../ai/client";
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
  /** Why it couldn't be kept, when it couldn't: the next click will ask again. */
  notStored: string | null;
}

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
  model: string = MODELS.explain,
): Promise<Explanation> {
  const run = traceable(
    async ({ key, model }: { subject: string; key: string; model: string }): Promise<Explanation> => {
      const stored = await cache.read(key, model);
      if (stored !== null) return { body: stored, model, cached: true, notStored: null };

      const shown = await shownToModel(question, repository, commit);
      const body = await ask(question.instructions, shown, model);
      // Only a fresh answer: a stored one was scored when it was written.
      scoreRun(body, shown);
      let notStored: string | null = null;
      try {
        await cache.write(key, model, body);
      } catch (error) {
        // It's been paid for and it's good, so it's shown, and said not to be kept.
        console.error(`${question.subject}:`, error);
        notStored = error instanceof Error ? error.message : String(error);
      }
      return { body, model, cached: false, notStored };
    },
    { name: question.name, run_type: "chain", tracingEnabled: tracing },
  );
  return run({ subject: question.subject, key: question.key, model });
}

/** Someone is waiting. Retries of a busy model, each slow to fail, could otherwise take minutes. */
const TIME_LIMIT = 60_000;

/** Everything the model is given to answer from. A path that isn't in here is one it wasn't shown. */
export async function shownToModel(question: Question, repository: RepositoryName, commit: string): Promise<string> {
  const sources = await Promise.all(
    question.sources.map(async ({ path, limit }) => {
      const bytes = await readSource(repository, commit, path);
      if (bytes === null) throw new Error(`GitHub no longer has ${path} at the commit that was analysed.`);
      const text = new TextDecoder().decode(bytes);
      return limit !== null && text.length > limit
        ? `<source path="${path}" shown="its first ${limit} of ${text.length} characters">\n${text.slice(0, limit)}\n</source>`
        : `<source path="${path}">\n${text}\n</source>`;
    }),
  );
  return `${question.facts}\n\n${sources.join("\n\n")}`;
}

async function ask(instructions: string, shown: string, model: string): Promise<string> {
  const signal = AbortSignal.timeout(TIME_LIMIT);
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
      { signal },
    )
    .catch((error: unknown) => {
      if (signal.aborted) throw new Error(`Gemini didn't answer within ${TIME_LIMIT / 1000} seconds. Try again.`);
      throw error;
    });
  checkAnsweredBy(model, completion.model);
  const choice = completion.choices[0];
  const body = choice?.message.content?.trim();
  // Half an answer would be kept, and served from then on.
  if (!body || choice?.finish_reason !== "stop") {
    throw new Error(`The model didn't finish its answer (${choice?.finish_reason ?? "no answer"}).`);
  }
  return body;
}
