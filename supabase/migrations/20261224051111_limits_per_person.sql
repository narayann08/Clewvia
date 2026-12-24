-- What the security review found in the limits.
--
-- The daily limits counted workspaces, and anybody can make five. Five full
-- ones reach the ceiling every workspace shares, so one person could end the
-- day for everybody. Each person now gets one workspace's worth, across all the
-- workspaces they're in. Reading a pull request is counted too: it costs no
-- model, but it spends the one GitHub token everybody's pull requests share.


-- The limits ------------------------------------------------------------------------

-- Each read is up to four requests to GitHub, which allows the token 5,000 an
-- hour. Every workspace together stays under a quarter of that, in a day.
alter table private.limits drop constraint limits_kind_check;
alter table private.limits add constraint limits_kind_check
  check (kind in ('analysis', 'explanation', 'question', 'pull_request'));
insert into private.limits (kind, per_workspace) values ('pull_request', 60);

-- How much each person used, per UTC day, whichever workspace it was in.
create table private.usage_by_person (
  user_id text not null,
  day date not null,
  kind text not null references private.limits (kind),
  used integer not null check (used >= 1),
  primary key (user_id, day, kind)
);
alter table private.usage_by_person enable row level security;
revoke all on private.usage_by_person from public, anon, authenticated, service_role;


-- Taking one --------------------------------------------------------------------------
--
-- As before, with the person counted beside the workspace. Who they are comes
-- from the token, never an argument. With nobody to count, it refuses: a limit
-- that can't be checked isn't skipped.

create or replace function private.take_allowance(p_org text, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (pg_catalog.now() at time zone 'utc')::date;
  resets timestamptz := (today + 1)::timestamp at time zone 'utc';
  person text := private.requesting_user_id();
  allowed integer;
  used_here integer;
  used_everywhere integer;
  used_by_them integer;
  scope text;
begin
  if p_org is null then
    raise exception 'There is no workspace to count this against.';
  end if;
  if person is null then
    raise exception 'There is nobody to count this against.';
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

  select coalesce(sum(u.used), 0)
  into used_by_them
  from private.usage_by_person u
  where u.user_id = person and u.day = today and u.kind = p_kind;

  scope := case
    when used_here >= allowed then 'workspace'
    when used_by_them >= allowed then 'person'
    when used_everywhere >= allowed * 5 then 'everyone'
  end;
  if scope is not null then
    raise exception using
      errcode = 'CW429',
      message = pg_catalog.format('Today''s %s allowance is used up (%s).', p_kind, scope),
      detail = pg_catalog.jsonb_build_object(
        'kind', p_kind,
        'scope', scope,
        'limit', case scope when 'everyone' then allowed * 5 else allowed end,
        'resets_at', resets)::text;
  end if;

  insert into private.usage as u (org_id, day, kind, used)
  values (p_org, today, p_kind, 1)
  on conflict (org_id, day, kind) do update set used = u.used + 1;

  insert into private.usage_by_person as u (user_id, day, kind, used)
  values (person, today, p_kind, 1)
  on conflict (user_id, day, kind) do update set used = u.used + 1;
end;
$$;

create or replace function public.take_allowance(p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_kind not in ('explanation', 'question', 'pull_request') then
    raise exception 'Analyses are counted when they start, not asked for.';
  end if;
  perform private.take_allowance(private.requesting_org_id(), p_kind);
end;
$$;


-- Running an analysis again -------------------------------------------------------------
--
-- The policy says what an analysis set back to the start looks like, but not
-- which columns may change on the way there: a member could move one to another
-- project or rewrite its dates. Now only what a restart sets can be written.
-- started_at is still set, by the stamp_run_times trigger, which needs no grant.

revoke update on public.analyses from anon, authenticated;
grant update (
  run_id, status, stage, error, message, commit_sha, finished_at,
  adapter, coverage, not_extracted, format_version, labelling
) on public.analyses to authenticated;

-- Set back under the run id it already had, it isn't counted and no run
-- follows, so it would say it's running for good. A policy can't compare the
-- row before with the row after; this can. The run itself writes with the
-- server's key, under its own id, and isn't stopped here.
create function private.restart_is_a_new_run()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' and new.run_id is not distinct from old.run_id then
    raise exception 'Running an analysis again needs a new run id.';
  end if;
  return new;
end;
$$;

create trigger restart_is_a_new_run
  before update on public.analyses
  for each row execute function private.restart_is_a_new_run();

notify pgrst, 'reload schema';
