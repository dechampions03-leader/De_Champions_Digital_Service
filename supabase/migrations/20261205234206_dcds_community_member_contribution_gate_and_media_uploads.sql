-- DCDS Community: one room-level permission gate for student contributions.
-- When a room is in members mode, approved active members may send messages,
-- voice notes, images, videos, PDFs, Lounge posts, comments and reactions.
-- admin_only mode preserves read access but blocks new member contributions.
-- Existing age-cohort, membership, rules-acceptance and moderation safeguards remain.

create or replace function private.dcds_community_member_can_contribute(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.dcds_community_rooms r
    join public.dcds_community_access a
      on a.user_id = (select auth.uid())
     and a.cohort = r.cohort
     and a.status = 'active'
    join public.dcds_community_memberships m
      on m.room_id = r.id
     and m.user_id = (select auth.uid())
     and m.status = 'active'
    where r.id = p_room_id
      and r.is_active
      and r.posting_mode = 'members'
      and (select private.dcds_is_verified_ai_user())
      and (select private.dcds_community_has_current_rules())
  );
$function$;

revoke all on function private.dcds_community_member_can_contribute(uuid) from public, anon;
grant execute on function private.dcds_community_member_can_contribute(uuid) to authenticated;

-- The existing attachment metadata INSERT policy already calls this helper.
-- Broadening this decision allows members to upload all approved media types
-- while keeping the server-side room mode and membership checks authoritative.
create or replace function public.dcds_community_can_upload_media(p_room_id uuid, p_media_kind text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if (select auth.uid()) is null then
    return false;
  end if;

  if p_media_kind is null or p_media_kind not in ('voice','image','video','document') then
    return false;
  end if;

  if (select public.is_dcds_admin()) then
    return exists (
      select 1
      from public.dcds_community_rooms r
      where r.id = p_room_id and r.is_active
    );
  end if;

  return coalesce((select private.dcds_community_member_can_contribute(p_room_id)),false);
end;
$function$;

revoke all on function public.dcds_community_can_upload_media(uuid,text) from public, anon;
grant execute on function public.dcds_community_can_upload_media(uuid,text) to authenticated;

-- Student Lounge post creation follows the same room-level switch as chat.
drop policy if exists "Community members who accepted rules submit pending posts"
  on public.dcds_community_posts;

create policy "Community members submit pending posts while room posting is open"
on public.dcds_community_posts
for insert to authenticated
with check (
  author_id = (select auth.uid())
  and status = 'pending'
  and (select private.dcds_community_member_can_contribute(room_id))
  and (
    attachment_path is null
    or attachment_path like ((select auth.uid())::text || '/%')
  )
);

-- Replies/comments stop when the destination room is switched to admin-only.
drop policy if exists "Rule-accepted unblocked members reply to approved posts"
  on public.dcds_community_post_replies;

create policy "Members reply to approved posts while room posting is open"
on public.dcds_community_post_replies
for insert to authenticated
with check (
  author_id = (select auth.uid())
  and exists (
    select 1
    from public.dcds_community_posts p
    where p.id = dcds_community_post_replies.post_id
      and p.status = 'approved'
      and (select private.dcds_community_member_can_contribute(p.room_id))
      and not exists (
        select 1
        from public.dcds_community_blocks b
        where (b.blocker_user_id = (select auth.uid()) and b.blocked_user_id = p.author_id)
           or (b.blocker_user_id = p.author_id and b.blocked_user_id = (select auth.uid()))
      )
  )
);

-- New Lounge reactions are contributions too, so the room switch applies here.
drop policy if exists "Unblocked room members react to approved posts"
  on public.dcds_community_post_reactions;

create policy "Members react to approved posts while room posting is open"
on public.dcds_community_post_reactions
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (
    select 1
    from public.dcds_community_posts p
    where p.id = dcds_community_post_reactions.post_id
      and p.status = 'approved'
      and (select private.dcds_community_member_can_contribute(p.room_id))
      and not exists (
        select 1
        from public.dcds_community_blocks b
        where (b.blocker_user_id = (select auth.uid()) and b.blocked_user_id = p.author_id)
           or (b.blocker_user_id = p.author_id and b.blocked_user_id = (select auth.uid()))
      )
  )
);

comment on function private.dcds_community_member_can_contribute(uuid) is
  'True only for a signed-in verified DCDS account with active cohort access, active room membership, accepted current rules, and a room in members posting mode.';
comment on function public.dcds_community_can_upload_media(uuid,text) is
  'Allows authorised DCDS admins in active rooms and verified active members in members-mode rooms to upload voice, image, video or PDF media.';
comment on column public.dcds_community_rooms.posting_mode is
  'members: verified active room members may post and upload supported content; admin_only: students retain read access but cannot send group messages, media, Lounge posts, comments or reactions.';
