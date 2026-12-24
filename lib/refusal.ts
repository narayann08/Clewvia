// Why something that costs money wasn't done. Shared by the server, which
// decides, and the browser, which says it: a reset time is shown in the
// visitor's own time, which only the browser knows.

export type LimitKind = "analysis" | "explanation" | "question" | "pull_request";

export type LimitScope = "workspace" | "person" | "everyone";

export type Refusal =
  /** Signed out, or signed in looking at the demo: it's read only. */
  | { reason: "demo"; signedIn: boolean }
  | {
      reason: "limit";
      kind: LimitKind;
      /** This workspace's allowance, this person's across all of theirs, or the one everybody shares. */
      scope: LimitScope;
      limit: number;
      /** When the UTC day ends, as an ISO time. */
      resetsAt: string;
    };

const KINDS: readonly LimitKind[] = ["analysis", "explanation", "question", "pull_request"];
const isLimitKind = (value: unknown): value is LimitKind => KINDS.some((kind) => kind === value);
const SCOPES: readonly LimitScope[] = ["workspace", "person", "everyone"];
const isLimitScope = (value: unknown): value is LimitScope => SCOPES.some((scope) => scope === value);

/**
 * The database's account of a refused take (SQLSTATE CW429), or null when it's
 * anything else. It says which limit in JSON: kind, scope, limit and resets_at.
 */
export function readLimitRefusal(error: { code?: string; details?: string | null }): Refusal | null {
  if (error.code !== "CW429" || typeof error.details !== "string") return null;
  let detail: unknown;
  try {
    detail = JSON.parse(error.details);
  } catch {
    return null;
  }
  if (typeof detail !== "object" || detail === null) return null;
  const fields: Record<string, unknown> = { ...detail };
  const { kind, scope, limit, resets_at: resetsAt } = fields;
  if (
    !isLimitKind(kind) ||
    !isLimitScope(scope) ||
    typeof limit !== "number" ||
    !Number.isSafeInteger(limit) ||
    limit < 0 ||
    typeof resetsAt !== "string" ||
    Number.isNaN(Date.parse(resetsAt))
  ) {
    return null;
  }
  return { reason: "limit", kind, scope, limit, resetsAt };
}

/** Thrown on the server where a refusal starts, and turned into a result where it's answered. */
export class RefusedError extends Error {
  constructor(readonly refusal: Refusal) {
    super(refusal.reason === "limit" ? `Daily ${refusal.kind} limit reached (${refusal.scope}).` : "The demo is read only.");
  }
}
