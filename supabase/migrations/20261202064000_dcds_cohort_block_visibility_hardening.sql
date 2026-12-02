-- Resolve block visibility in both directions without disclosing who blocked whom.
-- The helper only checks a target against auth.uid(); it accepts no arbitrary user pair.

create or replace function private.dcds_community_member_blocked_from_viewer(p_other_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select
    (select auth.uid()) is null
    or p_other_user_id is null
    or exists (
      select 1
      from public.dcds_community_blocks b
      where (b.blocker_user_id = (select auth.uid()) and b.blocked_user_id = p_other_user_id)
         or (b.blocker_user_id = p_other_user_id and b.blocked_user_id = (select auth.uid()))
    );
$function$;

revoke all on function private.dcds_community_member_blocked_from_viewer(uuid)
  from public, anon;
grant execute on function private.dcds_community_member_blocked_from_viewer(uuid)
  to authenticated;

comment on function private.dcds_community_member_blocked_from_viewer(uuid) is
  'Private boolean check for a block in either direction between auth.uid() and one target member; never returns blocker identity.';

-- Apply the same block decision to direct table reads protected by RLS.
drop policy if exists "Community members who accepted rules view same-cohort profiles"
  on public.dcds_community_profiles;
create policy "Community members who accepted rules view same-cohort profiles"
  on public.dcds_community_profiles
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.is_dcds_admin())
    or (
      (select private.dcds_community_has_current_rules())
      and visibility = 'cohort'
      and (select private.dcds_community_same_cohort(user_id::text))
      and not (select private.dcds_community_member_blocked_from_viewer(user_id))
    )
  );

drop policy if exists "Community members who accepted rules view approved posts and own"
  on public.dcds_community_posts;
create policy "Community members who accepted rules view approved posts and own"
  on public.dcds_community_posts
  for select to authenticated
  using (
    (select public.is_dcds_admin())
    or author_id = (select auth.uid())
    or (
      (select private.dcds_community_has_current_rules())
      and status = 'approved'
      and exists (
        select 1 from public.dcds_community_memberships m
        where m.room_id = dcds_community_posts.room_id
          and m.user_id = (select auth.uid())
          and m.status = 'active'
      )
      and not (select private.dcds_community_member_blocked_from_viewer(author_id))
    )
  );

drop policy if exists "Members see current leaders in their own cohort"
  on public.dcds_community_leader_appointments;
create policy "Members see current leaders in their own cohort"
  on public.dcds_community_leader_appointments
  for select to authenticated
  using (
    status = 'active'
    and (select private.dcds_community_has_current_rules())
    and exists (
      select 1 from public.dcds_community_access viewer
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
    and not (select private.dcds_community_member_blocked_from_viewer(user_id))
  );

drop policy if exists "Members view recognition in their age cohort"
  on public.dcds_community_recognition_awards;
create policy "Members view recognition in their age cohort"
  on public.dcds_community_recognition_awards
  for select to authenticated
  using (
    status in ('published','archived')
    and (select private.dcds_community_has_current_rules())
    and exists (
      select 1 from public.dcds_community_access viewer
      where viewer.user_id = (select auth.uid())
        and viewer.status = 'active'
        and viewer.cohort = dcds_community_recognition_awards.cohort
    )
    and exists (
      select 1
      from public.dcds_community_profiles p
      join public.dcds_community_access owner_access
        on owner_access.user_id = p.user_id
       and owner_access.status = 'active'
       and owner_access.cohort = dcds_community_recognition_awards.cohort
      where p.user_id = dcds_community_recognition_awards.user_id
        and p.visibility = 'cohort'
    )
    and not (select private.dcds_community_member_blocked_from_viewer(user_id))
  );

create or replace function public.dcds_community_directory_profiles(p_limit integer default 60)
returns table (
  user_id uuid, username text, display_name text, headline text, bio text,
  skill_tags text[], interest_tags text[], avatar_path text
)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_limit integer := greatest(1, least(coalesce(p_limit, 60), 100));
begin
  if v_user_id is null then
    raise exception 'Sign in to view the DCDS Professional Directory.' using errcode = '42501';
  end if;
  if not coalesce((select private.dcds_community_has_current_rules()), false) then
    raise exception 'Accept the current DCDS Community Rules before viewing the directory.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.dcds_community_access a
    where a.user_id = v_user_id and a.status = 'active'
  ) then
    raise exception 'Active DCDS Community membership is required.' using errcode = '42501';
  end if;

  return query
  select p.user_id,p.username,p.display_name,p.headline,p.bio,p.skill_tags,p.interest_tags,p.avatar_path
  from public.dcds_community_profiles p
  where p.visibility = 'cohort'
    and (select private.dcds_community_same_cohort(p.user_id::text))
    and not (select private.dcds_community_member_blocked_from_viewer(p.user_id))
  order by lower(p.display_name),p.user_id
  limit v_limit;
end;
$function$;

create or replace function public.dcds_community_profile_by_username(p_username text)
returns table (
  username text, display_name text, headline text, bio text,
  skill_tags text[], interest_tags text[], avatar_path text,
  member_since timestamptz, show_courses boolean, show_certificates boolean
)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  v_viewer uuid := (select auth.uid());
  v_cohort text;
begin
  if v_viewer is null then
    raise exception 'Sign in to view a DCDS student profile.' using errcode = '42501';
  end if;
  if not coalesce((select private.dcds_community_has_current_rules()), false) then
    raise exception 'Accept the current DCDS Community Rules before viewing profiles.' using errcode = '42501';
  end if;

  select a.cohort into v_cohort
  from public.dcds_community_access a
  where a.user_id = v_viewer and a.status = 'active';
  if v_cohort is null then
    raise exception 'Active DCDS Community access is required.' using errcode = '42501';
  end if;

  return query
  select p.username,p.display_name,p.headline,p.bio,p.skill_tags,p.interest_tags,
         p.avatar_path,p.created_at,p.show_courses,p.show_certificates
  from public.dcds_community_profiles p
  join public.dcds_community_access owner_access
    on owner_access.user_id = p.user_id
   and owner_access.status = 'active'
   and owner_access.cohort = v_cohort
  where lower(p.username) = lower(p_username)
    and p.visibility = 'cohort'
    and not (select private.dcds_community_member_blocked_from_viewer(p.user_id))
  limit 1;
end;
$function$;

create or replace function public.dcds_community_profile_projects(p_username text)
returns table (title text, body text, created_at timestamptz, room_title text)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  v_viewer uuid := (select auth.uid());
  v_cohort text;
begin
  if v_viewer is null then
    raise exception 'Sign in to view DCDS student portfolios.' using errcode = '42501';
  end if;
  if not coalesce((select private.dcds_community_has_current_rules()), false) then
    raise exception 'Accept the current DCDS Community Rules before viewing portfolios.' using errcode = '42501';
  end if;

  select a.cohort into v_cohort
  from public.dcds_community_access a
  where a.user_id = v_viewer and a.status = 'active';
  if v_cohort is null then
    raise exception 'Active DCDS Community membership is required.' using errcode = '42501';
  end if;

  return query
  select post.title,post.body,post.created_at,room.title
  from public.dcds_community_posts post
  join public.dcds_community_rooms room
    on room.id = post.room_id and room.cohort = v_cohort and room.is_active
  join public.dcds_community_profiles profile
    on profile.user_id = post.author_id
   and lower(profile.username) = lower(p_username)
   and profile.visibility = 'cohort'
  where post.status = 'approved'
    and post.post_type = 'project'
    and not (select private.dcds_community_member_blocked_from_viewer(post.author_id))
  order by post.created_at desc
  limit 30;
end;
$function$;

create or replace function public.dcds_community_profile_achievements(p_username text)
returns table (title text, body text, created_at timestamptz, room_title text)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  v_viewer uuid := (select auth.uid());
  v_cohort text;
begin
  if v_viewer is null then
    raise exception 'Sign in to view DCDS student achievements.' using errcode = '42501';
  end if;
  if not coalesce((select private.dcds_community_has_current_rules()), false) then
    raise exception 'Accept the current DCDS Community Rules before viewing achievements.' using errcode = '42501';
  end if;

  select a.cohort into v_cohort
  from public.dcds_community_access a
  where a.user_id = v_viewer and a.status = 'active';
  if v_cohort is null then
    raise exception 'Active DCDS Community membership is required.' using errcode = '42501';
  end if;

  return query
  select post.title,post.body,post.created_at,room.title
  from public.dcds_community_posts post
  join public.dcds_community_rooms room
    on room.id = post.room_id and room.cohort = v_cohort and room.is_active
  join public.dcds_community_profiles profile
    on profile.user_id = post.author_id
   and lower(profile.username) = lower(p_username)
   and profile.visibility = 'cohort'
  where post.status = 'approved'
    and post.post_type = 'achievement'
    and not (select private.dcds_community_member_blocked_from_viewer(post.author_id))
  order by post.created_at desc
  limit 30;
end;
$function$;

create or replace function public.dcds_community_profile_roles(p_username text)
returns table (role_label text, appointed_at timestamptz)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_cohort text;
begin
  if v_user_id is null then
    raise exception 'Sign in to view DCDS community recognition.' using errcode = '42501';
  end if;
  if not coalesce((select private.dcds_community_has_current_rules()), false) then
    raise exception 'Accept the current DCDS Community Rules before viewing recognition.' using errcode = '42501';
  end if;

  select a.cohort into v_cohort
  from public.dcds_community_access a
  where a.user_id = v_user_id and a.status = 'active';
  if v_cohort is null then
    raise exception 'Active DCDS Community membership is required.' using errcode = '42501';
  end if;

  return query
  select appointment.role_label,appointment.appointed_at
  from public.dcds_community_leader_appointments appointment
  join public.dcds_community_profiles profile
    on profile.user_id = appointment.user_id
   and lower(profile.username) = lower(p_username)
   and profile.visibility = 'cohort'
  where appointment.cohort = v_cohort
    and appointment.status = 'active'
    and not (select private.dcds_community_member_blocked_from_viewer(profile.user_id))
  order by appointment.appointed_at desc;
end;
$function$;

create or replace function public.dcds_community_recognition_hall(p_limit integer default 30)
returns table (
  award_id uuid, username text, display_name text, avatar_path text, cohort text,
  award_type text, period_label text, description text, award_status text,
  awarded_at timestamptz
)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_cohort text;
  v_limit integer := greatest(1, least(coalesce(p_limit, 30), 100));
begin
  if v_user_id is null then
    raise exception 'Sign in to view the DCDS Recognition Hall.' using errcode = '42501';
  end if;
  if not coalesce((select private.dcds_community_has_current_rules()), false) then
    raise exception 'Accept the current DCDS Community Rules before viewing recognition.' using errcode = '42501';
  end if;

  select a.cohort into v_cohort
  from public.dcds_community_access a
  where a.user_id = v_user_id and a.status = 'active';
  if v_cohort is null then
    raise exception 'Active DCDS Community access is required.' using errcode = '42501';
  end if;

  return query
  select award.id,profile.username,profile.display_name,profile.avatar_path,
         award.cohort,award.award_type,award.period_label,award.description,
         award.status,award.awarded_at
  from public.dcds_community_recognition_awards award
  join public.dcds_community_profiles profile on profile.user_id = award.user_id
  where award.cohort = v_cohort
    and award.status in ('published','archived')
    and profile.visibility = 'cohort'
    and not (select private.dcds_community_member_blocked_from_viewer(profile.user_id))
  order by award.awarded_at desc
  limit v_limit;
end;
$function$;

create or replace function public.dcds_community_highlight_achievements(p_limit integer default 12)
returns table (
  post_id uuid,title text,body text,created_at timestamptz,
  display_name text,avatar_path text,room_title text
)
language plpgsql
stable
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_cohort text;
  v_limit integer := greatest(1, least(coalesce(p_limit, 12), 20));
begin
  if v_user_id is null then
    raise exception 'Sign in to view community achievements.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.dcds_community_rule_acceptances accepted
    where accepted.user_id = v_user_id
      and accepted.rules_version = '2026-11-17-v1'
  ) then
    raise exception 'Accept the current DCDS Community Rules before viewing achievements.' using errcode = '42501';
  end if;
  select a.cohort into v_cohort
  from public.dcds_community_access a
  where a.user_id = v_user_id and a.status = 'active';
  if v_cohort is null then
    raise exception 'Active DCDS Community membership is required.' using errcode = '42501';
  end if;

  return query
  select post.id,post.title,post.body,post.created_at,profile.display_name,profile.avatar_path,room.title
  from public.dcds_community_posts post
  join public.dcds_community_rooms room
    on room.id = post.room_id and room.cohort = v_cohort and room.is_active
  join public.dcds_community_profiles profile
    on profile.user_id = post.author_id and profile.visibility = 'cohort'
  where post.status = 'approved'
    and post.post_type = 'achievement'
    and not (select private.dcds_community_member_blocked_from_viewer(post.author_id))
  order by post.created_at desc
  limit v_limit;
end;
$function$;

create or replace function public.dcds_community_highlight_members(p_limit integer default 100)
returns table (
  user_id uuid,display_name text,headline text,skill_tags text[],interest_tags text[],
  avatar_path text,member_since timestamptz,approved_posts bigint,appreciations bigint,
  leader_title text
)
language plpgsql
stable
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_cohort text;
  v_limit integer := greatest(1, least(coalesce(p_limit, 100), 100));
begin
  if v_user_id is null then
    raise exception 'Sign in to view community highlights.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.dcds_community_rule_acceptances accepted
    where accepted.user_id = v_user_id
      and accepted.rules_version = '2026-11-17-v1'
  ) then
    raise exception 'Accept the current DCDS Community Rules before viewing highlights.' using errcode = '42501';
  end if;
  select a.cohort into v_cohort
  from public.dcds_community_access a
  where a.user_id = v_user_id and a.status = 'active';
  if v_cohort is null then
    raise exception 'Active DCDS Community membership is required.' using errcode = '42501';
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
      on room.id = p.room_id and room.cohort = v_cohort
    left join public.dcds_community_post_reactions r
      on r.post_id = p.id
     and r.user_id <> p.author_id
     and not (select private.dcds_community_member_blocked_from_viewer(r.user_id))
    where p.status = 'approved'
    group by p.author_id
  ),
  current_leaders as (
    select distinct on (l.user_id) l.user_id,l.role_label
    from public.dcds_community_leader_appointments l
    where l.cohort = v_cohort and l.status = 'active'
    order by l.user_id,l.appointed_at desc
  )
  select
    p.user_id,p.display_name,p.headline,p.skill_tags,p.interest_tags,p.avatar_path,
    p.created_at,coalesce(ma.approved_posts,0)::bigint,
    coalesce(ma.appreciations,0)::bigint,cl.role_label
  from public.dcds_community_profiles p
  left join member_activity ma on ma.author_id = p.user_id
  left join current_leaders cl on cl.user_id = p.user_id
  where p.visibility = 'cohort'
    and not (select private.dcds_community_member_blocked_from_viewer(p.user_id))
  order by p.created_at desc,lower(p.display_name)
  limit v_limit;
end;
$function$;

revoke all on function private.dcds_community_member_blocked_from_viewer(uuid)
  from public, anon;
grant execute on function private.dcds_community_member_blocked_from_viewer(uuid)
  to authenticated;

-- The portfolio / lookup functions remain invoker functions. The only definer
-- helper is a current-viewer boolean, which cannot enumerate another person's block list.
revoke all on function public.dcds_community_profile_projects(text) from public, anon;
grant execute on function public.dcds_community_profile_projects(text) to authenticated;
