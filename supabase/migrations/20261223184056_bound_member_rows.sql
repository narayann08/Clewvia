-- Bounding what a member can store.
--
-- Two tables take rows from a member's own token: projects, and their
-- conversations. The app writes both sparingly, but the token works without the
-- app, and nothing here said how much is too much: one signed-up person could
-- fill the database, which stops it for everybody.


-- Projects ----------------------------------------------------------------------------

-- GitHub's own limits on a name.
alter table public.projects
  add constraint projects_name_length
  check (pg_catalog.char_length(owner) <= 39 and pg_catalog.char_length(name) <= 100);

-- Far past what anyone has analysed: at ten new ones a day, fifty days of
-- nothing else. The lock is the workspace's, so two inserts at once can't both
-- count themselves the last that fits.
create function private.limit_projects()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('projects:' || new.org_id));
  if (select count(*) from public.projects p where p.org_id = new.org_id) > 500 then
    raise exception 'This workspace has 500 repositories, which is the most it can keep. Delete one to add another.';
  end if;
  return null;
end;
$$;

revoke execute on function private.limit_projects() from public, anon, authenticated;

-- After, not before: an upsert that finds the row already there inserts
-- nothing, and must still work in a workspace that's full.
create trigger limit_projects
  after insert on public.projects
  for each row execute function private.limit_projects();


-- Conversations -------------------------------------------------------------------------

-- There's one row for each person and map, and the app keeps about 40,000
-- characters of the model's side in it, so this is hundreds of questions.
alter table public.conversations
  add constraint conversations_turns_size
  check (pg_catalog.octet_length(turns::text) <= 2000000);
