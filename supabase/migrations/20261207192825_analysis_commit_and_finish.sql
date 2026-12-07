-- Which commit a run read, and when it ended.

alter table public.analyses
  add column commit_sha text check (commit_sha ~ '^[0-9a-f]{40}$'),
  add column finished_at timestamptz,
  -- The commit is known once the archive is fetched, so a run that got past
  -- fetching always has one.
  add constraint analyses_commit_after_fetch check (stage = 'fetch' or commit_sha is not null),
  -- A run has a finish time exactly when it is no longer running.
  add constraint analyses_finished_when_done check ((status = 'running') = (finished_at is null)),
  add constraint analyses_finished_after_start check (finished_at >= created_at);
