-- DCDS profile links and cohort-safe profile achievements / roles.
-- Discovery remains authenticated and age-cohort restricted.

drop function if exists public.dcds_community_directory_profiles(integer);

create function public.dcds_community_directory_profiles(p_limit integer default 60)
returns table (
  user_id uuid,
  username text,
  display_name text,
  headline text,
  bio text,
  skill_tags text[],
  interest_tags text[],
  avatar_path text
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
  order by lower(p.display_name),p.user_id
  limit v_limit;
end;
$function$;

revoke all on function public.dcds_community_directory_profiles(integer) from public, anon;
grant execute on function public.dcds_community_directory_profiles(integer) to authenticated;

create or replace function public.dcds_community_profile_achievements(p_username text)
returns table (
  title text,
  body text,
  created_at timestamptz,
  room_title text
)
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
    raise exception 'Sign in to view DCDS student achievements.' using errcode = '42501';
  end if;
  if not coalesce((select private.dcds_community_has_current_rules()), false) then
    raise exception 'Accept the current DCDS Community Rules before viewing achievements.'
      using errcode = '42501';
  end if;

  select a.cohort into v_cohort
  from public.dcds_community_access a
  where a.user_id = v_user_id and a.status = 'active';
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
    and not exists (
      select 1 from public.dcds_community_blocks b
      where (b.blocker_user_id = v_user_id and b.blocked_user_id = post.author_id)
         or (b.blocker_user_id = post.author_id and b.blocked_user_id = v_user_id)
    )
  order by post.created_at desc
  limit 30;
end;
$function$;

revoke all on function public.dcds_community_profile_achievements(text) from public, anon;
grant execute on function public.dcds_community_profile_achievements(text) to authenticated;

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
    raise exception 'Accept the current DCDS Community Rules before viewing recognition.'
      using errcode = '42501';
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
  order by appointment.appointed_at desc;
end;
$function$;

revoke all on function public.dcds_community_profile_roles(text) from public, anon;
grant execute on function public.dcds_community_profile_roles(text) to authenticated;

comment on function public.dcds_community_directory_profiles(integer) is
  'Returns a safe field allow-list for approved profiles in the authenticated viewer''s age cohort.';
comment on function public.dcds_community_profile_achievements(text) is
  'Returns only approved achievement titles and text for one approved student profile in the viewer''s age cohort.';
comment on function public.dcds_community_profile_roles(text) is
  'Returns active recognition titles for a profile only to members of its same age cohort.';
