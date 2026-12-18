-- A limit of 2048 MiB or more overflows integer during conversion to bytes.
-- Replace the function in place so the existing media trigger stays attached.
create or replace function public.check_media_storage_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit_mb bigint;
  v_total_bytes bigint;
begin
  select coalesce(max(pl.storage_mb), 100) into v_limit_mb
  from public.projects p
  join public.teams t on t.id = p.team_id
  join public.plans pl on pl.id = t.plan_id
  where p.id = new.project_id;

  select coalesce(sum(size_bytes), 0) into v_total_bytes
  from public.media
  where project_id = new.project_id and deleted_at is null;

  if v_total_bytes + coalesce(new.size_bytes, 0) > v_limit_mb * 1024 * 1024 then
    raise exception 'LIMIT_STORAGE_REACHED';
  end if;

  return new;
end;
$$;
