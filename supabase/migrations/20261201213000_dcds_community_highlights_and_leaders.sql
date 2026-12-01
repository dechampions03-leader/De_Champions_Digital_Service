-- DCDS Community Highlights, approved achievements, and cohort-bound leader appointments.
-- Leadership titles are recognition only; they do not grant moderation or administrator privileges.

create table if not exists public.dcds_community_leader_appointments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  cohort text not null check (cohort in ('teen_13_17','adult_18_plus')),
  role_label text not null check (role_label in (
    'Community Leader',
    'Community Ambassador',
    'Study Group Leader',
    'Project Mentor'
  )),
  status text not null default 'active' check (status in ('active','ended')),
  appointed_by uuid not null references auth.users(id) on delete restrict,
  appointed_at timestamptz not null default now(),
  ended_at timestamptz,
  check ((status = 'active' and ended_at is null) or (status = 'ended' and ended_at is not null))
);

create unique index if not exists dcds_community_one_active_leader_role
  on public.dcds_community_leader_appointments(user_id, cohort, role_label)
  where status = 'active';

create index if not exists dcds_community_active_leaders_cohort
  on public.dcds_community_leader_appointments(cohort, appointed_at desc)
  where status = 'active';

alter table public.dcds_community_leader_appointments enable row level security;
grant select, insert, update, delete on public.dcds_community_leader_appointments to authenticated;

drop policy if exists "DCDS admins manage community leader appointments"
  on public.dcds_community_leader_appointments;
create policy "DCDS admins manage community leader appointments"
  on public.dcds_community_leader_appointments
  for all to authenticated
  using ((select public.is_dcds_admin()))
  with check ((select public.is_dcds_admin()));

drop policy if exists "Members see current leaders in their own cohort"
  on public.dcds_community_leader_appointments;
create policy "Members see current leaders in their own cohort"
  on public.dcds_community_leader_appointments
  for select to authenticated
  using (
    status = 'active'
    and (select private.dcds_community_has_current_rules())
    and exists (
      select 1
      from public.dcds_community_access viewer
      where viewer.user_id = (select auth.uid())
        and viewer.status = 'active'
        and viewer.cohort = dcds_community_leader_appointments.cohort
    )
    and exists (
      select 1
      from public.dcds_community_profiles p
      join public.dcds_community_access member_access
        on member_access.user_id = p.user_id
       and member_access.status = 'active'
       and member_access.cohort = dcds_community_leader_appointments.cohort
      where p.user_id = dcds_community_leader_appointments.user_id
        and p.visibility = 'cohort'
    )
  );

create or replace function private.dcds_community_leader_appointment_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cohort text;
begin
  if not coalesce((select public.is_dcds_admin()), false) then
    raise exception 'Only authorised DCDS administrators may appoint community leaders.'
      using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    new.appointed_by := (select auth.uid());
    new.appointed_at := now();
  end if;

  if new.status = 'active' then
    select a.cohort into v_cohort
    from public.dcds_community_access a
    where a.user_id = new.user_id
      and a.status = 'active';

    if v_cohort is null or v_cohort <> new.cohort then
      raise exception 'A leader must have active community access in the same age cohort.';
    end if;

    if not exists (
      select 1 from public.dcds_community_profiles p
      where p.user_id = new.user_id
        and p.visibility = 'cohort'
    ) then
      raise exception 'A leader must have a DCDS-approved cohort-visible profile.';
    end if;

    new.ended_at := null;
  elsif new.status = 'ended' then
    new.ended_at := coalesce(new.ended_at, now());
  end if;

  return new;
end;
$$;

revoke all on function private.dcds_community_leader_appointment_guard()
  from public, anon, authenticated;

drop trigger if exists dcds_community_leader_appointment_guard
  on public.dcds_community_leader_appointments;
create trigger dcds_community_leader_appointment_guard
  before insert or update on public.dcds_community_leader_appointments
  for each row execute function private.dcds_community_leader_appointment_guard();

create or replace function public.dcds_community_highlight_members(p_limit integer default 100)
returns table (
  user_id uuid,
  display_name text,
  headline text,
  skill_tags text[],
  interest_tags text[],
  avatar_path text,
  member_since timestamptz,
  approved_posts bigint,
  appreciations bigint,
  leader_title text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_cohort text;
  v_limit integer := greatest(1, least(coalesce(p_limit, 100), 100));
begin
  if v_user_id is null then
    raise exception 'Sign in to view community highlights.' using errcode = '42501';
  end if;

  if not coalesce((select private.dcds_community_has_current_rules()), false) then
    raise exception 'Accept the current DCDS Community Rules before viewing highlights.'
      using errcode = '42501';
  end if;

  select a.cohort into v_cohort
  from public.dcds_community_access a
  where a.user_id = v_user_id and a.status = 'active';

  if v_cohort is null then
    raise exception 'Active DCDS community membership is required.' using errcode = '42501';
  end if;

  return query
  with member_activity as (
    select
      p.author_id,
      count(distinct p.id) filter (
        where p.post_type in ('project','achievement')
      )::bigint as approved_posts,
      count(r.post_id)::bigint as appreciations
    from public.dcds_community_posts p
    join public.dcds_community_rooms room
      on room.id = p.room_id
     and room.cohort = v_cohort
    left join public.dcds_community_post_reactions r
      on r.post_id = p.id
     and not exists (
       select 1
       from public.dcds_community_blocks b
       where (b.blocker_user_id = v_user_id and b.blocked_user_id = r.user_id)
          or (b.blocker_user_id = r.user_id and b.blocked_user_id = v_user_id)
     )
    where p.status = 'approved'
    group by p.author_id
  ),
  current_leaders as (
    select distinct on (l.user_id) l.user_id, l.role_label
    from public.dcds_community_leader_appointments l
    where l.cohort = v_cohort and l.status = 'active'
    order by l.user_id, l.appointed_at desc
  )
  select
    p.user_id,
    p.display_name,
    p.headline,
    p.skill_tags,
    p.interest_tags,
    p.avatar_path,
    a.created_at as member_since,
    coalesce(ma.approved_posts, 0)::bigint,
    coalesce(ma.appreciations, 0)::bigint,
    cl.role_label
  from public.dcds_community_profiles p
  join public.dcds_community_access a
    on a.user_id = p.user_id
   and a.cohort = v_cohort
   and a.status = 'active'
  left join member_activity ma on ma.author_id = p.user_id
  left join current_leaders cl on cl.user_id = p.user_id
  where p.visibility = 'cohort'
  order by a.created_at desc, lower(p.display_name)
  limit v_limit;
end;
$$;

revoke all on function public.dcds_community_highlight_members(integer) from public, anon;
grant execute on function public.dcds_community_highlight_members(integer) to authenticated;

create or replace function public.dcds_community_highlight_achievements(p_limit integer default 12)
returns table (
  post_id uuid,
  title text,
  body text,
  created_at timestamptz,
  display_name text,
  avatar_path text,
  room_title text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_cohort text;
  v_limit integer := greatest(1, least(coalesce(p_limit, 12), 20));
begin
  if v_user_id is null then
    raise exception 'Sign in to view community achievements.' using errcode = '42501';
  end if;

  if not coalesce((select private.dcds_community_has_current_rules()), false) then
    raise exception 'Accept the current DCDS Community Rules before viewing achievements.'
      using errcode = '42501';
  end if;

  select a.cohort into v_cohort
  from public.dcds_community_access a
  where a.user_id = v_user_id and a.status = 'active';

  if v_cohort is null then
    raise exception 'Active DCDS community membership is required.' using errcode = '42501';
  end if;

  return query
  select
    post.id,
    post.title,
    post.body,
    post.created_at,
    profile.display_name,
    profile.avatar_path,
    room.title
  from public.dcds_community_posts post
  join public.dcds_community_rooms room
    on room.id = post.room_id
   and room.cohort = v_cohort
   and room.is_active
  join public.dcds_community_access member_access
    on member_access.user_id = post.author_id
   and member_access.cohort = v_cohort
   and member_access.status = 'active'
  join public.dcds_community_profiles profile
    on profile.user_id = post.author_id
   and profile.visibility = 'cohort'
  where post.status = 'approved'
    and post.post_type = 'achievement'
    and not exists (
      select 1
      from public.dcds_community_blocks b
      where (b.blocker_user_id = v_user_id and b.blocked_user_id = post.author_id)
         or (b.blocker_user_id = post.author_id and b.blocked_user_id = v_user_id)
    )
  order by post.created_at desc
  limit v_limit;
end;
$$;

revoke all on function public.dcds_community_highlight_achievements(integer)
  from public, anon;
grant execute on function public.dcds_community_highlight_achievements(integer)
  to authenticated;

comment on table public.dcds_community_leader_appointments is
  'DCDS-admin appointed, cohort-visible recognition titles only. These appointments grant no administrator or moderation privileges.';
comment on function public.dcds_community_highlight_members(integer) is
  'Returns only approved profile fields and approved contribution aggregates for the signed-in member''s own active age cohort.';
comment on function public.dcds_community_highlight_achievements(integer) is
  'Returns approved achievement posts only for the signed-in member''s own active age cohort and respects community blocks.';
