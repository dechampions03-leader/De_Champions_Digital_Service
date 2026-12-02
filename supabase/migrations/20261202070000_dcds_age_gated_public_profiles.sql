-- DCDS age-gated public profiles.
-- "Public" means discoverable through DCDS to signed-in, age-verified members
-- of the same verified age band. It is not an anonymous/open-internet profile.

-- 1) Add a distinct public visibility state while retaining legacy cohort rows.
alter table public.dcds_community_profiles
  drop constraint if exists dcds_community_profiles_visibility_check;
alter table public.dcds_community_profiles
  add constraint dcds_community_profiles_visibility_check
  check (visibility = any (array['private'::text,'pending_review'::text,'cohort'::text,'public'::text]));

-- 2) One server-side source of truth for the viewer/profile owner's verified age band.
-- Admin-reviewed 18+ requests need no guardian consent. Teen requests require
-- both a completed DCDS review and verified guardian consent.
create or replace function private.dcds_profile_verified_age_cohort(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $function$
  select case
    when r.age_band = '13_17' then 'teen_13_17'
    when r.age_band = '18_plus' then 'adult_18_plus'
    else null
  end
  from public.dcds_community_age_requests r
  where r.user_id = p_user_id
    and r.status = 'verified'
    and (
      (r.age_band = '13_17' and r.guardian_consent_status = 'verified')
      or
      (r.age_band = '18_plus' and r.guardian_consent_status = 'not_required')
    )
  limit 1;
$function$;

revoke all on function private.dcds_profile_verified_age_cohort(uuid) from public, anon;
grant execute on function private.dcds_profile_verified_age_cohort(uuid) to authenticated;

-- 3) Public profile fields are readable only by the owner/admin or an authenticated,
-- independently age-verified DCDS account in the same age band. A two-way block
-- always wins. Legacy "cohort" profiles keep their previous Community gate.
drop policy if exists "Community members who accepted rules view same-cohort profiles"
  on public.dcds_community_profiles;
create policy "Age matched users view approved public profiles"
  on public.dcds_community_profiles
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.is_dcds_admin())
    or (
      visibility = 'public'
      and (select private.dcds_profile_verified_age_cohort(user_id))
          = (select private.dcds_profile_verified_age_cohort((select auth.uid())))
      and (select private.dcds_profile_verified_age_cohort(user_id)) is not null
      and not (select private.dcds_community_member_blocked_from_viewer(user_id))
    )
    or (
      visibility = 'cohort'
      and (select private.dcds_community_has_current_rules())
      and (select private.dcds_community_same_cohort(user_id::text))
      and not (select private.dcds_community_member_blocked_from_viewer(user_id))
    )
  );

-- 4) A verified-age student may request public visibility without joining Community
-- rooms. They still cannot publish it themselves; a DCDS admin must approve.
drop policy if exists "Verified students create own private identity profile"
  on public.dcds_community_profiles;
create policy "Verified students create own private identity profile"
  on public.dcds_community_profiles
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and visibility in ('private','pending_review')
    and (
      visibility = 'private'
      or (select private.dcds_profile_verified_age_cohort((select auth.uid()))) is not null
    )
    and (avatar_path is null or avatar_path like ((select auth.uid())::text || '/%'))
  );

drop policy if exists "Students update own identity profile"
  on public.dcds_community_profiles;
create policy "Students update own identity profile"
  on public.dcds_community_profiles
  for update to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.is_dcds_admin())
  )
  with check (
    (select public.is_dcds_admin())
    or (
      user_id = (select auth.uid())
      and visibility in ('private','pending_review','cohort','public')
      and (avatar_path is null or avatar_path like ((select auth.uid())::text || '/%'))
    )
  );

-- The trigger prevents a student from promoting a request to public directly.
create or replace function private.dcds_community_profile_visibility_guard()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if coalesce((select public.is_dcds_admin()), false) then
    if new.visibility in ('public','cohort')
       and (select private.dcds_profile_verified_age_cohort(new.user_id)) is null then
      raise exception 'A verified DCDS age review is required before public profile approval.'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if new.user_id is distinct from (select auth.uid()) then
    raise exception 'Students may only edit their own DCDS identity profile.'
      using errcode = '42501';
  end if;

  if new.avatar_path is not null
     and new.avatar_path not like (select auth.uid())::text || '/%' then
    raise exception 'Profile image paths must belong to the signed-in student.'
      using errcode = '42501';
  end if;

  if new.visibility in ('public','cohort')
     and old.visibility not in ('public','cohort') then
    raise exception 'A DCDS administrator must approve public profile visibility.'
      using errcode = '42501';
  end if;

  if new.visibility = 'pending_review'
     and (select private.dcds_profile_verified_age_cohort((select auth.uid()))) is null then
    raise exception 'Complete DCDS age verification before requesting public profile visibility.'
      using errcode = '42501';
  end if;

  return new;
end;
$function$;

revoke all on function private.dcds_community_profile_visibility_guard()
  from public, anon, authenticated;

-- 5) Public profile routes and their optional portfolio panels use verified-age
-- matching instead of Community membership/rules. Returned fields remain allow-listed.
create or replace function public.dcds_community_profile_by_username(p_username text)
returns table (
  username text,
  display_name text,
  headline text,
  bio text,
  skill_tags text[],
  interest_tags text[],
  avatar_path text,
  member_since timestamptz,
  show_courses boolean,
  show_certificates boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_viewer uuid := (select auth.uid());
  v_viewer_cohort text;
begin
  if v_viewer is null then
    raise exception 'Sign in with a verified DCDS account to view this profile.'
      using errcode = '42501';
  end if;

  v_viewer_cohort := (select private.dcds_profile_verified_age_cohort(v_viewer));
  if v_viewer_cohort is null then
    raise exception 'Complete DCDS age verification before viewing age-restricted public profiles.'
      using errcode = '42501';
  end if;

  return query
  select p.username,p.display_name,p.headline,p.bio,p.skill_tags,p.interest_tags,
         p.avatar_path,p.created_at,p.show_courses,p.show_certificates
  from public.dcds_community_profiles p
  where lower(p.username) = lower(p_username)
    and p.visibility in ('public','cohort')
    and (select private.dcds_profile_verified_age_cohort(p.user_id)) = v_viewer_cohort
    and not (select private.dcds_community_member_blocked_from_viewer(p.user_id))
  limit 1;
end;
$function$;

revoke all on function public.dcds_community_profile_by_username(text) from public, anon;
grant execute on function public.dcds_community_profile_by_username(text) to authenticated;

create or replace function public.dcds_community_profile_learning_journey(p_username text)
returns table (
  item_type text,
  display_title text,
  activity_at timestamptz,
  item_status text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_viewer uuid := (select auth.uid());
  v_viewer_cohort text;
  v_target uuid;
  v_show_courses boolean;
  v_show_certificates boolean;
begin
  if v_viewer is null then
    raise exception 'Sign in with a verified DCDS account to view this learning journey.'
      using errcode = '42501';
  end if;

  v_viewer_cohort := (select private.dcds_profile_verified_age_cohort(v_viewer));
  if v_viewer_cohort is null then
    raise exception 'Complete DCDS age verification before viewing age-restricted profile details.'
      using errcode = '42501';
  end if;

  select p.user_id,p.show_courses,p.show_certificates
    into v_target,v_show_courses,v_show_certificates
  from public.dcds_community_profiles p
  where lower(p.username) = lower(p_username)
    and p.visibility in ('public','cohort')
    and (select private.dcds_profile_verified_age_cohort(p.user_id)) = v_viewer_cohort
    and not (select private.dcds_community_member_blocked_from_viewer(p.user_id))
  limit 1;

  if v_target is null then
    raise exception 'This profile is not available to your verified DCDS age group.'
      using errcode = '42501';
  end if;

  return query
  select 'course'::text,c.title::text,e.created_at,'Enrolled'::text
  from public.enrollments e
  join public.courses c on c.id=e.course_id
  where v_show_courses and e.user_id=v_target
  union all
  select 'certificate'::text,c.title::text,cert.issued_at,'Verified certificate'::text
  from public.certificates cert
  join public.courses c on c.id=cert.course_id
  where v_show_certificates
    and cert.user_id=v_target
    and cert.status in ('issued','admin_verified')
  order by 3 desc nulls last
  limit 100;
end;
$function$;

revoke all on function public.dcds_community_profile_learning_journey(text) from public, anon;
grant execute on function public.dcds_community_profile_learning_journey(text) to authenticated;

create or replace function public.dcds_community_profile_projects(p_username text)
returns table(title text, body text, created_at timestamptz, room_title text)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_viewer uuid := (select auth.uid());
  v_viewer_cohort text;
  v_target uuid;
begin
  if v_viewer is null then
    raise exception 'Sign in with a verified DCDS account to view portfolios.' using errcode='42501';
  end if;
  v_viewer_cohort := (select private.dcds_profile_verified_age_cohort(v_viewer));
  if v_viewer_cohort is null then
    raise exception 'Complete DCDS age verification before viewing age-restricted portfolios.' using errcode='42501';
  end if;
  select p.user_id into v_target
  from public.dcds_community_profiles p
  where lower(p.username)=lower(p_username)
    and p.visibility in ('public','cohort')
    and (select private.dcds_profile_verified_age_cohort(p.user_id))=v_viewer_cohort
    and not (select private.dcds_community_member_blocked_from_viewer(p.user_id))
  limit 1;
  if v_target is null then
    raise exception 'This portfolio is not available to your verified DCDS age group.' using errcode='42501';
  end if;
  return query
  select post.title,post.body,post.created_at,room.title
  from public.dcds_community_posts post
  join public.dcds_community_rooms room on room.id=post.room_id and room.cohort=v_viewer_cohort and room.is_active
  where post.author_id=v_target
    and post.status='approved'
    and post.post_type='project'
  order by post.created_at desc
  limit 30;
end;
$function$;

revoke all on function public.dcds_community_profile_projects(text) from public, anon;
grant execute on function public.dcds_community_profile_projects(text) to authenticated;

create or replace function public.dcds_community_profile_achievements(p_username text)
returns table(title text, body text, created_at timestamptz, room_title text)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_viewer uuid := (select auth.uid());
  v_viewer_cohort text;
  v_target uuid;
begin
  if v_viewer is null then
    raise exception 'Sign in with a verified DCDS account to view achievements.' using errcode='42501';
  end if;
  v_viewer_cohort := (select private.dcds_profile_verified_age_cohort(v_viewer));
  if v_viewer_cohort is null then
    raise exception 'Complete DCDS age verification before viewing age-restricted achievements.' using errcode='42501';
  end if;
  select p.user_id into v_target
  from public.dcds_community_profiles p
  where lower(p.username)=lower(p_username)
    and p.visibility in ('public','cohort')
    and (select private.dcds_profile_verified_age_cohort(p.user_id))=v_viewer_cohort
    and not (select private.dcds_community_member_blocked_from_viewer(p.user_id))
  limit 1;
  if v_target is null then
    raise exception 'These achievements are not available to your verified DCDS age group.' using errcode='42501';
  end if;
  return query
  select post.title,post.body,post.created_at,room.title
  from public.dcds_community_posts post
  join public.dcds_community_rooms room on room.id=post.room_id and room.cohort=v_viewer_cohort and room.is_active
  where post.author_id=v_target
    and post.status='approved'
    and post.post_type='achievement'
  order by post.created_at desc
  limit 30;
end;
$function$;

revoke all on function public.dcds_community_profile_achievements(text) from public, anon;
grant execute on function public.dcds_community_profile_achievements(text) to authenticated;

create or replace function public.dcds_community_profile_roles(p_username text)
returns table(role_label text, appointed_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_viewer uuid := (select auth.uid());
  v_viewer_cohort text;
  v_target uuid;
begin
  if v_viewer is null then
    raise exception 'Sign in with a verified DCDS account to view community recognition.' using errcode='42501';
  end if;
  v_viewer_cohort := (select private.dcds_profile_verified_age_cohort(v_viewer));
  if v_viewer_cohort is null then
    raise exception 'Complete DCDS age verification before viewing age-restricted recognition.' using errcode='42501';
  end if;
  select p.user_id into v_target
  from public.dcds_community_profiles p
  where lower(p.username)=lower(p_username)
    and p.visibility in ('public','cohort')
    and (select private.dcds_profile_verified_age_cohort(p.user_id))=v_viewer_cohort
    and not (select private.dcds_community_member_blocked_from_viewer(p.user_id))
  limit 1;
  if v_target is null then
    raise exception 'This profile is not available to your verified DCDS age group.' using errcode='42501';
  end if;
  return query
  select appointment.role_label,appointment.appointed_at
  from public.dcds_community_leader_appointments appointment
  where appointment.user_id=v_target
    and appointment.cohort=v_viewer_cohort
    and appointment.status='active'
  order by appointment.appointed_at desc;
end;
$function$;

revoke all on function public.dcds_community_profile_roles(text) from public, anon;
grant execute on function public.dcds_community_profile_roles(text) to authenticated;

-- 6) The profile page reads the age-matched Recognition Hall independently of
-- Community membership. Existing awards remain limited to the verified age band.
create or replace function public.dcds_community_recognition_hall(p_limit integer default 30)
returns table (
  award_id uuid,
  username text,
  display_name text,
  avatar_path text,
  cohort text,
  award_type text,
  period_label text,
  description text,
  award_status text,
  awarded_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_cohort text;
  v_limit integer := greatest(1,least(coalesce(p_limit,30),100));
begin
  if v_user_id is null then
    raise exception 'Sign in to view DCDS recognition.' using errcode='42501';
  end if;
  v_cohort := (select private.dcds_profile_verified_age_cohort(v_user_id));
  if v_cohort is null then
    raise exception 'Complete DCDS age verification before viewing age-restricted recognition.' using errcode='42501';
  end if;
  return query
  select award.id,profile.username,profile.display_name,profile.avatar_path,
         award.cohort,award.award_type,award.period_label,award.description,
         award.status,award.awarded_at
  from public.dcds_community_recognition_awards award
  join public.dcds_community_profiles profile on profile.user_id=award.user_id
  where award.cohort=v_cohort
    and award.status in ('published','archived')
    and profile.visibility in ('public','cohort')
    and (select private.dcds_profile_verified_age_cohort(profile.user_id))=v_cohort
    and not (select private.dcds_community_member_blocked_from_viewer(profile.user_id))
  order by award.awarded_at desc
  limit v_limit;
end;
$function$;

revoke all on function public.dcds_community_recognition_hall(integer) from public, anon;
grant execute on function public.dcds_community_recognition_hall(integer) to authenticated;

-- 7) Admin-issued awards may target approved public age-restricted profiles.
create or replace function private.dcds_community_recognition_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_cohort text;
begin
  if not coalesce((select public.is_dcds_admin()),false) then
    raise exception 'Only authorised DCDS administrators may manage recognition awards.'
      using errcode='42501';
  end if;
  if tg_op='INSERT' then
    new.awarded_by := (select auth.uid());
    new.awarded_at := now();
  end if;
  if new.status='published' then
    select a.cohort into v_cohort
    from public.dcds_community_access a
    where a.user_id=new.user_id and a.status='active';
    if v_cohort is null or v_cohort<>new.cohort then
      raise exception 'An award recipient must have active Community access in the same age cohort.';
    end if;
    if not exists (
      select 1 from public.dcds_community_profiles p
      where p.user_id=new.user_id
        and p.visibility in ('public','cohort')
        and (select private.dcds_profile_verified_age_cohort(p.user_id))=new.cohort
    ) then
      raise exception 'An award recipient must have an approved age-restricted public profile.';
    end if;
  end if;
  return new;
end;
$function$;

revoke all on function private.dcds_community_recognition_guard() from public, anon, authenticated;

comment on function private.dcds_profile_verified_age_cohort(uuid) is
  'Returns only the verified age cohort from an admin-reviewed DCDS age request; teen accounts require verified guardian consent.';
comment on function public.dcds_community_profile_by_username(text) is
  'Returns the public DCDS profile allow-list only to signed-in DCDS accounts with a verified matching age cohort. Not anonymously accessible.';
