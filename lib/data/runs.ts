import { createDatabaseClient, requestingOrgId, type Db } from "./database";
import type { Run } from "../pipeline/run";
import { readLimitRefusal, RefusedError } from "../refusal";
import type { RepositoryName } from "../repository-address";

// Starting a run, as the signed-in member, under the policies that say a
// member may create an analysis, set one back to the start or delete it, and
// nothing else. Everything after a start is the run's to write.
//
// Each start is counted by the database, on the row: making an analysis or
// setting one back to the start takes one of the day's allowance in the same
// statement, and a refusal undoes the write. So a refused start leaves nothing
// behind but the repository's project row.

/**
 * The analysis for a repository: the one it already has, or a new one, in
 * which case the run to start comes with it. Pasting a repository again never
 * makes a second analysis, and never starts it again either.
 */
export async function openAnalysis({ owner, name }: RepositoryName): Promise<{ id: string; run: Run | null }> {
  const db = await createDatabaseClient();
  const existing = await findAnalysis(db, owner, name);
  if (existing !== null) return { id: existing, run: null };

  // Conflicts are ignored throughout: a second tab submitting the same
  // repository at the same moment finds what the first one made.
  const orgId = await requestingOrgId();
  const projectId = await recordRepository(db, orgId, owner, name);
  const { data: created, error } = await db
    .from("analyses")
    .upsert({ org_id: orgId, project_id: projectId }, { onConflict: "org_id,project_id", ignoreDuplicates: true })
    .select("id, run_id");
  if (error) {
    const refusal = readLimitRefusal(error);
    if (refusal !== null) throw new RefusedError(refusal);
    throw new Error(`Creating the analysis failed: ${error.message}`);
  }
  const [analysis] = created;
  if (analysis !== undefined) {
    return { id: analysis.id, run: { analysisId: analysis.id, runId: analysis.run_id, orgId, owner, name } };
  }

  // Nothing was created, so another request made it in the meantime.
  const raced = await findAnalysis(db, owner, name);
  if (raced === null) throw new Error(`The analysis of ${owner}/${name} was neither created nor found.`);
  return { id: raced, run: null };
}

/** The analysis a repository already has, or null. Starts nothing. */
export async function existingAnalysis({ owner, name }: RepositoryName): Promise<string | null> {
  return findAnalysis(await createDatabaseClient(), owner, name);
}

/** The repository's project row, made if it isn't there yet. */
async function recordRepository(db: Db, orgId: string, owner: string, name: string): Promise<string> {
  // Nothing else creates an organization's row, so the first analysis does.
  const { error: orgError } = await db
    .from("organizations")
    .upsert({ id: orgId }, { onConflict: "id", ignoreDuplicates: true });
  if (orgError) throw new Error(`Recording the organization failed: ${orgError.message}`);

  const { error: projectError } = await db
    .from("projects")
    .upsert({ org_id: orgId, owner, name }, { onConflict: "org_id,owner,name", ignoreDuplicates: true });
  if (projectError) throw new Error(`Recording the repository failed: ${projectError.message}`);

  const { data: project, error } = await db.from("projects").select("id").eq("owner", owner).eq("name", name).single();
  if (error) throw new Error(`Reading the repository back failed: ${error.message}`);
  return project.id;
}

async function findAnalysis(db: Db, owner: string, name: string): Promise<string | null> {
  const { data, error } = await db
    .from("analyses")
    .select("id, project:projects!inner(owner, name)")
    .eq("project.owner", owner)
    .eq("project.name", name)
    .maybeSingle();
  if (error) throw new Error(`Looking for an existing analysis failed: ${error.message}`);
  return data?.id ?? null;
}

/**
 * Deletes a repository from the workspace. Its analysis, its map and
 * everyone's conversations about it go with it, and a run still going finds
 * its analysis gone at its next stage and stops. One that's already gone, or
 * was never this workspace's to see, has nothing left to delete.
 */
export async function deleteAnalysis(analysisId: string): Promise<void> {
  const db = await createDatabaseClient();
  const { data: analysis, error } = await db.from("analyses").select("project_id").eq("id", analysisId).maybeSingle();
  if (error) throw new Error(`Looking for the analysis failed: ${error.message}`);
  if (analysis === null) return;
  const { data: deleted, error: deleteError } = await db
    .from("projects")
    .delete()
    .eq("id", analysis.project_id)
    .select("id");
  if (deleteError) throw new Error(`Deleting the analysis failed: ${deleteError.message}`);
  // A policy that says no deletes nothing and raises nothing.
  if (deleted.length === 0) throw new Error("The analysis was there and wasn't deleted.");
}

/** The run a page asked to restart is no longer the analysis's current one. */
export const MOVED_ON = "moved-on";

/**
 * Sets an analysis back to the start under a new run id, so a run still going
 * stops writing to it. Only the run the page was showing is restarted: if
 * someone has run it again since, that newer run is left alone. Null when
 * there is no such analysis to see.
 *
 * Its stored graph stays until the new run stores one in its place, but
 * nothing shows it in the meantime: it is only read for a complete analysis.
 */
export async function restartAnalysis(analysisId: string, runId: string): Promise<Run | typeof MOVED_ON | null> {
  const db = await createDatabaseClient();
  const { data, error } = await db
    .from("analyses")
    .update({
      run_id: crypto.randomUUID(),
      status: "running",
      stage: "fetch",
      error: null,
      message: null,
      commit_sha: null,
      finished_at: null,
      adapter: null,
      coverage: null,
      not_extracted: null,
      format_version: null,
      labelling: null,
    })
    .eq("id", analysisId)
    .eq("run_id", runId)
    .select("id, run_id, org_id, project:projects(owner, name)")
    .maybeSingle();
  if (error) {
    const refusal = readLimitRefusal(error);
    if (refusal !== null) throw new RefusedError(refusal);
    throw new Error(`Starting the analysis again failed: ${error.message}`);
  }
  if (data === null) {
    // Nothing changed. Either the page is out of date, or the analysis isn't one to see.
    const { data: seen, error: seenError } = await db.from("analyses").select("id").eq("id", analysisId).maybeSingle();
    if (seenError) throw new Error(`Looking for the analysis failed: ${seenError.message}`);
    return seen === null ? null : MOVED_ON;
  }
  return {
    analysisId: data.id,
    runId: data.run_id,
    orgId: data.org_id,
    owner: data.project.owner,
    name: data.project.name,
  };
}
