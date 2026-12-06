-- DCDS per-room group reaction control.
-- Existing rooms retain reactions_enabled=true to preserve current behaviour.
alter table public.dcds_community_rooms
  add column if not exists reactions_enabled boolean not null default true;

drop policy if exists "Eligible members and DCDS admins react to visible room messages" on public.dcds_community_message_reactions;
create policy "Eligible members and DCDS admins react to visible room messages"
on public.dcds_community_message_reactions
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (
    select 1
    from public.dcds_community_messages m
    join public.dcds_community_rooms r on r.id = m.room_id
    where m.id = dcds_community_message_reactions.message_id
      and m.room_id = dcds_community_message_reactions.room_id
      and m.status = 'visible'
      and r.is_active
      and r.reactions_enabled = true
      and (
        (select public.is_dcds_admin())
        or (
          r.posting_mode = 'members'
          and (select private.dcds_community_has_current_rules())
          and exists (
            select 1
            from public.dcds_community_access a
            join public.dcds_community_memberships cm
              on cm.user_id = a.user_id
             and cm.room_id = r.id
             and cm.status = 'active'
            where a.user_id = (select auth.uid())
              and a.cohort = r.cohort
              and a.status = 'active'
          )
        )
      )
      and not exists (
        select 1 from public.dcds_community_blocks b
        where (b.blocker_user_id = (select auth.uid()) and b.blocked_user_id = m.author_id)
           or (b.blocker_user_id = m.author_id and b.blocked_user_id = (select auth.uid()))
      )
  )
);

comment on column public.dcds_community_rooms.reactions_enabled is
  'Per-room control for creating new message reactions. When false, existing reactions remain visible but new reactions are rejected by RLS.';
