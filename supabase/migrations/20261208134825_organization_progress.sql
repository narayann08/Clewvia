-- The dashboard's channel.
--
-- An analysis's own channel can only be joined once the analysis exists, so a
-- dashboard that joined one channel per row would never hear about a run
-- started after it loaded, in another tab or by someone else. Every run's
-- progress also goes to its organization's channel, organization:<id>, with
-- the analysis it belongs to. Joining it is a policy, like the other.

create function private.organization_topic(org_id text)
returns text
language sql
immutable
set search_path = ''
as $$
  select 'organization:' || org_id
$$;

grant execute on function private.organization_topic(text) to authenticated;

-- No organization on the token means a null topic, which matches nothing.
create policy organization_progress_read on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and (select realtime.topic()) = private.organization_topic((select private.requesting_org_id()))
  );

-- The same stage and message to both channels. The organization's says which
-- analysis it is about, and nothing more.
create or replace function private.publish_progress()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  progress jsonb := pg_catalog.jsonb_build_object(
    'status', new.status,
    'stage', new.stage,
    'message', case when new.status = 'failed' then new.error else new.message end
  );
begin
  perform realtime.send(progress, 'progress', private.analysis_topic(new.id), true);
  perform realtime.send(
    progress || pg_catalog.jsonb_build_object('analysis', new.id),
    'progress',
    private.organization_topic(new.org_id),
    true
  );
  return null;
end;
$$;
