-- DCDS Community Connect media policy: verified room members may upload safe media,
-- with binary content stored in private Cloudflare R2. Admin-only room mode stays enforced.

create or replace function public.dcds_community_can_upload_media(p_room_id uuid, p_media_kind text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed boolean := false;
begin
  if (select auth.uid()) is null then return false; end if;
  if p_media_kind not in ('voice','image','video','document') then return false; end if;
  if (select public.is_dcds_admin()) then
    return exists (select 1 from public.dcds_community_rooms r where r.id=p_room_id and r.is_active);
  end if;
  select exists (
    select 1
    from public.dcds_community_rooms r
    join public.dcds_community_access a on a.user_id=(select auth.uid()) and a.cohort=r.cohort and a.status='active'
    join public.dcds_community_memberships cm on cm.room_id=r.id and cm.user_id=(select auth.uid()) and cm.status='active'
    where r.id=p_room_id and r.is_active and r.posting_mode='members'
      and (select private.dcds_is_verified_ai_user())
      and (select private.dcds_community_has_current_rules())
  ) into allowed;
  return coalesce(allowed,false);
end;
$$;
revoke all on function public.dcds_community_can_upload_media(uuid,text) from public, anon;
grant execute on function public.dcds_community_can_upload_media(uuid,text) to authenticated;

alter table public.dcds_community_message_attachments
  drop constraint if exists dcds_community_message_attachments_file_type_check;
alter table public.dcds_community_message_attachments
  add constraint dcds_community_message_attachments_file_type_check check (
    (media_kind='voice' and content_type in ('audio/webm','audio/ogg','audio/mp4','audio/mpeg'))
    or (media_kind='image' and content_type in ('image/jpeg','image/png','image/webp'))
    or (media_kind='video' and content_type in ('video/mp4','video/webm'))
    or (media_kind='document' and content_type='application/pdf')
  );
alter table public.dcds_community_message_attachments
  drop constraint if exists dcds_community_message_attachments_file_name_check;
alter table public.dcds_community_message_attachments
  add constraint dcds_community_message_attachments_file_name_check check (length(file_name) between 1 and 180);

drop policy if exists "Only admins or eligible members attach permitted chat media" on public.dcds_community_message_attachments;
create policy "Only admins or eligible members attach permitted chat media"
on public.dcds_community_message_attachments for insert to authenticated
with check (
  uploader_id=(select auth.uid())
  and exists (
    select 1 from public.dcds_community_messages m
    where m.id=message_id and m.room_id=dcds_community_message_attachments.room_id
      and m.author_id=(select auth.uid()) and m.status in ('visible','pending')
      and public.dcds_community_can_upload_media(room_id,media_kind)
  )
);

create or replace function public.dcds_community_send_media_message(
  p_room_id uuid,p_body text,p_object_key text,p_media_kind text,p_file_name text,p_content_type text,p_file_size_bytes bigint
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare new_message_id uuid;
begin
  if p_media_kind not in ('voice','image','video','document') then raise exception 'Unsupported community media type.'; end if;
  if not public.dcds_community_can_upload_media(p_room_id,p_media_kind) then raise exception 'You cannot upload media to this group. The chat may be in admin-only mode.'; end if;
  if p_file_size_bytes is null or p_file_size_bytes<=0 or p_file_size_bytes>100000000 then raise exception 'Community media file size is outside the allowed range.'; end if;
  if length(coalesce(p_file_name,'')) not between 1 and 180 then raise exception 'The file name is invalid.'; end if;
  if not (
    (p_media_kind='voice' and p_content_type in ('audio/webm','audio/ogg','audio/mp4','audio/mpeg'))
    or (p_media_kind='image' and p_content_type in ('image/jpeg','image/png','image/webp'))
    or (p_media_kind='video' and p_content_type in ('video/mp4','video/webm'))
    or (p_media_kind='document' and p_content_type='application/pdf')
  ) then raise exception 'This file type is not permitted in DCDS group chat.'; end if;
  insert into public.dcds_community_messages(room_id,author_id,body)
  values (p_room_id,(select auth.uid()),coalesce(nullif(trim(p_body),''),case p_media_kind when 'voice' then '[Voice note]' else '[Media attachment]' end))
  returning id into new_message_id;
  insert into public.dcds_community_message_attachments(message_id,room_id,uploader_id,object_key,media_kind,file_name,content_type,file_size_bytes)
  values (new_message_id,p_room_id,(select auth.uid()),p_object_key,p_media_kind,p_file_name,p_content_type,p_file_size_bytes);
  return new_message_id;
end;
$$;
revoke all on function public.dcds_community_send_media_message(uuid,text,text,text,text,text,bigint) from public, anon;
grant execute on function public.dcds_community_send_media_message(uuid,text,text,text,text,text,bigint) to authenticated;
