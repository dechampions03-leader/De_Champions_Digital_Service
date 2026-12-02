-- DCDS Student Profile portfolio section and block-aware profile discovery.
-- Project and achievement content is included only after DCDS moderation approval.
-- A block in either direction hides profile, portfolio, learning summary, roles and awards.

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
    and not exists (
      select 1 from public.dcds_community_blocks b
      where (b.blocker_user_id = v_user_id and b.blocked_user_id = p.user_id)
         or (b.blocker_user_id = p.user_id and b.blocked_user_id = v_user_id)
    )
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
    and not exists (
      select 1 from public.dcds_community_blocks b
      where (b.blocker_user_id = v_viewer and b.blocked_user_id = p.user_id)
         or (b.blocker_user_id = p.user_id and b.blocked_user_id = v_viewer)
    )
  limit 1;
end;
$function$;

create or replace function public.dcds_community_profile_learning_journey(p_username text)
returns table (
  item_type text, display_title text, activity_at timestamptz, item_status text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_viewer uuid := (select auth.uid());
  v_target uuid;
  v_viewer_cohort text;
  v_target_cohort text;
  v_show_courses boolean;
  v_show_certificates boolean;
begin
  if v_viewer is null then
    raise exception 'Sign in to view a DCDS learning journey.' using errcode = '42501';
  end if;
  if not coalesce((select private.dcds_community_has_current_rules()), false) then
    raise exception 'Accept the current DCDS Community Rules before viewing learning journeys.' using errcode = '42501';
  end if;

  select a.cohort into v_viewer_cohort
  from public.dcds_community_access a
  where a.user_id = v_viewer and a.status = 'active';
  if v_viewer_cohort is null then
    raise exception 'Active DCDS Community access is required.' using errcode = '42501';
  end if;

  select p.user_id,p.show_courses,p.show_certificates,a.cohort
    into v_target,v_show_courses,v_show_certificates,v_target_cohort
  from public.dcds_community_profiles p
  join public.dcds_community_access a
    on a.user_id = p.user_id and a.status = 'active'
  where lower(p.username) = lower(p_username)
    and p.visibility = 'cohort'
    and not exists (
      select 1 from public.dcds_community_blocks b
      where (b.blocker_user_id = v_viewer and b.blocked_user_id = p.user_id)
         or (b.blocker_user_id = p.user_id and b.blocked_user_id = v_viewer)
    )
  limit 1;

  if v_target is null or v_target_cohort <> v_viewer_cohort then
    raise exception 'This student profile is not available in your DCDS age cohort.' using errcode = '42501';
  end if;

  return query
  select 'course'::text,c.title::text,e.created_at,'Enrolled'::text
  from public.enrollments e
  join public.courses c on c.id = e.course_id
  where v_show_courses and e.user_id = v_target
  union all
  select 'certificate'::text,c.title::text,cert.issued_at,'Verified certificate'::text
  from public.certificates cert
  join public.courses c on c.id = cert.course_id
  where v_show_certificates
    and cert.user_id = v_target
    and cert.status in ('issued','admin_verified')
  order by 3 desc nulls last
  limit 100;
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
    and not exists (
      select 1 from public.dcds_community_blocks b
      where (b.blocker_user_id = v_viewer and b.blocked_user_id = post.author_id)
         or (b.blocker_user_id = post.author_id and b.blocked_user_id = v_viewer)
    )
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
    and not exists (
      select 1 from public.dcds_community_blocks b
      where (b.blocker_user_id = v_user_id and b.blocked_user_id = profile.user_id)
         or (b.blocker_user_id = profile.user_id and b.blocked_user_id = v_user_id)
    )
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
    and not exists (
      select 1 from public.dcds_community_blocks b
      where (b.blocker_user_id = v_user_id and b.blocked_user_id = profile.user_id)
         or (b.blocker_user_id = profile.user_id and b.blocked_user_id = v_user_id)
    )
  order by award.awarded_at desc
  limit v_limit;
end;
$function$;

revoke all on function public.dcds_community_profile_projects(text) from public, anon;
grant execute on function public.dcds_community_profile_projects(text) to authenticated;

comment on function public.dcds_community_profile_projects(text) is
  'Returns moderated approved project text only for an approved student profile in the viewer''s active age cohort. Attachments are never exposed.';
