-- The agent's credential is for one run of an analysis, not whatever run is
-- there when it's used.
--
-- Analysing a repository again keeps the analysis's id and replaces its graph.
-- A credential that named only the id would carry on into the new graph, and
-- one answer could be put together from two commits. Now it stops working the
-- moment the analysis is started again.


-- Signing --------------------------------------------------------------------------

drop function public.mint_agent_credential(uuid);
drop function private.sign_agent_credential(uuid);

create function private.sign_agent_credential(analysis_id uuid, run_id uuid)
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
      'run', run_id,
      'org', org,
      'expires', pg_catalog.floor(extract(epoch from pg_catalog.clock_timestamp()))::bigint + 300
    )::text,
    'UTF8');
  return pg_catalog.encode(payload, 'hex') || '.'
    || pg_catalog.encode(extensions.hmac(payload, signing_key, 'sha256'), 'hex');
end;
$$;

revoke execute on function private.sign_agent_credential(uuid, uuid) from public;
grant execute on function private.sign_agent_credential(uuid, uuid) to authenticated;

-- The caller names the run it checked. Null when that run has been replaced
-- since, as when the caller can't see the analysis at all.
create function public.mint_agent_credential(p_analysis_id uuid, p_run_id uuid)
returns text
language sql
volatile
security invoker
set search_path = ''
as $$
  select private.sign_agent_credential(a.id, a.run_id)
  from public.analyses a
  where a.id = p_analysis_id and a.run_id = p_run_id
$$;

revoke execute on function public.mint_agent_credential(uuid, uuid) from public, anon;
grant execute on function public.mint_agent_credential(uuid, uuid) to authenticated;


-- Checking -------------------------------------------------------------------------
--
-- The run is checked here, once, so every policy that asks what the credential
-- says gets the same answer: a replaced run's says nothing. One signed before
-- this migration names no run, so it says nothing either.

create or replace function private.agent_claim()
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
  if not exists (
    select 1 from public.analyses a
    where a.id = (claim ->> 'analysis')::uuid and a.run_id = (claim ->> 'run')::uuid
  ) then
    return null;
  end if;
  return claim;
end;
$$;

notify pgrst, 'reload schema';
