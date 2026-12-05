create or replace function private.dcds_community_permanently_delete_message(p_message_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_message public.dcds_community_messages%rowtype;
  v_is_admin boolean := coalesce(public.is_dcds_admin(), false);
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into v_message
  from public.dcds_community_messages m
  where m.id = p_message_id
    and m.status in ('pending','visible','hidden','removed')
  for update;

  if not found then
    raise exception 'This message is no longer available.' using errcode = 'P0002';
  end if;

  if not v_is_admin and v_message.author_id <> v_user_id then
    raise exception 'You can permanently delete only your own messages.' using errcode = '42501';
  end if;

  -- Permanent deletion of messages with private attachments is restricted to
  -- DCDS admins. The Development private-media Worker captures and removes
  -- the exact R2 object keys as part of its authenticated admin cleanup route.
  if not v_is_admin and exists (
    select 1
    from public.dcds_community_message_attachments a
    where a.message_id = p_message_id
  ) then
    raise exception 'Messages with private attachments can only be permanently deleted by a DCDS administrator.' using errcode = '42501';
  end if;

  if not v_is_admin and not exists (
    select 1
    from public.dcds_community_rooms r
    join public.dcds_community_access a
      on a.user_id = v_user_id and a.cohort = r.cohort and a.status = 'active'
    join public.dcds_community_memberships cm
      on cm.room_id = r.id and cm.user_id = v_user_id and cm.status = 'active'
    where r.id = v_message.room_id and r.is_active
      and r.posting_mode = 'members'
      and (select private.dcds_is_verified_ai_user())
      and (select private.dcds_community_has_current_rules())
  ) then
    raise exception 'You are not currently allowed to delete messages in this group.' using errcode = '42501';
  end if;

  delete from public.dcds_community_messages
  where id = p_message_id;

  return p_message_id;
end;
$$;

revoke all on function private.dcds_community_permanently_delete_message(uuid) from public, anon;
