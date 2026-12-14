import { MODEL_ROLES, type ModelRole } from "@/parser/adapters/taxonomy";
import type { ParsedFile } from "@/parser/contract";

// The model's labels for files no convention named, and what became of asking
// for them. Kept apart from the parser's result, which holds only what the
// code says: the two meet here, on the way to the screen, and the screen says
// which is which.

export interface Label {
  path: string;
  role: ModelRole;
}

export interface Labelling {
  /** Files no convention named. */
  asked: number;
  labelled: number;
  /** The model answered that none of its labels fits. */
  declined: number;
  /** Why the rest have no answer, or null when every file got one. */
  failure: string | null;
}

/**
 * The files with their labels on, checked rather than trusted: a label is one
 * of the model's, for a file that's there, that no convention named.
 */
export function applyLabels(files: readonly ParsedFile[], stored: unknown): { files: ParsedFile[]; labelled: string[] } {
  if (!Array.isArray(stored)) throw new Error("The stored labels aren't a list");
  const roleOf = new Map<string, ModelRole>();
  for (const value of stored) {
    const path: unknown = property(value, "path");
    const role = MODEL_ROLES.find((r) => r === property(value, "role"));
    if (typeof path !== "string" || role === undefined) throw new Error("A stored label isn't one the model may give");
    roleOf.set(path, role);
  }

  const labelled: string[] = [];
  const merged = files.map((file) => {
    const role = roleOf.get(file.path);
    if (role === undefined) return file;
    if (file.role !== null) throw new Error(`${file.path} has a label and a convention's role`);
    labelled.push(file.path);
    return { ...file, role };
  });
  if (labelled.length !== roleOf.size) throw new Error("A stored label is for a file that isn't in the graph");
  return { files: merged, labelled };
}

/** Null for a graph stored before files were labelled. */
export function readLabelling(value: unknown): Labelling | null {
  if (value === null) return null;
  const asked = property(value, "asked");
  const labelled = property(value, "labelled");
  const declined = property(value, "declined");
  const failure = property(value, "failure");
  if (
    typeof asked !== "number" ||
    typeof labelled !== "number" ||
    typeof declined !== "number" ||
    !(failure === null || typeof failure === "string")
  ) {
    throw new Error("The stored account of the labelling can't be read");
  }
  return { asked, labelled, declined, failure };
}

function property(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
}
