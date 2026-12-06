-- Allow an authorised DCDS administrator to keep private starred messages
-- in a room within the administrator's own active approved cohort.
-- A star remains visible only to its owner.
drop policy if exists "Members manage their own starred community messages" on public.dcds_community_message_stars;
create policy "Members manage their own starred community messages"
on public.dcds_community_message_stars for all to authenticated
using (
  user_id = (select auth.uid())
  and exists (
    select 1
    from public.dcds_community_messages m
    join public.dcds_community_rooms r on r.id = m.room_id
    join public.dcds_community_access a
      on a.user_id = (select auth.uid()) and a.cohort = r.cohort and a.status = 'active'
    where m.id = message_id and m.status = 'visible' and r.is_active
      and (
        (select public.is_dcds_admin())
        or (
          exists (
            select 1 from public.dcds_community_memberships cm
            where cm.room_id = r.id and cm.user_id = (select auth.uid()) and cm.status = 'active'
          )
          and (select private.dcds_community_has_current_rules())
        )
      )
      and not exists (
        select 1 from public.dcds_community_blocks b
        where (b.blocker_user_id = (select auth.uid()) and b.blocked_user_id = m.author_id)
           or (b.blocker_user_id = m.author_id and b.blocked_user_id = (select auth.uid()))
      )
  )
)
with check (
  user_id = (select auth.uid())
  and exists (
    select 1
    from public.dcds_community_messages m
    join public.dcds_community_rooms r on r.id = m.room_id
    join public.dcds_community_access a
      on a.user_id = (select auth.uid()) and a.cohort = r.cohort and a.status = 'active'
    where m.id = message_id and m.room_id = dcds_community_message_stars.room_id
      and m.status = 'visible' and r.is_active
      and (
        (select public.is_dcds_admin())
        or (
          exists (
            select 1 from public.dcds_community_memberships cm
            where cm.room_id = r.id and cm.user_id = (select auth.uid()) and cm.status = 'active'
          )
          and (select private.dcds_community_has_current_rules())
        )
      )
      and not exists (
        select 1 from public.dcds_community_blocks b
        where (b.blocker_user_id = (select auth.uid()) and b.blocked_user_id = m.author_id)
           or (b.blocker_user_id = m.author_id and b.blocked_user_id = (select auth.uid()))
      )
  )
);
