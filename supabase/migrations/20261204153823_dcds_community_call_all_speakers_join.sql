-- DCDS Community Calls: persist the effective speaking policy for late joiners.
-- If the admin has opened speaking to all members, users joining afterwards must
-- be reflected as approved in the DCDS roster as well as receive the speaker preset.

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
  v_speaker_approved boolean := false;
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

  -- Admin callers are always approved; members are approved only when the
  -- call is in all-speakers mode or an admin has individually approved them.
  v_speaker_approved := public.is_dcds_admin() or v_call.speaking_mode = 'all';

  insert into public.dcds_community_call_participants (
    call_id, user_id, provider_participant_id, preset_name, speaker_approved,
    joined_at, last_token_issued_at, updated_at
  )
  values (
    p_call_id, v_user_id, p_provider_participant_id, p_preset_name, v_speaker_approved,
    now(), now(), now()
  )
  on conflict (call_id, user_id) do update
    set provider_participant_id = excluded.provider_participant_id,
        preset_name = excluded.preset_name,
        speaker_approved = (
          public.is_dcds_admin()
          or v_call.speaking_mode = 'all'
          or public.dcds_community_call_participants.speaker_approved
        ),
        last_token_issued_at = now(),
        updated_at = now()
  returning * into v_participant;

  return v_participant;
end;
$$;

revoke all on function public.dcds_community_register_call_participant(uuid,uuid,text) from public;
grant execute on function public.dcds_community_register_call_participant(uuid,uuid,text) to authenticated;
