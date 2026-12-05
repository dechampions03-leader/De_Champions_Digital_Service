-- Enforce the DCDS voice-note size limit at the database boundary too.
-- The browser recorder has a matching 15 MiB local limit; this closes API bypasses.

create or replace function public.dcds_community_send_media_message(
  p_room_id uuid,p_body text,p_object_key text,p_media_kind text,p_file_name text,p_content_type text,p_file_size_bytes bigint
)
returns uuid
language plpgsql
security invoker
set search_path=''
as $$
declare new_message_id uuid; message_body text;
begin
  if p_media_kind not in ('voice','image','video','document') then raise exception 'Unsupported community media type.'; end if;
  if not public.dcds_community_can_upload_media(p_room_id,p_media_kind) then
    raise exception 'You cannot upload media to this group. The chat may be in admin-only mode.';
  end if;
  if p_file_size_bytes is null or p_file_size_bytes<=0 or p_file_size_bytes>100000000 then
    raise exception 'Community media file size is outside the allowed range.';
  end if;
  if p_media_kind='voice' and p_file_size_bytes>15728640 then
    raise exception 'Voice notes must be 15 MiB or smaller.';
  end if;
  if length(coalesce(p_file_name,'')) not between 1 and 180 then raise exception 'The file name is invalid.'; end if;
  if not (
    (p_media_kind='voice' and p_content_type in ('audio/webm','audio/ogg','audio/mp4','audio/mpeg'))
    or (p_media_kind='image' and p_content_type in ('image/jpeg','image/png','image/webp'))
    or (p_media_kind='video' and p_content_type in ('video/mp4','video/webm'))
    or (p_media_kind='document' and p_content_type='application/pdf')
  ) then raise exception 'This file type is not permitted in DCDS group chat.'; end if;

  message_body:=nullif(trim(p_body),'');
  if message_body is null then
    if p_media_kind='voice' then
      message_body:='[Voice note · '||substr(replace(gen_random_uuid()::text,'-',''),1,8)||']';
    else
      message_body:='[Media attachment]';
    end if;
  end if;

  insert into public.dcds_community_messages(room_id,author_id,body)
  values(p_room_id,(select auth.uid()),message_body)
  returning id into new_message_id;

  insert into public.dcds_community_message_attachments(
    message_id,room_id,uploader_id,object_key,media_kind,file_name,content_type,file_size_bytes
  ) values (
    new_message_id,p_room_id,(select auth.uid()),p_object_key,p_media_kind,p_file_name,p_content_type,p_file_size_bytes
  );
  return new_message_id;
end;
$$;
revoke all on function public.dcds_community_send_media_message(uuid,text,text,text,text,text,bigint) from public,anon;
grant execute on function public.dcds_community_send_media_message(uuid,text,text,text,text,text,bigint) to authenticated;
