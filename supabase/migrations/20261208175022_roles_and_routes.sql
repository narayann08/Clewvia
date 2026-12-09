-- Roles and routes.
--
-- A run now stores what kind of file each file is, by convention, and the
-- routes the code declares exactly. Both go with their files: deleting an
-- analysis's files on a new run takes its roles and routes with them.


-- Which parser shape a stored graph is in --------------------------------------
--
-- A graph stored before roles and routes were read has neither, and reading it
-- as if it did would show every file unclassified and a repository with no
-- routes, which would be wrong rather than missing. The run writes the
-- parser's format version with the graph, and a graph in an older one is
-- treated as needing a new run. Null for every graph stored before this.

alter table public.analyses add column format_version integer check (format_version >= 1);

-- A member starting or restarting a run can't write it, like everything else a run writes.
drop policy org_start on public.analyses;
create policy org_start on public.analyses
  for insert to authenticated
  with check (
    org_id = (select private.requesting_org_id())
    and status = 'running' and stage = 'fetch'
    and error is null and message is null and commit_sha is null and finished_at is null
    and adapter is null and coverage is null and not_extracted is null and format_version is null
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
  );


-- Routes ------------------------------------------------------------------------
--
-- The table has held nothing until now. The line is the declaration's, and
-- null for a route that comes from where its file sits rather than from a line
-- in it.

alter table public.routes
  add column line integer check (line >= 1),
  add constraint routes_method_upper_case check (method ~ '^[A-Z]+$'),
  add constraint routes_pattern_rooted check (pattern like '/%');


-- Storing a run's graph -----------------------------------------------------------
--
-- As before, one transaction, and only for the run still current. Roles come
-- in on each file, routes beside them.

drop function public.store_analysis(uuid, uuid, text, jsonb, jsonb, jsonb, jsonb, text);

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

  -- A file no convention names has no row: unclassified, not a role.
  insert into public.file_roles (org_id, analysis_id, file_path, role, source)
  select analysis_org, p_analysis_id, f.path, f.role, 'convention'
  from pg_catalog.jsonb_to_recordset(p_files) as f(path text, role text)
  where f.role is not null;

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
      message = p_message
  where a.id = p_analysis_id;

  return true;
end;
$$;

revoke execute on function public.store_analysis(uuid, uuid, integer, text, jsonb, jsonb, jsonb, jsonb, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.store_analysis(uuid, uuid, integer, text, jsonb, jsonb, jsonb, jsonb, jsonb, text)
  to service_role;


-- Reading a stored graph ------------------------------------------------------------
--
-- Each file with its role, null when it has none, and the routes, in the
-- parser's own order. Still runs as the caller, so the policies decide.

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
    ), '[]'::jsonb)
  )
  from public.analyses a
  where a.id = p_analysis_id and a.coverage is not null
$$;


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
