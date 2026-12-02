-- DCDS member milestones scale from hundreds through billions and higher.
-- The database records each milestone once, at the actual verified-account threshold crossing.
-- Only the aggregate threshold and reached timestamp are stored; no member identity is exposed.

create table if not exists public.dcds_community_milestone_events (
  target_members bigint primary key check (target_members > 0),
  reached_at timestamptz not null default clock_timestamp()
);

alter table public.dcds_community_milestone_events enable row level security;
grant select on public.dcds_community_milestone_events to anon, authenticated;
revoke insert, update, delete, truncate, references, trigger
  on public.dcds_community_milestone_events from anon, authenticated;

drop policy if exists "Public can read DCDS milestone history"
  on public.dcds_community_milestone_events;
create policy "Public can read DCDS milestone history"
  on public.dcds_community_milestone_events
  for select to anon, authenticated
  using (target_members > 0);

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
  v_old_total bigint := 0;
  v_new_total bigint := null;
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
     where metric_key = 'verified_members'
     returning metric_value into v_new_total;

    if v_new_total is not null then
      v_old_total := greatest(0, v_new_total - v_delta);

      -- Generate 10K, 50K, 100K, 500K, 1M, 5M, 10M, 50M,
      -- 100M, 500M, 1B, 5B, 10B and continue by powers of ten.
      -- Values are BIGINT-safe and therefore cover well beyond billions.
      if v_delta > 0 then
        with milestone_targets as (
          select 100::bigint as target_members
          union all select 1000::bigint
          union all
          select power(10::numeric, exponent)::bigint
          from generate_series(4,18) as powers(exponent)
          union all
          select (5 * power(10::numeric, exponent))::bigint
          from generate_series(4,18) as powers(exponent)
        )
        insert into public.dcds_community_milestone_events(target_members)
        select distinct target_members
        from milestone_targets
        where target_members > v_old_total
          and target_members <= v_new_total
        on conflict (target_members) do nothing;
      end if;
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function private.dcds_sync_verified_member_count()
  from public, anon, authenticated;

comment on table public.dcds_community_milestone_events is
  'Public-safe DCDS milestone history. Each row records only a verified-account threshold and the time it was crossed.';
