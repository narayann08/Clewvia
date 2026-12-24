import { ANALYSED_AGAIN, openAnalysisForReading, type Opened, type StoredGraph } from "./analyses";
import { explanationCache, readStoredExplanation, readStoredKeys } from "../ai/cache";
import { MODELS } from "../ai/client";
import { isSignedIn, requestingOrgId, takeAllowance } from "./database";
import { explain, type Explanation } from "../explain/explain";
import { checkFreshness, type Freshness } from "../explain/github";
import { fileQuestion, folderQuestion, type Question } from "../explain/question";
import { findGaps } from "../map/coverage";
import { neighbourIndex } from "../map/details";
import { foldFolders } from "../map/fold";
import { createServerWriter } from "../pipeline/writer";
import { RefusedError } from "../refusal";
import type { RepositoryName } from "../repository-address";

// Explaining something on the map, for the member asking, or showing what's
// already written for a demo visitor. The browser says only which file or
// folder: what surrounds it is read from the stored graph here, so nothing
// the browser sends can put a neighbour in the question.

export interface Subject {
  kind: "file" | "folder";
  path: string;
}

export interface Explained extends Explanation {
  /** Null when it wasn't checked: the demo never asks GitHub. */
  freshness: Freshness | null;
}

/** A reason the person asking should read as it is. */
export class ExplainError extends Error {}

/** Everything that can be explained on a stored map, and the question about each. */
function questionsAbout({ owner, name }: RepositoryName, { result, notExtracted }: StoredGraph) {
  const { files, edges, coverage } = result;
  const fileAt = new Map(files.map((f) => [f.path, f]));
  const neighbours = neighbourIndex(files, edges);
  const gaps = findGaps(coverage, notExtracted);
  // Folded again from the same files, so they're the folders the map drew.
  const { groups } = foldFolders(files);
  return {
    fileAt,
    subjects: [
      ...groups.map((g): Subject => ({ kind: "folder", path: g.folder })),
      ...files.map((f): Subject => ({ kind: "file", path: f.path })),
    ],
    /** Null when it isn't on the map. */
    about(subject: Subject): Question | null {
      if (subject.kind === "folder") {
        const group = groups.find((g) => g.folder === subject.path);
        return group === undefined ? null : folderQuestion(`${owner}/${name}`, group, neighbours, fileAt, gaps);
      }
      const file = fileAt.get(subject.path);
      const around = neighbours.get(subject.path);
      return file === undefined || around === undefined
        ? null
        : fileQuestion(`${owner}/${name}`, file, around, fileAt, gaps);
    },
  };
}

/**
 * What's already explained on a demo's map, so a visitor is shown where to
 * look rather than left to guess. An explanation is stored under a hash of its
 * question, which says nothing of what it's about, so each question on the map
 * is made again and looked up.
 */
export async function explainedInDemo({ read: { analysis, graph }, db }: Opened): Promise<Subject[]> {
  if (graph === null) return [];
  const stored = await readStoredKeys(db, MODELS.explain);
  if (stored.size === 0) return [];
  const { subjects, about } = questionsAbout(analysis.project, graph);
  return subjects.filter((subject) => {
    const question = about(subject);
    return question !== null && stored.has(question.key);
  });
}

export async function explainSubject(analysisId: string, commit: string, subject: Subject): Promise<Explained> {
  const opened = await openAnalysisForReading(analysisId);
  if (opened === null || opened.read.graph === null) throw new ExplainError("This analysis has no map to explain.");
  const { analysis, graph } = opened.read;
  if (analysis.commit_sha !== commit) throw new ExplainError(ANALYSED_AGAIN);

  const { owner, name } = analysis.project;
  const { fileAt, about } = questionsAbout({ owner, name }, graph);
  const question = about(subject);
  if (question === null) {
    throw new ExplainError(`${subject.path} isn't ${subject.kind === "folder" ? "a folder " : ""}on this map.`);
  }
  const checked = subject.kind === "file" ? (fileAt.get(subject.path) ?? null) : null;

  if (opened.demo) {
    // What's written is served; anything else is refused, and GitHub isn't
    // asked whether the repository has moved on. Read directly rather than as
    // a traced run: no model is ever called here, and a visitor clicking away
    // shouldn't spend the trace allowance.
    const body = await readStoredExplanation(opened.db, question.key, MODELS.explain);
    if (body === null) throw new RefusedError({ reason: "demo", signedIn: await isSignedIn() });
    return { body, model: MODELS.explain, cached: true, stored: true, freshness: null };
  }

  const db = opened.db;
  const cache = explanationCache(db, createServerWriter(), await requestingOrgId());
  const explanation = await explain(question, { owner, name }, commit, cache, () => takeAllowance(db, "explanation"));
  // After, not alongside: a refused explanation asks GitHub nothing.
  return { ...explanation, freshness: await checkFreshness({ owner, name }, commit, checked) };
}
