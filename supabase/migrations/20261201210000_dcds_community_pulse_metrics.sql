-- DCDS Community Pulse
-- Exposes only a verified-member aggregate. No auth.users identity data is made public.

create table if not exists public.dcds_community_pulse_metrics (
  metric_key text primary key check (metric_key = 'verified_members'),
  metric_value bigint not null default 0 check (metric_value >= 0),
  updated_at timestamptz not null default now()
);

insert into public.dcds_community_pulse_metrics(metric_key, metric_value, updated_at)
select 'verified_members',
       count(*)::bigint,
       now()
from auth.users
where confirmed_at is not null
   or phone_confirmed_at is not null
on conflict (metric_key) do update
set metric_value = excluded.metric_value,
    updated_at = excluded.updated_at;

alter table public.dcds_community_pulse_metrics enable row level security;
grant select on public.dcds_community_pulse_metrics to anon, authenticated;
revoke insert, update, delete, truncate, references, trigger
  on public.dcds_community_pulse_metrics from anon, authenticated;

drop policy if exists "Public can read aggregate DCDS member count"
  on public.dcds_community_pulse_metrics;
create policy "Public can read aggregate DCDS member count"
  on public.dcds_community_pulse_metrics
  for select
  to anon, authenticated
  using (metric_key = 'verified_members');

create or replace function private.dcds_sync_verified_member_count()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_delta bigint := 0;
  v_old_verified boolean := false;
  v_new_verified boolean := false;
begin
  if tg_op = 'INSERT' then
    v_new_verified := new.confirmed_at is not null or new.phone_confirmed_at is not null;
    v_delta := case when v_new_verified then 1 else 0 end;
  elsif tg_op = 'DELETE' then
    v_old_verified := old.confirmed_at is not null or old.phone_confirmed_at is not null;
    v_delta := case when v_old_verified then -1 else 0 end;
  else
    v_old_verified := old.confirmed_at is not null or old.phone_confirmed_at is not null;
    v_new_verified := new.confirmed_at is not null or new.phone_confirmed_at is not null;
    v_delta := (case when v_new_verified then 1 else 0 end)
             - (case when v_old_verified then 1 else 0 end);
  end if;

  if v_delta <> 0 then
    update public.dcds_community_pulse_metrics
       set metric_value = greatest(0, metric_value + v_delta),
           updated_at = clock_timestamp()
     where metric_key = 'verified_members';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function private.dcds_sync_verified_member_count()
  from public, anon, authenticated;

drop trigger if exists dcds_sync_verified_member_count on auth.users;
create trigger dcds_sync_verified_member_count
after insert or delete or update of confirmed_at, phone_confirmed_at
on auth.users
for each row
execute function private.dcds_sync_verified_member_count();

comment on table public.dcds_community_pulse_metrics is
  'DCDS public Community Pulse aggregate only; contains no personal or account-level information.';
