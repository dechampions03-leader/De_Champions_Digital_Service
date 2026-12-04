-- DCDS Community Calls - RealtimeKit
-- Development project migration. Keep call records scoped to the room's protected age cohort.

create table if not exists public.dcds_community_calls (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.dcds_community_rooms(id) on delete cascade,
  cohort text not null check (cohort in ('adult_18_plus','teen_13_17')),
  call_type text not null check (call_type in ('audio','video')),
  provider_meeting_id uuid not null unique,
  status text not null default 'active' check (status in ('active','ended')),
  speaking_mode text not null default 'approval' check (speaking_mode in ('approval','all')),
  created_by uuid not null references auth.users(id) on delete restrict,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint dcds_community_calls_end_state_check
    check ((status = 'active' and ended_at is null) or (status = 'ended' and ended_at is not null))
);

create unique index if not exists dcds_community_one_active_call_per_room
  on public.dcds_community_calls(room_id)
  where status = 'active';

create index if not exists dcds_community_calls_cohort_status_idx
  on public.dcds_community_calls(cohort, status, started_at desc);

create table if not exists public.dcds_community_call_participants (
  id uuid primary key default gen_random_uuid(),
  call_id uuid not null references public.dcds_community_calls(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider_participant_id uuid not null,
  preset_name text not null,
  speaker_approved boolean not null default false,
  joined_at timestamptz not null default now(),
  last_token_issued_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(call_id, user_id),
  unique(call_id, provider_participant_id)
);

create index if not exists dcds_community_call_participants_call_idx
  on public.dcds_community_call_participants(call_id, joined_at);

alter table public.dcds_community_calls enable row level security;
alter table public.dcds_community_call_participants enable row level security;

grant select, insert, update, delete on public.dcds_community_calls to authenticated;
grant select, insert, update, delete on public.dcds_community_call_participants to authenticated;

drop policy if exists "DCDS admins manage community calls" on public.dcds_community_calls;
create policy "DCDS admins manage community calls"
  on public.dcds_community_calls for all to authenticated
  using (public.is_dcds_admin())
  with check (public.is_dcds_admin());

drop policy if exists "Eligible cohort members view calls in their rooms" on public.dcds_community_calls;
create policy "Eligible cohort members view calls in their rooms"
  on public.dcds_community_calls for select to authenticated
  using (
    exists (
      select 1
      from public.dcds_community_rooms r
      join public.dcds_community_access a
        on a.user_id = auth.uid()
       and a.cohort = r.cohort
       and a.status = 'active'
      where r.id = dcds_community_calls.room_id
        and r.cohort = dcds_community_calls.cohort
        and r.is_active = true
    )
    and private.dcds_community_has_current_rules()
  );

drop policy if exists "Users view their own community call participant record" on public.dcds_community_call_participants;
create policy "Users view their own community call participant record"
  on public.dcds_community_call_participants for select to authenticated
  using (user_id = auth.uid() or public.is_dcds_admin());

drop policy if exists "Users register themselves for visible active calls" on public.dcds_community_call_participants;
create policy "Users register themselves for visible active calls"
  on public.dcds_community_call_participants for insert to authenticated
  with check (
    user_id = auth.uid()
    and speaker_approved = false
    and exists (
      select 1
      from public.dcds_community_calls c
      join public.dcds_community_rooms r on r.id = c.room_id
      join public.dcds_community_access a
        on a.user_id = auth.uid()
       and a.cohort = r.cohort
       and a.status = 'active'
      where c.id = dcds_community_call_participants.call_id
        and c.status = 'active'
        and r.is_active = true
        and r.cohort = c.cohort
    )
    and private.dcds_community_has_current_rules()
  );

drop policy if exists "DCDS admins manage community call participants" on public.dcds_community_call_participants;
create policy "DCDS admins manage community call participants"
  on public.dcds_community_call_participants for all to authenticated
  using (public.is_dcds_admin())
  with check (public.is_dcds_admin());

create or replace function public.dcds_community_register_call_participant(
  p_call_id uuid,
  p_provider_participant_id uuid,
  p_preset_name text
)
returns public.dcds_community_call_participants
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_call public.dcds_community_calls%rowtype;
  v_participant public.dcds_community_call_participants%rowtype;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into v_call
  from public.dcds_community_calls c
  where c.id = p_call_id and c.status = 'active';

  if not found then
    raise exception 'This call is no longer active' using errcode = 'P0002';
  end if;

  if not public.is_dcds_admin() then
    if not private.dcds_community_has_current_rules()
       or not exists (
         select 1
         from public.dcds_community_rooms r
         join public.dcds_community_access a
           on a.user_id = v_user_id
          and a.cohort = r.cohort
          and a.status = 'active'
         where r.id = v_call.room_id
           and r.is_active = true
           and r.cohort = v_call.cohort
       )
    then
      raise exception 'You are not eligible to join this group call' using errcode = '42501';
    end if;
  end if;

  insert into public.dcds_community_call_participants (
    call_id, user_id, provider_participant_id, preset_name, speaker_approved,
    joined_at, last_token_issued_at, updated_at
  )
  values (
    p_call_id, v_user_id, p_provider_participant_id, p_preset_name, false,
    now(), now(), now()
  )
  on conflict (call_id, user_id) do update
    set provider_participant_id = excluded.provider_participant_id,
        preset_name = excluded.preset_name,
        last_token_issued_at = now(),
        updated_at = now()
  returning * into v_participant;

  return v_participant;
end;
$$;

revoke all on function public.dcds_community_register_call_participant(uuid,uuid,text) from public;
grant execute on function public.dcds_community_register_call_participant(uuid,uuid,text) to authenticated;

create or replace function private.dcds_community_call_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists dcds_community_calls_touch_updated_at on public.dcds_community_calls;
create trigger dcds_community_calls_touch_updated_at
  before update on public.dcds_community_calls
  for each row execute function private.dcds_community_call_touch_updated_at();

drop trigger if exists dcds_community_call_participants_touch_updated_at on public.dcds_community_call_participants;
create trigger dcds_community_call_participants_touch_updated_at
  before update on public.dcds_community_call_participants
  for each row execute function private.dcds_community_call_touch_updated_at();

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'dcds_community_calls'
  ) then
    alter publication supabase_realtime add table public.dcds_community_calls;
  end if;
end;
$$;
