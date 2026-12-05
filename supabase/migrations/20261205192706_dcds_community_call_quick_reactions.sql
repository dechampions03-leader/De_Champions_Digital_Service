-- DCDS Community Calls: live participant quick reactions.
-- Development-first migration. Each authorised call participant may have one current signal.
create table if not exists public.dcds_community_call_reactions (
  call_id uuid not null references public.dcds_community_calls(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reaction_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (call_id, user_id),
  constraint dcds_community_call_reactions_code_check
    check (
      reaction_code is null
      or reaction_code = any (array['speak','question','love','laugh','agree']::text[])
    )
);

comment on table public.dcds_community_call_reactions is
  'One live quick-response signal per authorised participant in a DCDS community call.';

create index if not exists dcds_community_call_reactions_call_updated_idx
  on public.dcds_community_call_reactions(call_id, updated_at desc);

alter table public.dcds_community_call_reactions enable row level security;
grant select, insert, update on public.dcds_community_call_reactions to authenticated;

drop policy if exists "Call participants view reactions in their call"
  on public.dcds_community_call_reactions;
create policy "Call participants view reactions in their call"
  on public.dcds_community_call_reactions
  for select to authenticated
  using (
    (select public.is_dcds_admin())
    or exists (
      select 1
      from public.dcds_community_call_participants p
      where p.call_id = dcds_community_call_reactions.call_id
        and p.user_id = (select auth.uid())
    )
  );

drop policy if exists "Call participants insert their own reaction"
  on public.dcds_community_call_reactions;
create policy "Call participants insert their own reaction"
  on public.dcds_community_call_reactions
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and reaction_code is not null
    and exists (
      select 1
      from public.dcds_community_calls c
      join public.dcds_community_call_participants p
        on p.call_id = c.id
       and p.user_id = (select auth.uid())
      where c.id = dcds_community_call_reactions.call_id
        and c.status = 'active'
    )
  );

drop policy if exists "Call participants update their own reaction"
  on public.dcds_community_call_reactions;
create policy "Call participants update their own reaction"
  on public.dcds_community_call_reactions
  for update to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.dcds_community_calls c
      join public.dcds_community_call_participants p
        on p.call_id = c.id
       and p.user_id = (select auth.uid())
      where c.id = dcds_community_call_reactions.call_id
        and c.status = 'active'
    )
  )
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.dcds_community_calls c
      join public.dcds_community_call_participants p
        on p.call_id = c.id
       and p.user_id = (select auth.uid())
      where c.id = dcds_community_call_reactions.call_id
        and c.status = 'active'
    )
  );

drop trigger if exists dcds_community_call_reactions_touch_updated_at
  on public.dcds_community_call_reactions;
create trigger dcds_community_call_reactions_touch_updated_at
  before update on public.dcds_community_call_reactions
  for each row execute function private.dcds_community_call_touch_updated_at();

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'dcds_community_call_reactions'
  ) then
    alter publication supabase_realtime
      add table public.dcds_community_call_reactions;
  end if;
end;
$$;
