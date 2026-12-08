-- Runs that really happen.
--
-- A member starts a run, under policy. The run's progress and results are
-- written by the server with its own key, because a run outlives the member's
-- session token, which lasts a minute. Every stage the run enters is published
-- to a channel of its own, which only the analysis's organization may join.


-- Repositories ------------------------------------------------------------------
--
-- GitHub matches owner and name without regard to case, so they are stored in
-- lower case: Vercel/Next.js and vercel/next.js are one repository, and one
-- project.

alter table public.projects
  add constraint projects_lower_case check (owner = lower(owner) and name = lower(name));


-- One analysis per repository ---------------------------------------------------
--
-- Pasting a repository again finds the analysis it already has. Running it again
-- replaces that analysis's contents rather than adding a row beside it.

alter table public.analyses
  add constraint analyses_one_per_project unique (org_id, project_id);
-- The constraint's own index covers what this one did.
drop index public.analyses_org_id_project_id_idx;


-- A run ---------------------------------------------------------------------------

alter table public.analyses
  -- Which run of the analysis is the current one. Starting a run gives it a
  -- new value, and the server writes only where it still matches, so a run that
  -- has been replaced can't write over the one that replaced it.
  add column run_id uuid not null default gen_random_uuid(),
  -- When the current run started. created_at is when the analysis was first made.
  add column started_at timestamptz not null default now(),
  -- What the current stage is doing, in words.
  add column message text,
  -- Whose framework conventions applied, and the parser's account of every
  -- import it couldn't follow and every file it didn't read. Written with the
  -- graph, in the same transaction.
  add column adapter text,
  add column coverage jsonb,
  -- Entries in the repository's archive that were never written to disk, so
  -- the parser never saw them: links, and names this machine can't hold.
  add column not_extracted jsonb;

update public.analyses set started_at = created_at;

alter table public.analyses
  drop constraint analyses_finished_after_start,
  add constraint analyses_finished_after_start check (finished_at >= started_at),
  -- A complete analysis has its graph. Not checked against rows that existed
  -- before analyses could be stored: the seeded demo rows have none.
  add constraint analyses_complete_has_graph check (
    status <> 'complete' or (adapter is not null and coverage is not null and not_extracted is not null)
  ) not valid;

-- Whether a framework or tool loads the file by convention rather than by an
-- import. No default: the table is empty until now, and a forgotten value
-- would silently mean "not loaded by convention".
alter table public.files add column entry boolean not null;

-- A run's times come from the database's clock, never the application's, so
-- finished_at >= started_at can't fail because two clocks disagree.
create function private.stamp_run_times()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.run_id is distinct from old.run_id or (new.status = 'running' and old.status <> 'running') then
    new.started_at := now();
    new.finished_at := null;
  end if;
  if new.status <> 'running' and old.status = 'running' then
    new.finished_at := now();
  end if;
  return new;
end;
$$;

create trigger stamp_run_times
  before update on public.analyses
  for each row execute function private.stamp_run_times();


-- Progress ------------------------------------------------------------------------
--
-- Every analysis has a channel of its own, analysis:<id>. The name is made here,
-- once, and both ends of the channel use it: the policy that decides who may
-- join, and the trigger that publishes. The browser spells it the same way.
--
-- The channel is declared before anything publishes to it: realtime.send turns
-- its own failures into warnings, so publishing to a channel nobody may join
-- goes nowhere without a sound, and the symptom is a progress page that never
-- moves.

create function private.analysis_topic(analysis_id uuid)
returns text
language sql
immutable
set search_path = ''
as $$
  select 'analysis:' || analysis_id::text
$$;

grant execute on function private.analysis_topic(uuid) to authenticated;

-- Joining is a policy, like reading a row: a member may join an analysis's
-- channel only if the analysis is their organization's. The trigger publishes
-- privately, so a public channel of the same name receives nothing.
create policy analysis_progress_read on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and exists (
      select 1
      from public.analyses a
      where a.org_id = (select private.requesting_org_id())
        and private.analysis_topic(a.id) = (select realtime.topic())
    )
  );

-- Publishes the stage and its message, never the row, so a page shows what it
-- is sent with nothing to filter and nothing to interpret. A failed run's
-- message is why it failed.
--
-- Security definer, so publishing doesn't depend on who made the change: a
-- member starting a run may not write to realtime.messages, and shouldn't.
create function private.publish_progress()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    pg_catalog.jsonb_build_object(
      'status', new.status,
      'stage', new.stage,
      'message', case when new.status = 'failed' then new.error else new.message end
    ),
    'progress',
    private.analysis_topic(new.id),
    true
  );
  return null;
end;
$$;

create trigger publish_progress_on_insert
  after insert on public.analyses
  for each row execute function private.publish_progress();

create trigger publish_progress_on_change
  after update of status, stage, message, error, run_id on public.analyses
  for each row
  when ((old.status, old.stage, old.message, old.error, old.run_id)
        is distinct from (new.status, new.stage, new.message, new.error, new.run_id))
  execute function private.publish_progress();


-- Starting a run ------------------------------------------------------------------
--
-- What a member may write is a policy too, and it is narrow: their
-- organization's own row, a project, a new analysis, and an analysis set back
-- to the start. The run writes everything after that with the server's key, so
-- no member can write a stage, a result or a graph.

create policy org_create on public.organizations
  for insert to authenticated
  with check (id = (select private.requesting_org_id()));

create policy org_create on public.projects
  for insert to authenticated
  with check (org_id = (select private.requesting_org_id()));

-- An analysis starts at the beginning, with nothing written yet.
create policy org_start on public.analyses
  for insert to authenticated
  with check (
    org_id = (select private.requesting_org_id())
    and status = 'running' and stage = 'fetch'
    and error is null and message is null and commit_sha is null and finished_at is null
    and adapter is null and coverage is null and not_extracted is null
  );

-- Running it again sets it back to exactly that.
create policy org_restart on public.analyses
  for update to authenticated
  using (org_id = (select private.requesting_org_id()))
  with check (
    org_id = (select private.requesting_org_id())
    and status = 'running' and stage = 'fetch'
    and error is null and message is null and commit_sha is null and finished_at is null
    and adapter is null and coverage is null and not_extracted is null
  );


-- Storing a run's graph -------------------------------------------------------------
--
-- One transaction: the previous graph goes, the new one arrives, and the
-- analysis says complete, together or not at all, so running again never
-- leaves half of one graph beside half of another. Only the run that is still
-- current stores; any other gets false and writes nothing.

create function public.store_analysis(
  p_analysis_id uuid,
  p_run_id uuid,
  p_adapter text,
  p_coverage jsonb,
  p_not_extracted jsonb,
  p_files jsonb,
  p_edges jsonb,
  p_message text
)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  analysis_org text;
begin
  select a.org_id into analysis_org
  from public.analyses a
  where a.id = p_analysis_id and a.run_id = p_run_id and a.status = 'running'
  for update;
  if not found then
    return false;
  end if;

  -- Edges, roles and routes go with their files.
  delete from public.files f where f.org_id = analysis_org and f.analysis_id = p_analysis_id;

  insert into public.files (org_id, analysis_id, path, folder, line_count, content_hash, entry)
  select analysis_org, p_analysis_id, f.path, f.folder, f.lines, f.hash, f.entry
  from pg_catalog.jsonb_to_recordset(p_files)
    as f(path text, folder text, lines integer, hash text, entry boolean);

  insert into public.edges (org_id, analysis_id, source_path, target_path, kind)
  select analysis_org, p_analysis_id, e.source, e.target, e.kind::public.edge_kind
  from pg_catalog.jsonb_to_recordset(p_edges) as e(source text, target text, kind text);

  update public.analyses a
  set status = 'complete',
      adapter = p_adapter,
      coverage = p_coverage,
      not_extracted = p_not_extracted,
      message = p_message
  where a.id = p_analysis_id;

  return true;
end;
$$;

-- The server's key only. New functions in public are executable by everyone
-- until told otherwise.
revoke execute on function public.store_analysis(uuid, uuid, text, jsonb, jsonb, jsonb, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.store_analysis(uuid, uuid, text, jsonb, jsonb, jsonb, jsonb, text)
  to service_role;


-- Reading a stored graph ------------------------------------------------------------
--
-- One value rather than rows, so a repository with more files than the API
-- returns rows still comes back whole. Runs as the caller, so the policies on
-- analyses, files and edges decide what it sees, exactly as for a select. Null
-- when the analysis isn't visible or has no graph.

create function public.analysis_graph(p_analysis_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'adapter', a.adapter,
    'coverage', a.coverage,
    'files', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'path', f.path, 'folder', f.folder, 'lines', f.line_count, 'hash', f.content_hash, 'entry', f.entry
        ) order by f.path collate "C")
      from public.files f
      where f.org_id = a.org_id and f.analysis_id = a.id
    ), '[]'::jsonb),
    'edges', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object('source', e.source_path, 'target', e.target_path, 'kind', e.kind)
        order by e.source_path collate "C", e.target_path collate "C", e.kind::text collate "C")
      from public.edges e
      where e.org_id = a.org_id and e.analysis_id = a.id
    ), '[]'::jsonb)
  )
  from public.analyses a
  where a.id = p_analysis_id and a.coverage is not null
$$;

revoke execute on function public.analysis_graph(uuid) from public, anon;
grant execute on function public.analysis_graph(uuid) to authenticated;


-- Check -------------------------------------------------------------------------
--
-- Fails this migration if any table in public ended up without row-level
-- security, whatever the reason.

do $$
declare
  unprotected text;
begin
  select string_agg(c.relname, ', ' order by c.relname)
  into unprotected
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind in ('r', 'p')
    and not c.relrowsecurity;

  if unprotected is not null then
    raise exception 'Tables in public without row-level security: %', unprotected;
  end if;
end;
$$;
