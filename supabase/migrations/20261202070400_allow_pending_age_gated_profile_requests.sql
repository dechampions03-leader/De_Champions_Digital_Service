-- Allow an age-restricted public-profile request to be queued while DCDS age review is pending.
-- The profile remains visibility='pending_review', which is not readable by other students.
-- The existing admin-only visibility guard still requires verified age before visibility='public'.

drop policy if exists "Verified students create own private identity profile"
  on public.dcds_community_profiles;
create policy "Verified students create own private identity profile"
  on public.dcds_community_profiles
  for insert to authenticated
  with check (
    user_id=(select auth.uid())
    and visibility in ('private','pending_review')
    and (
      visibility='private'
      or exists (
        select 1
        from public.dcds_community_age_requests age_request
        where age_request.user_id=(select auth.uid())
          and age_request.status in ('pending','verified')
          and age_request.age_band in ('13_17','18_plus')
      )
    )
    and (avatar_path is null or avatar_path like ((select auth.uid())::text || '/%'))
  );

create or replace function private.dcds_community_profile_visibility_guard()
returns trigger
language plpgsql
set search_path = ''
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

revoke all on function private.dcds_community_profile_visibility_guard()
  from public,anon,authenticated;
