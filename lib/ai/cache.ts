import { createHash } from "node:crypto";
import { MODEL_ROLES, type ModelRole } from "@/parser/adapters/taxonomy";
import type { createDatabaseClient } from "../database";
import type { ServerWriter } from "../pipeline/writer";

// Where the model's answers are kept. A key is a hash of everything the
// answer was made from, so nothing is ever invalidated: changed content, or
// changed instructions, is a different key.

export function contentKey(parts: readonly string[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export interface ExplanationCache {
  read(key: string, model: string): Promise<string | null>;
  write(key: string, model: string, body: string): Promise<void>;
}

/** Read as the member, so a policy decides what they see; written as the server. */
export function explanationCache(
  db: Awaited<ReturnType<typeof createDatabaseClient>>,
  writer: ServerWriter,
  orgId: string,
): ExplanationCache {
  return {
    async read(key, model) {
      const { data, error } = await db
        .from("explanations")
        .select("body")
        .eq("content_hash", key)
        .eq("model", model)
        .maybeSingle();
      if (error) throw new Error(`Reading the stored explanation failed: ${error.message}`);
      return data?.body ?? null;
    },
    async write(key, model, body) {
      // Two people asking at once both get an answer; the first is kept.
      const { error } = await writer
        .from("explanations")
        .upsert(
          { org_id: orgId, content_hash: key, model, body },
          { onConflict: "org_id,content_hash,model", ignoreDuplicates: true },
        );
      if (error) throw new Error(`Storing the explanation failed: ${error.message}`);
    },
  };
}

/** What the model said about a file: a role, or null when it said none fits. */
export type LabelAnswer = ModelRole | null;

export interface LabelCache {
  /** Only the keys that have an answer. */
  read(keys: readonly string[], model: string): Promise<Map<string, LabelAnswer>>;
  write(answers: ReadonlyMap<string, LabelAnswer>, model: string): Promise<void>;
}

/**
 * A run has no member's token by the time it labels anything, so it reads and
 * writes as the server, naming its own organization.
 */
export function labelCache(writer: ServerWriter, orgId: string): LabelCache {
  return {
    async read(keys, model) {
      const { data, error } = await writer
        .from("role_labels")
        .select("content_hash, role")
        .eq("org_id", orgId)
        .eq("model", model)
        .in("content_hash", [...keys])
        .limit(keys.length);
      if (error) throw new Error(`Reading the stored labels failed: ${error.message}`);
      return new Map(
        data.map((row) => {
          const role = MODEL_ROLES.find((r) => r === row.role) ?? null;
          if (role !== row.role) throw new Error(`A stored label is ${row.role}, which no model may give`);
          return [row.content_hash, role] as const;
        }),
      );
    },
    async write(answers, model) {
      const { error } = await writer.from("role_labels").upsert(
        [...answers].map(([key, role]) => ({ org_id: orgId, content_hash: key, model, role })),
        { onConflict: "org_id,content_hash,model", ignoreDuplicates: true },
      );
      if (error) throw new Error(`Storing the labels failed: ${error.message}`);
    },
  };
}
