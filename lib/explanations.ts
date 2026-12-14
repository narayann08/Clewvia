import { readAnalysis } from "./analyses";
import { explanationCache } from "./ai/cache";
import { createDatabaseClient, requestingOrgId } from "./database";
import { explain, type Explanation } from "./explain/explain";
import { checkFreshness, type Freshness } from "./explain/github";
import { fileQuestion, folderQuestion, type Question } from "./explain/question";
import { findGaps } from "./map/coverage";
import { neighbourIndex } from "./map/details";
import { foldFolders } from "./map/fold";
import { createServerWriter } from "./pipeline/writer";

// Explaining something on the map, for the member asking. The browser says
// only which file or folder: what surrounds it is read from the stored graph
// here, so nothing the browser sends can put a neighbour in the question.

export interface Subject {
  kind: "file" | "folder";
  path: string;
}

export interface Explained extends Explanation {
  freshness: Freshness;
}

/** A reason the person asking should read as it is. */
export class ExplainError extends Error {}

export async function explainSubject(analysisId: string, commit: string, subject: Subject): Promise<Explained> {
  const read = await readAnalysis(analysisId);
  if (read === null || read.graph === null) throw new ExplainError("This analysis has no map to explain.");
  const { analysis, graph } = read;
  if (analysis.commit_sha !== commit) {
    throw new ExplainError("This repository has been analysed again since this page was loaded. Reload to see its map.");
  }

  const { owner, name } = analysis.project;
  const { files, edges } = graph.result;
  const fileAt = new Map(files.map((f) => [f.path, f]));
  const neighbours = neighbourIndex(files, edges);
  const gaps = findGaps(graph.result.coverage, graph.notExtracted);

  let question: Question;
  let checked: { path: string; hash: string } | null = null;
  if (subject.kind === "file") {
    const file = fileAt.get(subject.path);
    const around = neighbours.get(subject.path);
    if (file === undefined || around === undefined) throw new ExplainError(`${subject.path} isn't on this map.`);
    question = fileQuestion(`${owner}/${name}`, file, around, fileAt, gaps);
    checked = file;
  } else {
    // Folded again from the same files, so it's the folder the map drew.
    const group = foldFolders(files).groups.find((g) => g.folder === subject.path);
    if (group === undefined) throw new ExplainError(`${subject.path} isn't a folder on this map.`);
    question = folderQuestion(`${owner}/${name}`, group, neighbours, fileAt, gaps);
  }

  const cache = explanationCache(await createDatabaseClient(), createServerWriter(), await requestingOrgId());
  const [explanation, freshness] = await Promise.all([
    explain(question, { owner, name }, commit, cache),
    checkFreshness({ owner, name }, commit, checked),
  ]);
  return { ...explanation, freshness };
}
