import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { MODEL_ROLES } from "@/parser/adapters/taxonomy";
import type { ExplanationCache, LabelCache } from "@/lib/ai/cache";

// Answers the evals have already paid for, in temp/, which git ignores. They
// never go in the app's own tables: a member could be served one. An eval
// stopped by a daily limit carries on from here the next day. Delete the
// folder to ask everything again.

const DIRECTORY = path.resolve("temp", "evals");

function fileOf(key: string, model: string): string {
  // A name can hold a slash, models/gemini-3.5-flash, and that would be a folder.
  return path.join(DIRECTORY, `${encodeURIComponent(model)}-${key}.txt`);
}

export const explanations: ExplanationCache = {
  async read(key, model) {
    const file = fileOf(key, model);
    return existsSync(file) ? readFileSync(file, "utf8") : null;
  },
  async write(key, model, body) {
    try {
      mkdirSync(DIRECTORY, { recursive: true });
      writeFileSync(fileOf(key, model), body);
    } catch (error) {
      throw new Error(`keeping it in ${DIRECTORY} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  },
};

const DECLINED = "none";

export const labels: LabelCache = {
  async read(keys, model) {
    const known = new Map<string, (typeof MODEL_ROLES)[number] | null>();
    for (const key of keys) {
      const stored = await explanations.read(key, model);
      if (stored === null) continue;
      const role = MODEL_ROLES.find((r) => r === stored) ?? null;
      if (role === null && stored !== DECLINED) throw new Error(`A stored label is ${stored}, which no model may give`);
      known.set(key, role);
    }
    return known;
  },
  async write(answers, model) {
    for (const [key, role] of answers) await explanations.write(key, model, role ?? DECLINED);
  },
};
