-- Ask can look up what a pull request touches, which means asking GitHub
-- about the analysis's repository. So the agent's credential may now read
-- that one project's row: its owner and name. No other project, and still
-- nothing it can write.

create policy agent_read on public.projects
  for select to anon
  using (
    org_id = (select private.agent_claim() ->> 'org')
    and id = (
      select a.project_id
      from public.analyses a
      where a.id = (select (private.agent_claim() ->> 'analysis')::uuid)
    )
  );

notify pgrst, 'reload schema';
