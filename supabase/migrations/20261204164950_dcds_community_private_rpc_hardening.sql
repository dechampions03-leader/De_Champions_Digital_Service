-- Keep privileged DCDS Community operations in the private schema.
-- Exposed public RPCs are SECURITY INVOKER wrappers, executable only by authenticated users.

create or replace function private.dcds_community_register_call_participant(p_call_id uuid,p_provider_participant_id uuid,p_preset_name text)
returns public.dcds_community_call_participants
language plpgsql security definer set search_path = ''
as $$
declare v_user_id uuid := auth.uid(); v_call public.dcds_community_calls%rowtype; v_participant public.dcds_community_call_participants%rowtype; v_speaker_approved boolean := false;
begin
  if v_user_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  select * into v_call from public.dcds_community_calls c where c.id=p_call_id and c.status='active';
  if not found then raise exception 'This call is no longer active' using errcode = 'P0002'; end if;
  if not public.is_dcds_admin() then
    if not private.dcds_community_has_current_rules() or not exists (
      select 1 from public.dcds_community_rooms r
      join public.dcds_community_access a on a.user_id=v_user_id and a.cohort=r.cohort and a.status='active'
      where r.id=v_call.room_id and r.is_active=true and r.cohort=v_call.cohort
    ) then raise exception 'You are not eligible to join this group call' using errcode = '42501'; end if;
  end if;
  v_speaker_approved := public.is_dcds_admin() or v_call.speaking_mode='all';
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

create or replace function public.dcds_community_register_call_participant(p_call_id uuid,p_provider_participant_id uuid,p_preset_name text)
returns public.dcds_community_call_participants language sql security invoker set search_path=''
as $$ select private.dcds_community_register_call_participant(p_call_id,p_provider_participant_id,p_preset_name); $$;
revoke all on function public.dcds_community_register_call_participant(uuid,uuid,text) from public,anon;
grant execute on function public.dcds_community_register_call_participant(uuid,uuid,text) to authenticated;

create or replace function private.dcds_community_request_call_speaking(p_call_id uuid)
returns public.dcds_community_call_participants
language plpgsql security definer set search_path=''
as $$
declare v_user_id uuid:=auth.uid(); v_call public.dcds_community_calls%rowtype; v_participant public.dcds_community_call_participants%rowtype;
begin
  if v_user_id is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if public.is_dcds_admin() then raise exception 'Administrators do not need to request speaking permission' using errcode='42501'; end if;
  select * into v_call from public.dcds_community_calls c where c.id=p_call_id and c.status='active';
  if not found then raise exception 'This call is no longer active' using errcode='P0002'; end if;
  if v_call.speaking_mode='all' then raise exception 'Speaking has already been approved for all members' using errcode='P0001'; end if;
  if not private.dcds_community_has_current_rules() or not exists(
    select 1 from public.dcds_community_rooms r
    join public.dcds_community_access a on a.user_id=v_user_id and a.cohort=r.cohort and a.status='active'
    where r.id=v_call.room_id and r.is_active=true and r.cohort=v_call.cohort
  ) then raise exception 'You are no longer eligible to request speaking access' using errcode='42501'; end if;
  update public.dcds_community_call_participants p set speaker_requested_at=now(),updated_at=now()
  where p.call_id=p_call_id and p.user_id=v_user_id and p.speaker_approved=false returning * into v_participant;
  if not found then raise exception 'Join the active call before requesting speaking permission' using errcode='P0002'; end if;
  return v_participant;
end;
$$;
revoke all on function private.dcds_community_request_call_speaking(uuid) from public,anon;
grant execute on function private.dcds_community_request_call_speaking(uuid) to authenticated;

create or replace function public.dcds_community_request_call_speaking(p_call_id uuid)
returns public.dcds_community_call_participants language sql security invoker set search_path=''
as $$ select private.dcds_community_request_call_speaking(p_call_id); $$;
revoke all on function public.dcds_community_request_call_speaking(uuid) from public,anon;
grant execute on function public.dcds_community_request_call_speaking(uuid) to authenticated;

create or replace function private.dcds_community_edit_message(p_message_id uuid,p_body text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user_id uuid:=auth.uid(); v_message public.dcds_community_messages%rowtype; v_body text:=trim(coalesce(p_body,''));
begin
  if v_user_id is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if char_length(v_body)<1 or char_length(v_body)>2000 then raise exception 'Messages must contain between 1 and 2,000 characters.'; end if;
  if v_body ~* '(https?://|www\\.|t\\.me/|wa\\.me/|bit\\.ly/|tinyurl\\.com)' then raise exception 'External links are not permitted in community chat.'; end if;
  select * into v_message from public.dcds_community_messages m
  where m.id=p_message_id and m.author_id=v_user_id and m.status in ('pending','visible') for update;
  if not found then raise exception 'Only your own pending or published messages can be edited.'; end if;
  if v_message.created_at<now()-interval '15 minutes' then raise exception 'Messages can only be edited for 15 minutes after sending.'; end if;
  if exists(select 1 from public.dcds_community_message_attachments a where a.message_id=p_message_id) then raise exception 'Voice notes and file attachments cannot be edited.'; end if;
  if not public.is_dcds_admin() and not exists(
    select 1 from public.dcds_community_rooms r
    join public.dcds_community_access a on a.user_id=v_user_id and a.cohort=r.cohort and a.status='active'
    join public.dcds_community_memberships cm on cm.room_id=r.id and cm.user_id=v_user_id and cm.status='active'
    where r.id=v_message.room_id and r.is_active and r.posting_mode='members'
      and (select private.dcds_is_verified_ai_user()) and (select private.dcds_community_has_current_rules())
  ) then raise exception 'You are not currently allowed to edit messages in this group.' using errcode='42501'; end if;
  update public.dcds_community_messages set body=v_body,edited_at=now() where id=p_message_id and author_id=v_user_id;
  return p_message_id;
end;
$$;
revoke all on function private.dcds_community_edit_message(uuid,text) from public,anon;
grant execute on function private.dcds_community_edit_message(uuid,text) to authenticated;
create or replace function public.dcds_community_edit_message(p_message_id uuid,p_body text)
returns uuid language sql security invoker set search_path=''
as $$ select private.dcds_community_edit_message(p_message_id,p_body); $$;
revoke all on function public.dcds_community_edit_message(uuid,text) from public,anon;
grant execute on function public.dcds_community_edit_message(uuid,text) to authenticated;

create or replace function private.dcds_community_delete_message(p_message_id uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user_id uuid:=auth.uid(); v_message public.dcds_community_messages%rowtype;
begin
  if v_user_id is null then raise exception 'Authentication required' using errcode='28000'; end if;
  select * into v_message from public.dcds_community_messages m
  where m.id=p_message_id and m.author_id=v_user_id and m.status in ('pending','visible') for update;
  if not found then raise exception 'Only your own pending or published messages can be deleted.'; end if;
  if v_message.created_at<now()-interval '15 minutes' then raise exception 'Messages can only be deleted for 15 minutes after sending.'; end if;
  if exists(select 1 from public.dcds_community_message_attachments a where a.message_id=p_message_id) then
    raise exception 'Messages containing voice notes or files cannot be deleted from this control.';
  end if;
  if not public.is_dcds_admin() and not exists(
    select 1 from public.dcds_community_rooms r
    join public.dcds_community_access a on a.user_id=v_user_id and a.cohort=r.cohort and a.status='active'
    join public.dcds_community_memberships cm on cm.room_id=r.id and cm.user_id=v_user_id and cm.status='active'
    where r.id=v_message.room_id and r.is_active and r.posting_mode='members'
      and (select private.dcds_is_verified_ai_user()) and (select private.dcds_community_has_current_rules())
  ) then raise exception 'You are not currently allowed to delete messages in this group.' using errcode='42501'; end if;
  update public.dcds_community_messages set status='removed',body='[Message deleted]' where id=p_message_id and author_id=v_user_id;
  return p_message_id;
end;
$$;
revoke all on function private.dcds_community_delete_message(uuid) from public,anon;
grant execute on function private.dcds_community_delete_message(uuid) to authenticated;
create or replace function public.dcds_community_delete_message(p_message_id uuid)
returns uuid language sql security invoker set search_path=''
as $$ select private.dcds_community_delete_message(p_message_id); $$;
revoke all on function public.dcds_community_delete_message(uuid) from public,anon;
grant execute on function public.dcds_community_delete_message(uuid) to authenticated;
