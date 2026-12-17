import { createDatabaseClient, requestingOrgId } from "./database";
import type { Run } from "./pipeline/run";
import type { RepositoryName } from "./repository-address";

// Starting a run, as the signed-in member, under the policies that say a
// member may create an analysis or set one back to the start, and nothing
// else. Everything after that is the run's to write.

/**
 * The analysis for a repository: the one it already has, or a new one, in
 * which case the run to start comes with it. Pasting a repository again never
 * makes a second analysis, and never starts it again either.
 */
export async function openAnalysis({ owner, name }: RepositoryName): Promise<{ id: string; run: Run | null }> {
  const db = await createDatabaseClient();
  const existing = await findAnalysis(db, owner, name);
  if (existing !== null) return { id: existing, run: null };

  const orgId = await requestingOrgId();
  // Nothing else creates an organization's row, so the first analysis does.
  // Conflicts are ignored throughout: a second tab submitting the same
  // repository at the same moment finds what the first one made.
  const { error: orgError } = await db
    .from("organizations")
    .upsert({ id: orgId }, { onConflict: "id", ignoreDuplicates: true });
  if (orgError) throw new Error(`Recording the organization failed: ${orgError.message}`);

  const { error: projectError } = await db
    .from("projects")
    .upsert({ org_id: orgId, owner, name }, { onConflict: "org_id,owner,name", ignoreDuplicates: true });
  if (projectError) throw new Error(`Recording the repository failed: ${projectError.message}`);
  const { data: project, error: readError } = await db
    .from("projects")
    .select("id")
    .eq("owner", owner)
    .eq("name", name)
    .single();
  if (readError) throw new Error(`Reading the repository back failed: ${readError.message}`);

  const { data: created, error: analysisError } = await db
    .from("analyses")
    .upsert({ org_id: orgId, project_id: project.id }, { onConflict: "org_id,project_id", ignoreDuplicates: true })
    .select("id, run_id");
  if (analysisError) throw new Error(`Creating the analysis failed: ${analysisError.message}`);
  const [analysis] = created;
  if (analysis !== undefined) {
    return { id: analysis.id, run: { analysisId: analysis.id, runId: analysis.run_id, orgId, owner, name } };
  }

  const raced = await findAnalysis(db, owner, name);
  if (raced === null) throw new Error(`The analysis of ${owner}/${name} was neither created nor found.`);
  return { id: raced, run: null };
}

type Db = Awaited<ReturnType<typeof createDatabaseClient>>;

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
  if (error) throw new Error(`Starting the analysis again failed: ${error.message}`);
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
