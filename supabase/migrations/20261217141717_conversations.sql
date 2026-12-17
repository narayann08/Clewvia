-- Ask runs inside the app now, as the person asking. Its lookups read the
-- analysis through their own session, so the policies that already decide what
-- they see decide what the agent sees. The signed credential, and everything
-- that let a request with nobody signed in read an analysis, goes.
--
-- Conversations move here from the agent's server: one per analysis and
-- person, readable by that person in that workspace only.


-- The agent's credential, removed ----------------------------------------------------

drop policy agent_read on public.analyses;
drop policy agent_read on public.files;
drop policy agent_read on public.file_roles;
drop policy agent_read on public.edges;
drop policy agent_read on public.routes;
drop policy agent_read on public.projects;

drop function public.mint_agent_credential(uuid, uuid);
drop function private.sign_agent_credential(uuid, uuid);
drop function private.agent_claim();
drop table private.agent_signing_key;

revoke execute on function public.analysis_graph(uuid) from anon;
revoke usage on schema private from anon;
-- Set to match a person's limit while anon called it too. A person's own limit applies again.
alter function public.analysis_graph(uuid) reset statement_timeout;


-- The person on the token ----------------------------------------------------------
--
-- Clerk's session token names its user in sub. Null without one, which matches
-- no rows.

create function private.requesting_user_id()
returns text
language sql
stable
set search_path = ''
as $$
  select auth.jwt() ->> 'sub'
$$;

grant execute on function private.requesting_user_id() to authenticated;


-- Conversations --------------------------------------------------------------------
--
-- One per analysis and person. run_id is the run it was about: analysing the
-- repository again starts a new run, and the app treats a conversation about an
-- older one as no conversation, because its answers were about another map.
-- turns holds what the panel shows and what the model is given back, and only
-- the app reads it.

create table public.conversations (
  org_id text not null references public.organizations (id) on delete cascade,
  analysis_id uuid not null,
  user_id text not null check (user_id like 'user\_%'),
  run_id uuid not null,
  turns jsonb not null check (pg_catalog.jsonb_typeof(turns) = 'array'),
  updated_at timestamptz not null default now(),
  primary key (org_id, analysis_id, user_id),
  foreign key (org_id, analysis_id) references public.analyses (org_id, id) on delete cascade
);

-- The person who asked, in the workspace it was asked in. Nobody else, not even
-- another member of that workspace. The member writes it themselves, so the
-- same rule covers every way of touching it.
create policy own_conversation on public.conversations
  for all to authenticated
  using (
    org_id = (select private.requesting_org_id())
    and user_id = (select private.requesting_user_id())
  )
  with check (
    org_id = (select private.requesting_org_id())
    and user_id = (select private.requesting_user_id())
  );

grant select, insert, update, delete on public.conversations to authenticated;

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
