-- Limits, and a demo.
--
-- Every workspace gets a daily allowance of what costs money: analyses
-- started, explanations written and questions asked. All workspaces together
-- get five times one workspace's, so making workspace after workspace doesn't
-- multiply the bill. The counting happens here, in one function, under a lock,
-- so two requests at the same moment can't both see room for one.
--
-- One workspace is the demo. Anybody signed out may read its maps and the
-- explanations already written for it, and nothing else.


-- The limits ------------------------------------------------------------------------
--
-- Not exposed through the API. Changed by hand, in SQL, which is the only way
-- to change them:
--   update private.limits set per_workspace = 1 where kind = 'explanation';

create table private.limits (
  kind text primary key check (kind in ('analysis', 'explanation', 'question')),
  per_workspace integer not null check (per_workspace >= 0)
);
alter table private.limits enable row level security;
revoke all on private.limits from public, anon, authenticated, service_role;

insert into private.limits (kind, per_workspace)
values ('analysis', 10), ('explanation', 40), ('question', 20);

-- How much each workspace used, per UTC day. No foreign key to organizations:
-- deleting a workspace must not hand its share of today's ceiling back.
create table private.usage (
  org_id text not null,
  day date not null,
  kind text not null references private.limits (kind),
  used integer not null check (used >= 1),
  primary key (org_id, day, kind)
);
create index usage_day_kind_idx on private.usage (day, kind);
alter table private.usage enable row level security;
revoke all on private.usage from public, anon, authenticated, service_role;


-- Taking one --------------------------------------------------------------------------
--
-- Counts one of a kind against a workspace, or refuses with SQLSTATE CW429 and,
-- in the detail, which limit it was and when the day ends, so the app can say
-- both. Anything else going wrong is an ordinary error, and refuses too: a
-- limit that can't be checked isn't skipped.

create function private.take_allowance(p_org text, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (pg_catalog.now() at time zone 'utc')::date;
  resets timestamptz := (today + 1)::timestamp at time zone 'utc';
  allowed integer;
  used_here integer;
  used_everywhere integer;
begin
  if p_org is null then
    raise exception 'There is no workspace to count this against.';
  end if;
  select l.per_workspace into allowed from private.limits l where l.kind = p_kind;
  if not found then
    raise exception 'No limit is set for %.', p_kind;
  end if;

  -- One take of a kind at a time, across every workspace, until this
  -- transaction ends. Without it, two at once could both read the last free one.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('allowance:' || p_kind));

  select coalesce(sum(u.used) filter (where u.org_id = p_org), 0), coalesce(sum(u.used), 0)
  into used_here, used_everywhere
  from private.usage u
  where u.day = today and u.kind = p_kind;

  if used_here >= allowed then
    raise exception using
      errcode = 'CW429',
      message = pg_catalog.format('This workspace has used today''s %s %s allowance.', allowed, p_kind),
      detail = pg_catalog.jsonb_build_object(
        'kind', p_kind, 'scope', 'workspace', 'limit', allowed, 'resets_at', resets)::text;
  end if;
  if used_everywhere >= allowed * 5 then
    raise exception using
      errcode = 'CW429',
      message = pg_catalog.format('Every workspace together has used today''s %s %s allowance.', allowed * 5, p_kind),
      detail = pg_catalog.jsonb_build_object(
        'kind', p_kind, 'scope', 'everyone', 'limit', allowed * 5, 'resets_at', resets)::text;
  end if;

  insert into private.usage as u (org_id, day, kind, used)
  values (p_org, today, p_kind, 1)
  on conflict (org_id, day, kind) do update set used = u.used + 1;
end;
$$;

revoke execute on function private.take_allowance(text, text) from public, anon, authenticated;

-- What the app calls before asking the model to write an explanation or answer
-- a question. The workspace is the caller's token's, never an argument, so a
-- member can only ever spend their own.
create function public.take_allowance(p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_kind not in ('explanation', 'question') then
    raise exception 'Analyses are counted when they start, not asked for.';
  end if;
  perform private.take_allowance(private.requesting_org_id(), p_kind);
end;
$$;

revoke execute on function public.take_allowance(text) from public, anon;
grant execute on function public.take_allowance(text) to authenticated;

-- An analysis is counted by the row itself: made, or started again under a new
-- run id. Whatever writes it, through whatever path, the count is taken in the
-- same statement, and a refusal undoes the write.
create function private.count_analysis_start()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.take_allowance(new.org_id, 'analysis');
  return null;
end;
$$;

revoke execute on function private.count_analysis_start() from public, anon, authenticated;

-- After, not before: an upsert that finds the row already there inserts
-- nothing, and must count nothing.
create trigger count_analysis_created
  after insert on public.analyses
  for each row execute function private.count_analysis_start();

create trigger count_analysis_restarted
  after update of run_id on public.analyses
  for each row
  when (old.run_id is distinct from new.run_id)
  execute function private.count_analysis_start();


-- The demo ----------------------------------------------------------------------------
--
-- Which workspace it is, set by hand, in SQL:
--   insert into private.demo_workspace (org_id) values ('org_...');
-- At most one row. Empty means there's no demo, and the policies below match
-- nothing.

create table private.demo_workspace (
  singleton boolean primary key default true check (singleton),
  org_id text not null references public.organizations (id) on delete cascade
);
alter table private.demo_workspace enable row level security;
revoke all on private.demo_workspace from public, anon, authenticated, service_role;

create function private.demo_org_id()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select d.org_id from private.demo_workspace d
$$;

revoke execute on function private.demo_org_id() from public;
grant usage on schema private to anon;
grant execute on function private.demo_org_id() to anon;

-- What a signed-out visitor may read: the demo's maps and its explanations.
-- Not its conversations, its cached labels or its organization row, and nothing
-- at all of any other workspace. Read only: anon has no other policy anywhere.
-- For anon alone, so a signed-in member's own lists stay their workspace's.

create policy demo_read on public.projects
  for select to anon
  using (org_id = (select private.demo_org_id()));

create policy demo_read on public.analyses
  for select to anon
  using (org_id = (select private.demo_org_id()));

create policy demo_read on public.files
  for select to anon
  using (org_id = (select private.demo_org_id()));

create policy demo_read on public.edges
  for select to anon
  using (org_id = (select private.demo_org_id()));

create policy demo_read on public.routes
  for select to anon
  using (org_id = (select private.demo_org_id()));

create policy demo_read on public.file_roles
  for select to anon
  using (org_id = (select private.demo_org_id()));

create policy demo_read on public.explanations
  for select to anon
  using (org_id = (select private.demo_org_id()));

-- The map is read through the same function a member's page uses, running as
-- the caller, so the policies above decide. anon's requests stop at 3 seconds
-- and a member's at 8: the same read gets the same time.
grant execute on function public.analysis_graph(uuid) to anon;
alter function public.analysis_graph(uuid) set statement_timeout = '8s';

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
