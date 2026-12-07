-- The workspace schema: every table, owned by an organization, readable only by
-- that organization's members.
--
-- Tenancy works the same way on every table. Each row carries org_id, a foreign
-- key to organizations with on delete cascade, so deleting an organization
-- removes everything it owns. The only authorization rule is that a row's
-- org_id matches the organization on the caller's Clerk session token, and that
-- rule is a policy, so a query with no where clause still returns only the
-- caller's organization.
--
-- Child rows reference their parent through (org_id, parent key), not the
-- parent key alone. A plain foreign key would let a row in one organization
-- point at a row in another, because foreign key checks ignore row-level
-- security; the composite key makes that unrepresentable.


-- Row-level security on by default ----------------------------------------------
--
-- A table created without row-level security returns every row to every caller,
-- silently. A table with it and no policy returns nothing, which is visible. So
-- creating a table in public enables row-level security as part of the same
-- statement, and if enabling fails the create fails with it.
--
-- This replaces the trigger the Supabase dashboard installs when a project is
-- created. That one logs a failure and carries on, and it lived outside version
-- control.

drop event trigger if exists ensure_rls;
drop function if exists public.rls_auto_enable();

-- Not exposed through the Data API; holds what policies and triggers call.
create schema private;

create function private.enable_rls_on_new_table()
returns event_trigger
language plpgsql
set search_path = ''
as $$
declare
  created record;
begin
  for created in
    select object_identity
    from pg_catalog.pg_event_trigger_ddl_commands()
    where object_type in ('table', 'partitioned table')
      and schema_name = 'public'
  loop
    execute pg_catalog.format('alter table %s enable row level security', created.object_identity);
  end loop;
end;
$$;

create event trigger enable_rls_on_new_table
  on ddl_command_end
  when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  execute function private.enable_rls_on_new_table();


-- The organization on the token -------------------------------------------------
--
-- Clerk's v2 session token carries the active organization as o.id. Null when
-- no organization is active, and null equals nothing, so that caller matches no
-- rows. Policies call it as (select ...) so it runs once per query, not per row.

create function private.requesting_org_id()
returns text
language sql
stable
set search_path = ''
as $$
  select auth.jwt() -> 'o' ->> 'id'
$$;

-- Policy expressions run as the caller, so the caller needs to reach the function.
grant usage on schema private to authenticated;
grant execute on function private.requesting_org_id() to authenticated;


-- Tables ------------------------------------------------------------------------

-- An organization, keyed by its Clerk id. Clerk owns everything else about it;
-- this row exists so that the tables below have something to cascade from.
create table public.organizations (
  id text primary key check (id like 'org\_%'),
  created_at timestamptz not null default now()
);

-- A GitHub repository an organization has mapped.
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  org_id text not null references public.organizations (id) on delete cascade,
  owner text not null,
  name text not null,
  created_at timestamptz not null default now(),
  unique (org_id, owner, name),
  unique (org_id, id)
);

-- A stage is entered in this order. stage holds the last one entered, so for a
-- failed run it is the stage that failed.
create type public.analysis_stage as enum ('fetch', 'select', 'parse', 'store');
create type public.analysis_status as enum ('running', 'complete', 'failed');

-- One run of reading a project's repository.
create table public.analyses (
  id uuid primary key default gen_random_uuid(),
  org_id text not null references public.organizations (id) on delete cascade,
  project_id uuid not null,
  status public.analysis_status not null default 'running',
  stage public.analysis_stage not null default 'fetch',
  error text,
  created_at timestamptz not null default now(),
  -- A failed run always says why, and nothing else carries an error.
  check ((status = 'failed') = (error is not null)),
  unique (org_id, id),
  foreign key (org_id, project_id) references public.projects (org_id, id) on delete cascade
);
create index analyses_org_id_created_at_idx on public.analyses (org_id, created_at desc);
create index analyses_org_id_project_id_idx on public.analyses (org_id, project_id);

-- A file the parser read. Paths are relative to the repository root, and a
-- path is unique within an analysis, so it is the key.
create table public.files (
  org_id text not null references public.organizations (id) on delete cascade,
  analysis_id uuid not null,
  path text not null,
  folder text not null,
  line_count integer not null check (line_count >= 0),
  content_hash text not null,
  primary key (org_id, analysis_id, path),
  foreign key (org_id, analysis_id) references public.analyses (org_id, id) on delete cascade
);

create type public.edge_kind as enum ('import', 're_export', 'dynamic_import');

-- An import the parser resolved to a file in the same analysis. Both ends are
-- foreign keys to files, so an edge to a file that was not stored cannot exist.
create table public.edges (
  id bigint generated always as identity primary key,
  org_id text not null references public.organizations (id) on delete cascade,
  analysis_id uuid not null,
  source_path text not null,
  target_path text not null,
  kind public.edge_kind not null,
  foreign key (org_id, analysis_id, source_path)
    references public.files (org_id, analysis_id, path) on delete cascade,
  foreign key (org_id, analysis_id, target_path)
    references public.files (org_id, analysis_id, path) on delete cascade
);
create index edges_source_idx on public.edges (org_id, analysis_id, source_path);
create index edges_target_idx on public.edges (org_id, analysis_id, target_path);

-- A route recovered exactly from the syntax of the file that declares it. Both
-- the method and the full pattern are required; a route missing either is not
-- stored.
create table public.routes (
  id bigint generated always as identity primary key,
  org_id text not null references public.organizations (id) on delete cascade,
  analysis_id uuid not null,
  file_path text not null,
  method text not null,
  pattern text not null,
  foreign key (org_id, analysis_id, file_path)
    references public.files (org_id, analysis_id, path) on delete cascade
);
create index routes_file_idx on public.routes (org_id, analysis_id, file_path);

-- A written explanation, cached. Keyed on the content of what was explained and
-- the exact model, so changed content or a re-pinned model misses the cache.
-- Not tied to an analysis: re-analysing unchanged code finds it again.
create table public.explanations (
  id bigint generated always as identity primary key,
  org_id text not null references public.organizations (id) on delete cascade,
  content_hash text not null,
  model text not null,
  body text not null,
  created_at timestamptz not null default now(),
  unique (org_id, content_hash, model)
);

-- Whether a role came from a framework's conventions or from the model.
create type public.role_source as enum ('convention', 'model');

-- What kind of file a file is. One role per file.
create table public.file_roles (
  org_id text not null references public.organizations (id) on delete cascade,
  analysis_id uuid not null,
  file_path text not null,
  role text not null,
  source public.role_source not null,
  primary key (org_id, analysis_id, file_path),
  foreign key (org_id, analysis_id, file_path)
    references public.files (org_id, analysis_id, path) on delete cascade
);

create type public.insight_kind as enum ('unimported', 'cycle', 'heavily_imported', 'oversized');

-- A fact about an analysis's edge list. paths is the file it is about, or for a
-- cycle every file in it, in order.
create table public.insights (
  id bigint generated always as identity primary key,
  org_id text not null references public.organizations (id) on delete cascade,
  analysis_id uuid not null,
  kind public.insight_kind not null,
  paths text[] not null check (cardinality(paths) > 0),
  foreign key (org_id, analysis_id) references public.analyses (org_id, id) on delete cascade
);
create index insights_analysis_idx on public.insights (org_id, analysis_id);


-- Policies ----------------------------------------------------------------------
--
-- Read only. Nothing writes through the API yet, so there is no write policy
-- and every write through the API is refused.

create policy org_read on public.organizations
  for select to authenticated
  using (id = (select private.requesting_org_id()));

create policy org_read on public.projects
  for select to authenticated
  using (org_id = (select private.requesting_org_id()));

create policy org_read on public.analyses
  for select to authenticated
  using (org_id = (select private.requesting_org_id()));

create policy org_read on public.files
  for select to authenticated
  using (org_id = (select private.requesting_org_id()));

create policy org_read on public.edges
  for select to authenticated
  using (org_id = (select private.requesting_org_id()));

create policy org_read on public.routes
  for select to authenticated
  using (org_id = (select private.requesting_org_id()));

create policy org_read on public.explanations
  for select to authenticated
  using (org_id = (select private.requesting_org_id()));

create policy org_read on public.file_roles
  for select to authenticated
  using (org_id = (select private.requesting_org_id()));

create policy org_read on public.insights
  for select to authenticated
  using (org_id = (select private.requesting_org_id()));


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
