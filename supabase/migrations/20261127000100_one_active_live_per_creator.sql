-- A creator may have only one active live session.
-- Existing duplicate active sessions must be resolved before this migration runs.

do $$
begin
  if exists (
    select creator_id
    from public.live_sessions
    where status = 'live'
    group by creator_id
    having count(*) > 1
  ) then
    raise exception
      'Duplicate active live sessions exist. End the duplicate sessions before applying this migration.';
  end if;
end;
$$;

create unique index if not exists
  live_sessions_one_active_per_creator
on public.live_sessions (creator_id)
where status = 'live';
