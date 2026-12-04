-- DCDS Community Connect: room posting controls, message reactions, pins and private R2 media metadata.
-- Binary files stay in Cloudflare R2. Supabase stores only message and object metadata.

alter table public.dcds_community_rooms
  add column if not exists posting_mode text not null default 'members';

alter table public.dcds_community_rooms
  drop constraint if exists dcds_community_rooms_posting_mode_check;

alter table public.dcds_community_rooms
  add constraint dcds_community_rooms_posting_mode_check
  check (posting_mode in ('members', 'admin_only'));

create table if not exists public.dcds_community_message_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.dcds_community_messages(id) on delete cascade,
  room_id uuid not null references public.dcds_community_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji text not null check (emoji in ('👍','❤️','😂','👏','🙏','🎉','💡','🔥')),
  created_at timestamptz not null default now(),
  unique (message_id, user_id, emoji)
);

create index if not exists dcds_community_message_reactions_message_idx
  on public.dcds_community_message_reactions(message_id);

alter table public.dcds_community_message_reactions enable row level security;

revoke all on public.dcds_community_message_reactions from anon;
grant select, insert, delete on public.dcds_community_message_reactions to authenticated;

drop policy if exists "Eligible cohort members view group message reactions" on public.dcds_community_message_reactions;
create policy "Eligible cohort members view group message reactions"
on public.dcds_community_message_reactions for select to authenticated
using (
  (select public.is_dcds_admin())
  or exists (
    select 1
    from public.dcds_community_messages m
    join public.dcds_community_rooms r on r.id = m.room_id
    join public.dcds_community_access a on a.user_id = (select auth.uid()) and a.cohort = r.cohort and a.status = 'active'
    join public.dcds_community_memberships cm on cm.room_id = r.id and cm.user_id = (select auth.uid()) and cm.status = 'active'
    where m.id = message_id and m.room_id = public.dcds_community_message_reactions.room_id and m.status = 'visible'
      and (select private.dcds_community_has_current_rules())
      and not exists (
        select 1 from public.dcds_community_blocks b
        where (b.blocker_user_id = (select auth.uid()) and b.blocked_user_id = m.author_id)
           or (b.blocker_user_id = m.author_id and b.blocked_user_id = (select auth.uid()))
      )
  )
);

drop policy if exists "Eligible members add their own group message reactions" on public.dcds_community_message_reactions;
create policy "Eligible members add their own group message reactions"
on public.dcds_community_message_reactions for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (
    select 1
    from public.dcds_community_messages m
    join public.dcds_community_rooms r on r.id = m.room_id
    join public.dcds_community_access a on a.user_id = (select auth.uid()) and a.cohort = r.cohort and a.status = 'active'
    join public.dcds_community_memberships cm on cm.room_id = r.id and cm.user_id = (select auth.uid()) and cm.status = 'active'
    where m.id = message_id and m.room_id = public.dcds_community_message_reactions.room_id and m.status = 'visible' and r.is_active
      and (select private.dcds_community_has_current_rules())
      and not exists (
        select 1 from public.dcds_community_blocks b
        where (b.blocker_user_id = (select auth.uid()) and b.blocked_user_id = m.author_id)
           or (b.blocker_user_id = m.author_id and b.blocked_user_id = (select auth.uid()))
      )
  )
);

drop policy if exists "Members remove their own group message reactions" on public.dcds_community_message_reactions;
create policy "Members remove their own group message reactions"
on public.dcds_community_message_reactions for delete to authenticated
using (user_id = (select auth.uid()) or (select public.is_dcds_admin()));

create table if not exists public.dcds_community_message_pins (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null unique references public.dcds_community_messages(id) on delete cascade,
  room_id uuid not null references public.dcds_community_rooms(id) on delete cascade,
  pinned_by uuid not null references auth.users(id),
  duration text not null check (duration in ('24h','48h','7d','forever')),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  removed_at timestamptz
);

create index if not exists dcds_community_message_pins_room_expiry_idx
  on public.dcds_community_message_pins(room_id, expires_at)
  where removed_at is null;

alter table public.dcds_community_message_pins enable row level security;
revoke all on public.dcds_community_message_pins from anon;
grant select, insert, update, delete on public.dcds_community_message_pins to authenticated;

create or replace function private.dcds_set_community_message_pin_expiry()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not (select public.is_dcds_admin()) then
    raise exception 'Only an authorised DCDS administrator can pin group messages.';
  end if;
  new.pinned_by := coalesce(new.pinned_by, (select auth.uid()));
  new.expires_at := case new.duration
    when '24h' then now() + interval '24 hours'
    when '48h' then now() + interval '48 hours'
    when '7d' then now() + interval '7 days'
    when 'forever' then null
    else null
  end;
  return new;
end;
$$;

drop trigger if exists dcds_community_message_pin_expiry on public.dcds_community_message_pins;
create trigger dcds_community_message_pin_expiry
before insert or update of duration on public.dcds_community_message_pins
for each row execute function private.dcds_set_community_message_pin_expiry();

drop policy if exists "Eligible cohort members view active group message pins" on public.dcds_community_message_pins;
create policy "Eligible cohort members view active group message pins"
on public.dcds_community_message_pins for select to authenticated
using (
  (select public.is_dcds_admin())
  or (
    removed_at is null
    and (expires_at is null or expires_at > now())
    and exists (
      select 1
      from public.dcds_community_rooms r
      join public.dcds_community_access a on a.user_id = (select auth.uid()) and a.cohort = r.cohort and a.status = 'active'
      join public.dcds_community_memberships cm on cm.room_id = r.id and cm.user_id = (select auth.uid()) and cm.status = 'active'
      where r.id = room_id and r.is_active and (select private.dcds_community_has_current_rules())
    )
  )
);

drop policy if exists "DCDS admins manage group message pins" on public.dcds_community_message_pins;
create policy "DCDS admins manage group message pins"
on public.dcds_community_message_pins for all to authenticated
using ((select public.is_dcds_admin()))
with check (
  (select public.is_dcds_admin())
  and exists (
    select 1 from public.dcds_community_messages m
    where m.id = message_id and m.room_id = public.dcds_community_message_reactions.room_id and m.status = 'visible'
  )
);

create table if not exists public.dcds_community_message_attachments (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.dcds_community_messages(id) on delete cascade,
  room_id uuid not null references public.dcds_community_rooms(id) on delete cascade,
  uploader_id uuid not null references auth.users(id) on delete cascade,
  object_key text not null unique,
  media_kind text not null check (media_kind in ('voice','image','video','document')),
  file_name text not null,
  content_type text not null,
  file_size_bytes bigint not null check (file_size_bytes > 0 and file_size_bytes <= 100000000),
  created_at timestamptz not null default now()
);

create index if not exists dcds_community_message_attachments_message_idx
  on public.dcds_community_message_attachments(message_id);

create index if not exists dcds_community_message_attachments_room_idx
  on public.dcds_community_message_attachments(room_id);

alter table public.dcds_community_message_attachments enable row level security;
revoke all on public.dcds_community_message_attachments from anon;
grant select, insert, delete on public.dcds_community_message_attachments to authenticated;

drop policy if exists "Eligible room members view message attachments" on public.dcds_community_message_attachments;
create policy "Eligible room members view message attachments"
on public.dcds_community_message_attachments for select to authenticated
using (
  (select public.is_dcds_admin())
  or uploader_id = (select auth.uid())
  or exists (
    select 1
    from public.dcds_community_messages m
    join public.dcds_community_rooms r on r.id = m.room_id
    join public.dcds_community_access a on a.user_id = (select auth.uid()) and a.cohort = r.cohort and a.status = 'active'
    join public.dcds_community_memberships cm on cm.room_id = r.id and cm.user_id = (select auth.uid()) and cm.status = 'active'
    where m.id = message_id and m.room_id = public.dcds_community_message_reactions.room_id and m.status = 'visible'
      and (select private.dcds_community_has_current_rules())
      and not exists (
        select 1 from public.dcds_community_blocks b
        where (b.blocker_user_id = (select auth.uid()) and b.blocked_user_id = m.author_id)
           or (b.blocker_user_id = m.author_id and b.blocked_user_id = (select auth.uid()))
      )
  )
);

drop policy if exists "Only admins or eligible members attach permitted chat media" on public.dcds_community_message_attachments;
create policy "Only admins or eligible members attach permitted chat media"
on public.dcds_community_message_attachments for insert to authenticated
with check (
  uploader_id = (select auth.uid())
  and exists (
    select 1
    from public.dcds_community_messages m
    join public.dcds_community_rooms r on r.id = m.room_id
    where m.id = message_id and m.room_id = public.dcds_community_message_attachments.room_id and m.author_id = (select auth.uid())
      and r.is_active
      and (
        (select public.is_dcds_admin())
        or (
          media_kind = 'voice'
          and r.posting_mode = 'members'
          and m.status in ('visible','pending')
          and (select private.dcds_is_verified_ai_user())
          and (select private.dcds_community_has_current_rules())
          and exists (
            select 1 from public.dcds_community_access a
            where a.user_id = (select auth.uid()) and a.cohort = r.cohort and a.status = 'active'
          )
          and exists (
            select 1 from public.dcds_community_memberships cm
            where cm.room_id = r.id and cm.user_id = (select auth.uid()) and cm.status = 'active'
          )
        )
      )
  )
);

drop policy if exists "DCDS admins remove message attachments" on public.dcds_community_message_attachments;
create policy "DCDS admins remove message attachments"
on public.dcds_community_message_attachments for delete to authenticated
using ((select public.is_dcds_admin()));

create or replace function public.dcds_community_can_upload_media(p_room_id uuid, p_media_kind text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  allowed boolean := false;
begin
  if (select auth.uid()) is null then
    return false;
  end if;
  if p_media_kind not in ('voice','image','video','document') then
    return false;
  end if;
  if (select public.is_dcds_admin()) then
    return exists (
      select 1 from public.dcds_community_rooms r
      where r.id = p_room_id and r.is_active
    );
  end if;
  if p_media_kind <> 'voice' then
    return false;
  end if;
  select exists (
    select 1
    from public.dcds_community_rooms r
    join public.dcds_community_access a on a.user_id = (select auth.uid()) and a.cohort = r.cohort and a.status = 'active'
    join public.dcds_community_memberships cm on cm.room_id = r.id and cm.user_id = (select auth.uid()) and cm.status = 'active'
    where r.id = p_room_id
      and r.is_active
      and r.posting_mode = 'members'
      and (select private.dcds_is_verified_ai_user())
      and (select private.dcds_community_has_current_rules())
  ) into allowed;
  return coalesce(allowed,false);
end;
$$;

revoke all on function public.dcds_community_can_upload_media(uuid,text) from public, anon;
grant execute on function public.dcds_community_can_upload_media(uuid,text) to authenticated;

create or replace function public.dcds_community_send_media_message(
  p_room_id uuid,
  p_body text,
  p_object_key text,
  p_media_kind text,
  p_file_name text,
  p_content_type text,
  p_file_size_bytes bigint
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  new_message_id uuid;
begin
  if p_media_kind not in ('voice','image','video','document') then
    raise exception 'Unsupported community media type.';
  end if;
  if p_file_size_bytes is null or p_file_size_bytes <= 0 or p_file_size_bytes > 100000000 then
    raise exception 'Community media file size is outside the allowed range.';
  end if;
  insert into public.dcds_community_messages(room_id, author_id, body)
  values (p_room_id, (select auth.uid()), coalesce(nullif(trim(p_body),''), case p_media_kind when 'voice' then '[Voice note]' else '[Media attachment]' end))
  returning id into new_message_id;

  insert into public.dcds_community_message_attachments(
    message_id, room_id, uploader_id, object_key, media_kind, file_name, content_type, file_size_bytes
  ) values (
    new_message_id, p_room_id, (select auth.uid()), p_object_key, p_media_kind, p_file_name, p_content_type, p_file_size_bytes
  );
  return new_message_id;
end;
$$;

revoke all on function public.dcds_community_send_media_message(uuid,text,text,text,text,text,bigint) from public, anon;
grant execute on function public.dcds_community_send_media_message(uuid,text,text,text,text,text,bigint) to authenticated;

-- Replace only the group-chat INSERT policy; retain age review, active membership and rule acceptance.
do $$
declare p record;
begin
  for p in
    select policyname from pg_policies
    where schemaname='public' and tablename='dcds_community_messages' and cmd='INSERT'
  loop
    execute format('drop policy %I on public.dcds_community_messages', p.policyname);
  end loop;
end;
$$;

create policy "Room members and DCDS admins send messages while posting is open"
on public.dcds_community_messages for insert to authenticated
with check (
  author_id = (select auth.uid())
  and (
    (select public.is_dcds_admin())
    or (
      (select private.dcds_is_verified_ai_user())
      and (select private.dcds_community_has_current_rules())
      and exists (
        select 1 from public.dcds_community_memberships cm
        where cm.room_id = dcds_community_messages.room_id
          and cm.user_id = (select auth.uid())
          and cm.status = 'active'
      )
      and exists (
        select 1 from public.dcds_community_rooms r
        where r.id = dcds_community_messages.room_id
          and r.is_active and r.posting_mode = 'members'
      )
    )
  )
);

create or replace function private.dcds_community_message_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  room_cohort text;
  room_posting_mode text;
  recent_count integer;
begin
  select cohort, posting_mode into room_cohort, room_posting_mode
  from public.dcds_community_rooms
  where id = new.room_id and is_active;

  if not found then
    raise exception 'This community room is unavailable.';
  end if;

  if (select public.is_dcds_admin()) then
    new.status := 'visible';
    return new;
  end if;

  if coalesce(room_posting_mode,'members') <> 'members' then
    raise exception 'This group is in admin-only announcement mode. Members can read and react, but only DCDS administrators can post.';
  end if;

  if room_cohort = 'teen_13_17' then
    new.status := 'pending';
  else
    new.status := 'visible';
  end if;

  select count(*)::integer into recent_count
  from public.dcds_community_messages
  where author_id = (select auth.uid())
    and created_at > now() - interval '60 seconds';

  if recent_count >= 8 then
    raise exception 'Community message limit reached. Please wait before posting again.';
  end if;

  if exists (
    select 1 from public.dcds_community_messages m
    where m.author_id = (select auth.uid())
      and m.body = new.body
      and m.created_at > now() - interval '10 minutes'
  ) then
    raise exception 'You have already sent this message. Please do not repeat it.';
  end if;

  return new;
end;
$$;

comment on column public.dcds_community_rooms.posting_mode is
  'members: active room members may post; admin_only: only authorised DCDS admins may post while members retain read access.';
comment on table public.dcds_community_message_attachments is
  'Metadata for private DCDS group-chat media. Binary files are stored only in Cloudflare R2, never Supabase Storage.';
comment on table public.dcds_community_message_reactions is
  'Emoji reactions on visible DCDS group-chat messages, restricted to eligible members of the same age cohort.';
