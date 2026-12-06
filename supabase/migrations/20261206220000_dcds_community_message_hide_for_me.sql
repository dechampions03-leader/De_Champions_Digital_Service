-- Per-account message hiding for DCDS Community.
-- Students can permanently remove a message from their own chat view without
-- deleting the shared message or any attachment for the rest of the group.

create table if not exists public.dcds_community_message_hides (
  user_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid not null references public.dcds_community_messages(id) on delete cascade,
  hidden_at timestamptz not null default now(),
  constraint dcds_community_message_hides_pkey primary key (user_id, message_id)
);

create index if not exists dcds_community_message_hides_message_idx
  on public.dcds_community_message_hides(message_id);

alter table public.dcds_community_message_hides enable row level security;

revoke all on table public.dcds_community_message_hides from anon, authenticated;
grant select, insert on table public.dcds_community_message_hides to authenticated;

drop policy if exists "Members read their own hidden community messages"
  on public.dcds_community_message_hides;
create policy "Members read their own hidden community messages"
  on public.dcds_community_message_hides
  for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Members hide messages in their active community rooms"
  on public.dcds_community_message_hides;
create policy "Members hide messages in their active community rooms"
  on public.dcds_community_message_hides
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.dcds_community_messages m
      join public.dcds_community_memberships cm
        on cm.room_id = m.room_id
      where m.id = message_id
        and m.status = 'visible'
        and cm.user_id = (select auth.uid())
        and cm.status = 'active'
    )
  );

comment on table public.dcds_community_message_hides is
  'Per-account DCDS chat hides. A hidden message remains in the shared room for every other member.';
