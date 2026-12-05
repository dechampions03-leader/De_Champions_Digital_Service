-- DCDS Community Calls - speaking request tracking
alter table public.dcds_community_call_participants
  add column if not exists speaker_requested_at timestamptz;

create or replace function public.dcds_community_request_call_speaking(p_call_id uuid)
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

  if public.is_dcds_admin() then
    raise exception 'Administrators do not need to request speaking permission' using errcode = '42501';
  end if;

  select * into v_call
  from public.dcds_community_calls c
  where c.id = p_call_id and c.status = 'active';

  if not found then
    raise exception 'This call is no longer active' using errcode = 'P0002';
  end if;

  if v_call.speaking_mode = 'all' then
    raise exception 'Speaking has already been approved for all members' using errcode = 'P0001';
  end if;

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
    raise exception 'You are no longer eligible to request speaking access' using errcode = '42501';
  end if;

  update public.dcds_community_call_participants p
     set speaker_requested_at = now(),
         updated_at = now()
   where p.call_id = p_call_id
     and p.user_id = v_user_id
     and p.speaker_approved = false
  returning * into v_participant;

  if not found then
    raise exception 'Join the active call before requesting speaking permission' using errcode = 'P0002';
  end if;

  return v_participant;
end;
$$;

revoke all on function public.dcds_community_request_call_speaking(uuid) from public;
grant execute on function public.dcds_community_request_call_speaking(uuid) to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'dcds_community_call_participants'
  ) then
    alter publication supabase_realtime add table public.dcds_community_call_participants;
  end if;
end;
$$;
