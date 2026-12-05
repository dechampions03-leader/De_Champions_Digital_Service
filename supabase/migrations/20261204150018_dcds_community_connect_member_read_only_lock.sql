-- In admin-only mode a member can read existing messages, but cannot post or react.
drop policy if exists "Eligible members add their own group message reactions" on public.dcds_community_message_reactions;
create policy "Eligible members react only while room posting is open"
on public.dcds_community_message_reactions for insert to authenticated
with check (
  user_id=(select auth.uid())
  and exists (
    select 1
    from public.dcds_community_messages m
    join public.dcds_community_rooms r on r.id=m.room_id
    join public.dcds_community_access a on a.user_id=(select auth.uid()) and a.cohort=r.cohort and a.status='active'
    join public.dcds_community_memberships cm on cm.room_id=r.id and cm.user_id=(select auth.uid()) and cm.status='active'
    where m.id=dcds_community_message_reactions.message_id
      and m.status='visible' and r.is_active and r.posting_mode='members'
      and (select private.dcds_community_has_current_rules())
      and not exists (
        select 1 from public.dcds_community_blocks b
        where (b.blocker_user_id=(select auth.uid()) and b.blocked_user_id=m.author_id)
           or (b.blocker_user_id=m.author_id and b.blocked_user_id=(select auth.uid()))
      )
  )
);

drop policy if exists "Members remove their own group message reactions" on public.dcds_community_message_reactions;
create policy "Members change their own group message reactions only while room posting is open"
on public.dcds_community_message_reactions for delete to authenticated
using (
  (select public.is_dcds_admin())
  or (
    user_id=(select auth.uid())
    and exists (
      select 1 from public.dcds_community_messages m
      join public.dcds_community_rooms r on r.id=m.room_id
      where m.id=dcds_community_message_reactions.message_id
        and m.status='visible' and r.is_active and r.posting_mode='members'
    )
  )
);
