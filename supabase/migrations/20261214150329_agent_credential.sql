-- What the agent may read, and for how long.
--
-- The agent answers questions about one analysis, with nobody signed in on its
-- side. It gets a credential that names that analysis and its organization and
-- runs out in minutes. The database signs it and the database checks it, so the
-- policies below decide what it reads, as they do for a person. The app only
-- carries it. No key exists outside the database that could write another.
--
-- A request carrying one arrives as anon, which can read nothing at all
-- without it.


-- The key --------------------------------------------------------------------------
--
-- Made here and never read out: only the two functions below use it. Replacing
-- the row ends every credential in use.

create table private.agent_signing_key (
  singleton boolean primary key default true check (singleton),
  key bytea not null default extensions.gen_random_bytes(32)
);
alter table private.agent_signing_key enable row level security;
revoke all on private.agent_signing_key from public, anon, authenticated, service_role;
insert into private.agent_signing_key default values;


-- Signing --------------------------------------------------------------------------
--
-- The organization comes from the caller's own token and not from an argument.
-- So whatever analysis is named here, the credential only ever matches rows
-- the caller could already read.

create function private.sign_agent_credential(analysis_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  org text := private.requesting_org_id();
  signing_key bytea;
  payload bytea;
begin
  if org is null then
    raise exception 'No organization on the caller''s token';
  end if;
  select k.key into strict signing_key from private.agent_signing_key k;
  payload := pg_catalog.convert_to(
    pg_catalog.jsonb_build_object(
      'analysis', analysis_id,
      'org', org,
      'expires', pg_catalog.floor(extract(epoch from pg_catalog.clock_timestamp()))::bigint + 300
    )::text,
    'UTF8');
  return pg_catalog.encode(payload, 'hex') || '.'
    || pg_catalog.encode(extensions.hmac(payload, signing_key, 'sha256'), 'hex');
end;
$$;

revoke execute on function private.sign_agent_credential(uuid) from public;
grant execute on function private.sign_agent_credential(uuid) to authenticated;

-- What the app calls. Runs as the caller, so the policy on analyses is what
-- says whether they may ask about this one. Null when they can't see it.
create function public.mint_agent_credential(p_analysis_id uuid)
returns text
language sql
volatile
security invoker
set search_path = ''
as $$
  select private.sign_agent_credential(a.id) from public.analyses a where a.id = p_analysis_id
$$;

revoke execute on function public.mint_agent_credential(uuid) from public, anon;
grant execute on function public.mint_agent_credential(uuid) to authenticated;


-- Checking -------------------------------------------------------------------------
--
-- What the request's credential says, or null when there isn't one, it wasn't
-- signed here or it has run out. Null equals nothing, so it matches no rows.
-- Policies call it as (select ...) so it runs once per query, not per row.

create function private.agent_claim()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  credential text := nullif(pg_catalog.current_setting('request.headers', true), '')::jsonb ->> 'x-agent-credential';
  signing_key bytea;
  payload bytea;
  claim jsonb;
begin
  if credential is null or credential !~ '^([0-9a-f]{2})+\.[0-9a-f]{64}$' then
    return null;
  end if;
  select k.key into strict signing_key from private.agent_signing_key k;
  payload := pg_catalog.decode(pg_catalog.split_part(credential, '.', 1), 'hex');
  if extensions.hmac(payload, signing_key, 'sha256')
    <> pg_catalog.decode(pg_catalog.split_part(credential, '.', 2), 'hex') then
    return null;
  end if;
  -- Signed here, so it's what the function above wrote.
  claim := pg_catalog.convert_from(payload, 'UTF8')::jsonb;
  if (claim ->> 'expires')::bigint <= extract(epoch from pg_catalog.clock_timestamp()) then
    return null;
  end if;
  return claim;
end;
$$;

revoke execute on function private.agent_claim() from public;
grant usage on schema private to anon;
grant execute on function private.agent_claim() to anon;


-- What it may read -----------------------------------------------------------------
--
-- The one analysis and its graph. Nothing else has a policy for anon: not the
-- project, not an explanation, not a cached label. And nothing here can write.

create policy agent_read on public.analyses
  for select to anon
  using (
    org_id = (select private.agent_claim() ->> 'org')
    and id = (select (private.agent_claim() ->> 'analysis')::uuid)
  );

create policy agent_read on public.files
  for select to anon
  using (
    org_id = (select private.agent_claim() ->> 'org')
    and analysis_id = (select (private.agent_claim() ->> 'analysis')::uuid)
  );

create policy agent_read on public.file_roles
  for select to anon
  using (
    org_id = (select private.agent_claim() ->> 'org')
    and analysis_id = (select (private.agent_claim() ->> 'analysis')::uuid)
  );

create policy agent_read on public.edges
  for select to anon
  using (
    org_id = (select private.agent_claim() ->> 'org')
    and analysis_id = (select (private.agent_claim() ->> 'analysis')::uuid)
  );

create policy agent_read on public.routes
  for select to anon
  using (
    org_id = (select private.agent_claim() ->> 'org')
    and analysis_id = (select (private.agent_claim() ->> 'analysis')::uuid)
  );

-- The graph is read through the function the page uses. anon's requests stop
-- at 3 seconds and a person's at 8: the same read gets the same time.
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
