alter table public.dcds_community_messages
  add column if not exists reply_to_message_id uuid
    references public.dcds_community_messages(id) on delete set null,
  add column if not exists edited_at timestamptz;

create index if not exists dcds_community_messages_reply_to_idx
  on public.dcds_community_messages(reply_to_message_id)
  where reply_to_message_id is not null;

create or replace function private.dcds_community_message_reply_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  parent_room uuid;
  parent_author uuid;
  parent_status text;
begin
  if new.reply_to_message_id is null then
    return new;
  end if;

  if new.reply_to_message_id = new.id then
    raise exception 'A message cannot reply to itself.';
  end if;

  select m.room_id, m.author_id, m.status
    into parent_room, parent_author, parent_status
  from public.dcds_community_messages m
  where m.id = new.reply_to_message_id;

  if not found or parent_room is distinct from new.room_id or parent_status <> 'visible' then
    raise exception 'The message you are replying to is unavailable in this group.';
  end if;

  if exists (
    select 1
    from public.dcds_community_blocks b
    where (b.blocker_user_id = new.author_id and b.blocked_user_id = parent_author)
       or (b.blocker_user_id = parent_author and b.blocked_user_id = new.author_id)
  ) then
    raise exception 'This reply is unavailable because of a community block.';
  end if;

  return new;
end;
$$;

drop trigger if exists dcds_community_message_reply_guard
  on public.dcds_community_messages;
create trigger dcds_community_message_reply_guard
before insert or update of reply_to_message_id, room_id
on public.dcds_community_messages
for each row execute function private.dcds_community_message_reply_guard();

create or replace function public.dcds_community_edit_message(
  p_message_id uuid,
  p_body text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_message public.dcds_community_messages%rowtype;
  v_body text := trim(coalesce(p_body, ''));
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if char_length(v_body) < 1 or char_length(v_body) > 2000 then
    raise exception 'Messages must contain between 1 and 2,000 characters.';
  end if;

  if v_body ~* '(https?://|www\.|t\.me/|wa\.me/|bit\.ly/|tinyurl\.com)' then
    raise exception 'External links are not permitted in community chat.';
  end if;

  select * into v_message
  from public.dcds_community_messages m
  where m.id = p_message_id
    and m.author_id = v_user_id
    and m.status in ('pending', 'visible')
  for update;

  if not found then
    raise exception 'Only your own pending or published messages can be edited.';
  end if;

  if v_message.created_at < now() - interval '15 minutes' then
    raise exception 'Messages can only be edited for 15 minutes after sending.';
  end if;

  if exists (
    select 1 from public.dcds_community_message_attachments a
    where a.message_id = p_message_id
  ) then
    raise exception 'Voice notes and file attachments cannot be edited.';
  end if;

  if not public.is_dcds_admin() and not exists (
    select 1
    from public.dcds_community_rooms r
    join public.dcds_community_access a
      on a.user_id = v_user_id and a.cohort = r.cohort and a.status = 'active'
    join public.dcds_community_memberships cm
      on cm.room_id = r.id and cm.user_id = v_user_id and cm.status = 'active'
    where r.id = v_message.room_id
      and r.is_active
      and r.posting_mode = 'members'
      and (select private.dcds_is_verified_ai_user())
      and (select private.dcds_community_has_current_rules())
  ) then
    raise exception 'You are not currently allowed to edit messages in this group.' using errcode = '42501';
  end if;

  update public.dcds_community_messages
     set body = v_body,
         edited_at = now()
   where id = p_message_id
     and author_id = v_user_id;

  return p_message_id;
end;
$$;

revoke all on function public.dcds_community_edit_message(uuid, text) from public, anon;
grant execute on function public.dcds_community_edit_message(uuid, text) to authenticated;

create or replace function public.dcds_community_delete_message(p_message_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_message public.dcds_community_messages%rowtype;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into v_message
  from public.dcds_community_messages m
  where m.id = p_message_id
    and m.author_id = v_user_id
    and m.status in ('pending', 'visible')
  for update;

  if not found then
    raise exception 'Only your own pending or published messages can be deleted.';
  end if;

  if v_message.created_at < now() - interval '15 minutes' then
    raise exception 'Messages can only be deleted for 15 minutes after sending.';
  end if;

  if exists (
    select 1 from public.dcds_community_message_attachments a
    where a.message_id = p_message_id
  ) then
    raise exception 'Messages containing voice notes or files cannot be deleted from this control.';
  end if;

  if not public.is_dcds_admin() and not exists (
    select 1
    from public.dcds_community_rooms r
    join public.dcds_community_access a
      on a.user_id = v_user_id and a.cohort = r.cohort and a.status = 'active'
    join public.dcds_community_memberships cm
      on cm.room_id = r.id and cm.user_id = v_user_id and cm.status = 'active'
    where r.id = v_message.room_id
      and r.is_active
      and r.posting_mode = 'members'
      and (select private.dcds_is_verified_ai_user())
      and (select private.dcds_community_has_current_rules())
  ) then
    raise exception 'You are not currently allowed to delete messages in this group.' using errcode = '42501';
  end if;

  update public.dcds_community_messages
     set status = 'removed',
         body = '[Message deleted]'
   where id = p_message_id
     and author_id = v_user_id;

  return p_message_id;
end;
$$;

revoke all on function public.dcds_community_delete_message(uuid) from public, anon;
grant execute on function public.dcds_community_delete_message(uuid) to authenticated;

comment on column public.dcds_community_messages.reply_to_message_id is
  'Optional same-room parent message for a threaded group-chat reply. Parent must be visible and not blocked.';
comment on column public.dcds_community_messages.edited_at is
  'Set only when the author edits a text-only message through the guarded 15-minute edit function.';
