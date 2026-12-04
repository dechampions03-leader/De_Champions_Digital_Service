-- Preserve an auditable pin/unpin history for DCDS Community Connect group messages.
alter table public.dcds_community_moderation_actions
  drop constraint if exists dcds_community_moderation_actions_action_check;
alter table public.dcds_community_moderation_actions
  add constraint dcds_community_moderation_actions_action_check
  check (action in (
    'publish','hide','remove','reject','verify','suspend','restore',
    'resolve_report','dismiss_report','note',
    'admin_post','close_room_posting','reopen_room_posting',
    'pin_message','unpin_message'
  ));

create or replace function private.dcds_community_audit_message_pin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_action text; v_author uuid; v_note text;
begin
  if not (select public.is_dcds_admin()) then return new; end if;
  if tg_op='INSERT' then
    v_action:='pin_message';
  elsif new.removed_at is not null and old.removed_at is distinct from new.removed_at then
    v_action:='unpin_message';
  elsif new.removed_at is null and (
    old.removed_at is not null or old.duration is distinct from new.duration
    or old.created_at is distinct from new.created_at
  ) then
    v_action:='pin_message';
  else
    return new;
  end if;
  select author_id into v_author from public.dcds_community_messages where id=new.message_id;
  v_note:=case when v_action='pin_message'
    then 'Group message pinned for '||new.duration||case when new.expires_at is null then ' (no expiry)' else ' until '||new.expires_at::text end
    else 'Group message pin removed' end;
  insert into public.dcds_community_moderation_actions(moderator_user_id,target_user_id,object_type,object_id,action,note)
  values ((select auth.uid()),v_author,'message',new.message_id,v_action,v_note);
  return new;
end;
$$;
drop trigger if exists dcds_community_audit_message_pin on public.dcds_community_message_pins;
create trigger dcds_community_audit_message_pin
after insert or update of duration,removed_at,created_at
on public.dcds_community_message_pins
for each row execute function private.dcds_community_audit_message_pin();
