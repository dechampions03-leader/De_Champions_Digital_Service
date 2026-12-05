-- Group-call records, tokens and speaker actions require active membership in that exact room.
drop policy if exists "Eligible cohort members view calls in their rooms" on public.dcds_community_calls;
create policy "Active room members view their group call history"
on public.dcds_community_calls for select to authenticated
using (
 exists (
  select 1 from public.dcds_community_rooms r
  join public.dcds_community_access a on a.user_id=(select auth.uid()) and a.cohort=r.cohort and a.status='active'
  join public.dcds_community_memberships cm on cm.room_id=r.id and cm.user_id=(select auth.uid()) and cm.status='active'
  where r.id=dcds_community_calls.room_id and r.cohort=dcds_community_calls.cohort and r.is_active=true
 )
 and (select private.dcds_community_has_current_rules())
);

drop policy if exists "Users register themselves for visible active calls" on public.dcds_community_call_participants;
create policy "Active room members register for visible active calls"
on public.dcds_community_call_participants for insert to authenticated
with check (
 user_id=(select auth.uid()) and speaker_approved=false
 and exists (
  select 1 from public.dcds_community_calls c
  join public.dcds_community_rooms r on r.id=c.room_id
  join public.dcds_community_access a on a.user_id=(select auth.uid()) and a.cohort=r.cohort and a.status='active'
  join public.dcds_community_memberships cm on cm.room_id=r.id and cm.user_id=(select auth.uid()) and cm.status='active'
  where c.id=dcds_community_call_participants.call_id and c.status='active' and r.is_active=true and r.cohort=c.cohort
 )
 and (select private.dcds_community_has_current_rules())
);

create or replace function private.dcds_community_register_call_participant(p_call_id uuid,p_provider_participant_id uuid,p_preset_name text)
returns public.dcds_community_call_participants
language plpgsql security definer set search_path=''
as $$
declare
 v_user_id uuid:=auth.uid();
 v_call public.dcds_community_calls%rowtype;
 v_participant public.dcds_community_call_participants%rowtype;
 v_speaker_approved boolean:=false;
begin
 if v_user_id is null then raise exception 'Authentication required' using errcode='28000'; end if;
 select * into v_call from public.dcds_community_calls c where c.id=p_call_id and c.status='active';
 if not found then raise exception 'This call is no longer active' using errcode='P0002'; end if;
 if not public.is_dcds_admin() then
  if not private.dcds_community_has_current_rules() or not exists(
   select 1 from public.dcds_community_rooms r
   join public.dcds_community_access a on a.user_id=v_user_id and a.cohort=r.cohort and a.status='active'
   join public.dcds_community_memberships cm on cm.room_id=r.id and cm.user_id=v_user_id and cm.status='active'
   where r.id=v_call.room_id and r.is_active=true and r.cohort=v_call.cohort
  ) then raise exception 'You are not eligible to join this group call' using errcode='42501'; end if;
 end if;
 v_speaker_approved:=public.is_dcds_admin() or v_call.speaking_mode='all';
 insert into public.dcds_community_call_participants(call_id,user_id,provider_participant_id,preset_name,speaker_approved,joined_at,last_token_issued_at,updated_at)
 values(p_call_id,v_user_id,p_provider_participant_id,p_preset_name,v_speaker_approved,now(),now(),now())
 on conflict(call_id,user_id) do update
  set provider_participant_id=excluded.provider_participant_id,
      preset_name=excluded.preset_name,
      speaker_approved=(public.is_dcds_admin() or v_call.speaking_mode='all' or public.dcds_community_call_participants.speaker_approved),
      last_token_issued_at=now(),updated_at=now()
 returning * into v_participant;
 return v_participant;
end;
$$;
revoke all on function private.dcds_community_register_call_participant(uuid,uuid,text) from public,anon;
grant execute on function private.dcds_community_register_call_participant(uuid,uuid,text) to authenticated;

create or replace function private.dcds_community_request_call_speaking(p_call_id uuid)
returns public.dcds_community_call_participants
language plpgsql security definer set search_path=''
as $$
declare
 v_user_id uuid:=auth.uid();
 v_call public.dcds_community_calls%rowtype;
 v_participant public.dcds_community_call_participants%rowtype;
begin
 if v_user_id is null then raise exception 'Authentication required' using errcode='28000'; end if;
 if public.is_dcds_admin() then raise exception 'Administrators do not need to request speaking permission' using errcode='42501'; end if;
 select * into v_call from public.dcds_community_calls c where c.id=p_call_id and c.status='active';
 if not found then raise exception 'This call is no longer active' using errcode='P0002'; end if;
 if v_call.speaking_mode='all' then raise exception 'Speaking has already been approved for all members' using errcode='P0001'; end if;
 if not private.dcds_community_has_current_rules() or not exists(
  select 1 from public.dcds_community_rooms r
  join public.dcds_community_access a on a.user_id=v_user_id and a.cohort=r.cohort and a.status='active'
  join public.dcds_community_memberships cm on cm.room_id=r.id and cm.user_id=v_user_id and cm.status='active'
  where r.id=v_call.room_id and r.is_active=true and r.cohort=v_call.cohort
 ) then raise exception 'You are no longer eligible to request speaking access' using errcode='42501'; end if;
 update public.dcds_community_call_participants p
 set speaker_requested_at=now(),updated_at=now()
 where p.call_id=p_call_id and p.user_id=v_user_id and p.speaker_approved=false
 returning * into v_participant;
 if not found then raise exception 'Join the active call before requesting speaking permission' using errcode='P0002'; end if;
 return v_participant;
end;
$$;
revoke all on function private.dcds_community_request_call_speaking(uuid) from public,anon;
grant execute on function private.dcds_community_request_call_speaking(uuid) to authenticated;
