-- What the model writes: labels for files no convention names, and the cache
-- behind them. Explanations already have their cache, in public.explanations.


-- The roles a model may give -------------------------------------------------------
--
-- Never a page, a route or a controller: those decide the route table and the
-- entry points, and only a convention may say them. Held here as well as in
-- the application, so a label outside this list can't be stored whatever
-- wrote it.

create function private.is_model_role(role text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select role in ('service', 'repository', 'model', 'util', 'config', 'component', 'hook')
$$;

grant execute on function private.is_model_role(text) to authenticated, service_role;
grant usage on schema private to service_role;

alter table public.file_roles
  add constraint file_roles_model_role check (source <> 'model' or private.is_model_role(role));


-- Labels, cached -------------------------------------------------------------------
--
-- Keyed like an explanation, on the content of what was labelled and the exact
-- model. A null role is an answer too: the model was asked and said none of
-- them fit, and asking again would cost the same to hear it again.

create table public.role_labels (
  org_id text not null references public.organizations (id) on delete cascade,
  content_hash text not null,
  model text not null,
  role text check (private.is_model_role(role)),
  created_at timestamptz not null default now(),
  primary key (org_id, content_hash, model)
);

create policy org_read on public.role_labels
  for select to authenticated
  using (org_id = (select private.requesting_org_id()));


-- What became of a run's labelling ---------------------------------------------------
--
-- How many files the model was asked about, how many it labelled, how many it
-- said fit none of the roles, and why the rest have no answer if any don't.
-- Null for a graph stored before files were labelled.

alter table public.analyses add column labelling jsonb;

-- A member starting or restarting a run can't write it, like everything else a run writes.
drop policy org_start on public.analyses;
create policy org_start on public.analyses
  for insert to authenticated
  with check (
    org_id = (select private.requesting_org_id())
    and status = 'running' and stage = 'fetch'
    and error is null and message is null and commit_sha is null and finished_at is null
    and adapter is null and coverage is null and not_extracted is null and format_version is null
    and labelling is null
  );

drop policy org_restart on public.analyses;
create policy org_restart on public.analyses
  for update to authenticated
  using (org_id = (select private.requesting_org_id()))
  with check (
    org_id = (select private.requesting_org_id())
    and status = 'running' and stage = 'fetch'
    and error is null and message is null and commit_sha is null and finished_at is null
    and adapter is null and coverage is null and not_extracted is null and format_version is null
    and labelling is null
  );


-- Storing a run's graph -----------------------------------------------------------
--
-- As before, with the model's labels beside the parser's files rather than on
-- them. A label for a file a convention already named breaks file_roles'
-- primary key, so the model can't overrule one.

drop function public.store_analysis(uuid, uuid, integer, text, jsonb, jsonb, jsonb, jsonb, jsonb, text);

create function public.store_analysis(
  p_analysis_id uuid,
  p_run_id uuid,
  p_format_version integer,
  p_adapter text,
  p_coverage jsonb,
  p_not_extracted jsonb,
  p_files jsonb,
  p_edges jsonb,
  p_routes jsonb,
  p_labels jsonb,
  p_labelling jsonb,
  p_message text
)
returns boolean
language plpgsql
set search_path = ''
set statement_timeout = '60s'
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

  insert into public.file_roles (org_id, analysis_id, file_path, role, source)
  select analysis_org, p_analysis_id, f.path, f.role, 'convention'
  from pg_catalog.jsonb_to_recordset(p_files) as f(path text, role text)
  where f.role is not null;

  insert into public.file_roles (org_id, analysis_id, file_path, role, source)
  select analysis_org, p_analysis_id, l.path, l.role, 'model'
  from pg_catalog.jsonb_to_recordset(p_labels) as l(path text, role text);

  insert into public.edges (org_id, analysis_id, source_path, target_path, kind)
  select analysis_org, p_analysis_id, e.source, e.target, e.kind::public.edge_kind
  from pg_catalog.jsonb_to_recordset(p_edges) as e(source text, target text, kind text);

  insert into public.routes (org_id, analysis_id, file_path, line, method, pattern)
  select analysis_org, p_analysis_id, r.file, r.line, r.method, r.pattern
  from pg_catalog.jsonb_to_recordset(p_routes) as r(file text, line integer, method text, pattern text);

  update public.analyses a
  set status = 'complete',
      format_version = p_format_version,
      adapter = p_adapter,
      coverage = p_coverage,
      not_extracted = p_not_extracted,
      labelling = p_labelling,
      message = p_message
  where a.id = p_analysis_id;

  return true;
end;
$$;

revoke execute on function public.store_analysis(uuid, uuid, integer, text, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.store_analysis(uuid, uuid, integer, text, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, text)
  to service_role;


-- Reading a stored graph ------------------------------------------------------------
--
-- A file's role is still only what a convention says. The model's labels come
-- back in a list of their own, so nothing reading this can take one for the other.

create or replace function public.analysis_graph(p_analysis_id uuid)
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
          'path', f.path, 'folder', f.folder, 'lines', f.line_count, 'hash', f.content_hash, 'entry', f.entry,
          'role', r.role
        ) order by f.path collate "C")
      from public.files f
      left join public.file_roles r
        on r.org_id = f.org_id and r.analysis_id = f.analysis_id and r.file_path = f.path
        and r.source = 'convention'
      where f.org_id = a.org_id and f.analysis_id = a.id
    ), '[]'::jsonb),
    'edges', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object('source', e.source_path, 'target', e.target_path, 'kind', e.kind)
        order by e.source_path collate "C", e.target_path collate "C", e.kind::text collate "C")
      from public.edges e
      where e.org_id = a.org_id and e.analysis_id = a.id
    ), '[]'::jsonb),
    'routes', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object('file', r.file_path, 'line', r.line, 'method', r.method, 'pattern', r.pattern)
        order by r.pattern collate "C", r.method collate "C", r.file_path collate "C", r.line nulls first)
      from public.routes r
      where r.org_id = a.org_id and r.analysis_id = a.id
    ), '[]'::jsonb),
    'labels', coalesce((
      select pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object('path', r.file_path, 'role', r.role) order by r.file_path collate "C")
      from public.file_roles r
      where r.org_id = a.org_id and r.analysis_id = a.id and r.source = 'model'
    ), '[]'::jsonb)
  )
  from public.analyses a
  where a.id = p_analysis_id and a.coverage is not null
$$;

notify pgrst, 'reload schema';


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
