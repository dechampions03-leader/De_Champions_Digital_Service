-- DCDS profile image pair: circular avatar + wide cover image.
-- This migration is first applied to the DCDS-Development Supabase project for preview testing.
-- The existing private avatar bucket is reused; no image is made publicly accessible.

alter table public.dcds_community_profiles
  add column if not exists cover_path text;

comment on column public.dcds_community_profiles.cover_path is
  'Private storage object path for the member profile cover image. Null keeps the branded purple cover fallback.';

update storage.buckets
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg','image/png','image/webp']::text[]
where id = 'dcds-community-avatars';

-- Keep each member's image objects private. Admins may inspect and upload their own
-- development test assets; ordinary members still need active community access to upload.
drop policy if exists "Students upload own community avatar" on storage.objects;
create policy "Students upload own community avatar"
on storage.objects
for insert to authenticated
with check (
  bucket_id = 'dcds-community-avatars'
  and split_part(name, '/', 1) = (select auth.uid())::text
  and (
    (select public.is_dcds_admin())
    or exists (
      select 1 from public.dcds_community_access a
      where a.user_id = (select auth.uid()) and a.status = 'active'
    )
  )
);

drop policy if exists "Community members who accepted rules view own or same-cohort avatars" on storage.objects;
create policy "Community members who accepted rules view own or same-cohort avatars"
on storage.objects
for select to authenticated
using (
  bucket_id = 'dcds-community-avatars'
  and (
    split_part(name, '/', 1) = (select auth.uid())::text
    or (select public.is_dcds_admin())
    or (
      (select private.dcds_community_has_current_rules())
      and (select private.dcds_community_same_cohort(split_part(objects.name, '/', 1)))
      and exists (
        select 1
        from public.dcds_community_profiles p
        where p.user_id::text = split_part(objects.name, '/', 1)
          and p.visibility in ('public','cohort')
          and (p.avatar_path = objects.name or p.cover_path = objects.name)
      )
    )
  )
);

-- Profile record writes may only point to objects inside the signed-in user's folder.
drop policy if exists "Students update own identity profile" on public.dcds_community_profiles;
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
    and (cover_path is null or cover_path like ((select auth.uid())::text || '/%'))
  )
);

drop policy if exists "Verified students create own private identity profile" on public.dcds_community_profiles;
create policy "Verified students create own private identity profile"
on public.dcds_community_profiles
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and visibility in ('private','pending_review')
  and (
    visibility = 'private'
    or exists (
      select 1
      from public.dcds_community_age_requests age_request
      where age_request.user_id = (select auth.uid())
        and age_request.status in ('pending','verified')
        and age_request.age_band in ('13_17','18_plus')
    )
  )
  and (avatar_path is null or avatar_path like ((select auth.uid())::text || '/%'))
  and (cover_path is null or cover_path like ((select auth.uid())::text || '/%'))
);

create or replace function private.dcds_community_profile_visibility_guard()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  if coalesce((select public.is_dcds_admin()),false) then
    if new.visibility in ('public','cohort')
       and (select private.dcds_profile_verified_age_cohort(new.user_id)) is null then
      raise exception 'A verified DCDS age review is required before public profile approval.'
        using errcode='42501';
    end if;
    return new;
  end if;

  if new.user_id is distinct from (select auth.uid()) then
    raise exception 'Students may only edit their own DCDS identity profile.'
      using errcode='42501';
  end if;

  if new.avatar_path is not null
     and new.avatar_path not like (select auth.uid())::text || '/%' then
    raise exception 'Profile image paths must belong to the signed-in student.'
      using errcode='42501';
  end if;

  if new.cover_path is not null
     and new.cover_path not like (select auth.uid())::text || '/%' then
    raise exception 'Profile cover paths must belong to the signed-in student.'
      using errcode='42501';
  end if;

  if new.visibility in ('public','cohort')
     and old.visibility not in ('public','cohort') then
    raise exception 'A DCDS administrator must approve public profile visibility.'
      using errcode='42501';
  end if;

  if new.visibility='pending_review'
     and not exists (
       select 1 from public.dcds_community_age_requests age_request
       where age_request.user_id=(select auth.uid())
         and age_request.status in ('pending','verified')
         and age_request.age_band in ('13_17','18_plus')
     ) then
    raise exception 'Submit a DCDS age-band review request before requesting public profile visibility.'
      using errcode='42501';
  end if;

  return new;
end;
$function$;

-- Add cover_path to the two existing safe, age-gated profile read functions.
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
  avatar_path text,
  cover_path text
)
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_cohort text;
  v_is_admin boolean := false;
  v_limit integer := greatest(1,least(coalesce(p_limit,60),100));
begin
  if v_user_id is null then
    raise exception 'Sign in to view the DCDS public profile directory.' using errcode='42501';
  end if;

  v_is_admin := coalesce((select public.is_dcds_admin()),false);
  v_cohort := (select private.dcds_profile_verified_age_cohort(v_user_id));

  if v_cohort is null and not v_is_admin then
    raise exception 'Complete DCDS age verification before viewing public profiles.' using errcode='42501';
  end if;

  return query
  select p.user_id,p.username,p.display_name,p.headline,p.bio,
         p.skill_tags,p.interest_tags,p.avatar_path,p.cover_path
  from public.dcds_community_profiles p
  where (
      (v_is_admin and p.visibility in ('public','cohort','pending_review'))
      or
      (not v_is_admin
       and p.visibility in ('public','cohort')
       and (select private.dcds_profile_verified_age_cohort(p.user_id))=v_cohort)
    )
    and not (select private.dcds_community_member_blocked_from_viewer(p.user_id))
  order by lower(p.display_name),p.user_id
  limit v_limit;
end;
$function$;

revoke all on function public.dcds_community_directory_profiles(integer) from public, anon;
grant execute on function public.dcds_community_directory_profiles(integer) to authenticated, service_role;

drop function if exists public.dcds_community_profile_by_username(text);
create function public.dcds_community_profile_by_username(p_username text)
returns table (
  username text,
  display_name text,
  headline text,
  bio text,
  skill_tags text[],
  interest_tags text[],
  avatar_path text,
  cover_path text,
  member_since timestamp with time zone,
  show_courses boolean,
  show_certificates boolean
)
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_viewer uuid := (select auth.uid());
  v_viewer_cohort text;
  v_is_admin boolean := false;
begin
  if v_viewer is null then
    raise exception 'Sign in with a verified DCDS account to view this profile.'
      using errcode = '42501';
  end if;

  v_is_admin := coalesce((select public.is_dcds_admin()),false);
  v_viewer_cohort := (select private.dcds_profile_verified_age_cohort(v_viewer));

  if v_viewer_cohort is null and not v_is_admin then
    raise exception 'Complete DCDS age verification before viewing age-restricted public profiles.'
      using errcode = '42501';
  end if;

  return query
  select p.username,p.display_name,p.headline,p.bio,p.skill_tags,p.interest_tags,
         p.avatar_path,p.cover_path,p.created_at,p.show_courses,p.show_certificates
  from public.dcds_community_profiles p
  where lower(p.username) = lower(p_username)
    and (
      (v_is_admin and p.visibility in ('public','cohort','pending_review'))
      or
      (not v_is_admin
       and p.visibility in ('public','cohort')
       and (select private.dcds_profile_verified_age_cohort(p.user_id)) = v_viewer_cohort)
    )
    and not (select private.dcds_community_member_blocked_from_viewer(p.user_id))
  limit 1;
end;
$function$;

revoke all on function public.dcds_community_profile_by_username(text) from public, anon;
grant execute on function public.dcds_community_profile_by_username(text) to authenticated, service_role;
