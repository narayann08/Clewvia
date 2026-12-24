-- Deleting an analysis.
--
-- A repository is deleted from its workspace by deleting its project: the
-- analysis, its graph and everyone's conversations about it go with it, by the
-- foreign keys. What a member already paid for in the day's allowance stays
-- counted, and explanations stay too: they're kept by what a file says, not by
-- which analysis it was in, so analysing the repository again reuses them.

-- Any member may, as any member may start one or run it again.
create policy org_delete on public.projects
  for delete to authenticated
  using (org_id = (select private.requesting_org_id()));

-- Said on the same two channels as progress, so a dashboard open somewhere
-- else drops the row and a page watching the run doesn't wait for it for ever.
-- It carries no status, so nothing can take it for a stage of a run.
create function private.publish_deletion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    pg_catalog.jsonb_build_object('deleted', true),
    'progress',
    private.analysis_topic(old.id),
    true
  );
  perform realtime.send(
    pg_catalog.jsonb_build_object('deleted', true, 'analysis', old.id),
    'progress',
    private.organization_topic(old.org_id),
    true
  );
  return null;
end;
$$;

revoke execute on function private.publish_deletion() from public, anon, authenticated;

create trigger publish_deletion
  after delete on public.analyses
  for each row execute function private.publish_deletion();
