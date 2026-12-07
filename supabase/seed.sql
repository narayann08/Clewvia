-- Demo analyses for the dashboard, because nothing creates a real one yet.
--
-- The organization ids are real organizations in the development Clerk
-- instance; on another instance, replace them with yours. Each one gets
-- differently named repositories so it is obvious whose rows are showing. The
-- repositories are invented, under the owner "seed", so none of them can be
-- mistaken for a real analysis of a real repository, and their commit hashes
-- are derived from their names rather than taken from anywhere.
--
-- Runs as the database owner (SQL editor), which row-level security does not
-- apply to. Safe to re-run: existing rows are left alone and nothing is added
-- twice.

begin;

insert into public.organizations (id)
values
  ('org_3N9rIudm1jk5iAaAXR6j1NII97a'),
  ('org_3N9q9j1ZbjDhlLfb9moYttL9wZI'),
  ('org_3N9tSjXwNBXXXcZTAnysuqErqdj')
on conflict (id) do nothing;

-- age is how long ago the run started; took is how long a finished run lasted,
-- null while it is still running.
with seeded (org_id, name, status, stage, error, age, took) as (
  values
    ('org_3N9rIudm1jk5iAaAXR6j1NII97a', 'alpha-storefront', 'complete', 'store', null, interval '2 days', interval '4 minutes'),
    ('org_3N9rIudm1jk5iAaAXR6j1NII97a', 'alpha-billing-api', 'running', 'parse', null, interval '3 minutes', null),
    ('org_3N9rIudm1jk5iAaAXR6j1NII97a', 'alpha-docs', 'failed', 'fetch', 'Repository archive download timed out.', interval '5 hours', interval '1 minute'),
    ('org_3N9q9j1ZbjDhlLfb9moYttL9wZI', 'beta-web', 'complete', 'store', null, interval '3 days', interval '6 minutes'),
    ('org_3N9q9j1ZbjDhlLfb9moYttL9wZI', 'beta-mobile', 'complete', 'store', null, interval '1 day', interval '3 minutes'),
    ('org_3N9q9j1ZbjDhlLfb9moYttL9wZI', 'beta-api', 'failed', 'fetch', 'GitHub returned 404: repository not found or not public.', interval '5 hours', interval '1 minute'),
    ('org_3N9q9j1ZbjDhlLfb9moYttL9wZI', 'beta-worker', 'running', 'parse', null, interval '4 minutes', null),
    ('org_3N9q9j1ZbjDhlLfb9moYttL9wZI', 'beta-admin', 'running', 'fetch', null, interval '1 minute', null),
    ('org_3N9tSjXwNBXXXcZTAnysuqErqdj', 'demo-dashboard', 'complete', 'store', null, interval '6 hours', interval '5 minutes'),
    ('org_3N9tSjXwNBXXXcZTAnysuqErqdj', 'demo-cli', 'running', 'select', null, interval '2 minutes', null)
),
project as (
  insert into public.projects (org_id, owner, name, created_at)
  select org_id, 'seed', name, now() - age from seeded
  on conflict (org_id, owner, name) do nothing
  returning id, org_id, name
)
insert into public.analyses (org_id, project_id, status, stage, error, commit_sha, created_at, finished_at)
select
  project.org_id,
  project.id,
  seeded.status::public.analysis_status,
  seeded.stage::public.analysis_stage,
  seeded.error,
  -- No commit until the archive is fetched.
  case when seeded.stage = 'fetch' then null
       else substr(md5(seeded.org_id || seeded.name) || md5(seeded.name), 1, 40) end,
  now() - seeded.age,
  now() - seeded.age + seeded.took
from project
join seeded using (org_id, name);

commit;
