-- Demo analyses for the dashboard, because nothing creates a real one yet.
--
-- The two organization ids are real organizations in the development Clerk
-- instance; on another instance, replace them with two of yours. Each one gets
-- differently named repositories so it is obvious whose rows are showing. The
-- repositories are invented, under the owner "seed", so none of them can be
-- mistaken for a real analysis of a real repository.
--
-- Runs as the database owner (SQL editor), which row-level security does not
-- apply to. Safe to re-run: existing rows are left alone and nothing is added
-- twice.

begin;

insert into public.organizations (id)
values
  ('org_3N9rIudm1jk5iAaAXR6j1NII97a'),
  ('org_3N9q9j1ZbjDhlLfb9moYttL9wZI')
on conflict (id) do nothing;

with seeded (org_id, name, status, stage, error, age) as (
  values
    ('org_3N9rIudm1jk5iAaAXR6j1NII97a', 'alpha-storefront', 'complete', 'store', null, interval '2 days'),
    ('org_3N9rIudm1jk5iAaAXR6j1NII97a', 'alpha-billing-api', 'running', 'parse', null, interval '3 minutes'),
    ('org_3N9rIudm1jk5iAaAXR6j1NII97a', 'alpha-docs', 'failed', 'fetch', 'GitHub returned 404: repository not found or not public.', interval '5 hours'),
    ('org_3N9q9j1ZbjDhlLfb9moYttL9wZI', 'beta-mobile', 'complete', 'store', null, interval '1 day'),
    ('org_3N9q9j1ZbjDhlLfb9moYttL9wZI', 'beta-admin', 'running', 'fetch', null, interval '1 minute')
),
project as (
  insert into public.projects (org_id, owner, name, created_at)
  select org_id, 'seed', name, now() - age from seeded
  on conflict (org_id, owner, name) do nothing
  returning id, org_id, name
)
insert into public.analyses (org_id, project_id, status, stage, error, created_at)
select
  project.org_id,
  project.id,
  seeded.status::public.analysis_status,
  seeded.stage::public.analysis_stage,
  seeded.error,
  now() - seeded.age
from project
join seeded using (org_id, name);

commit;
