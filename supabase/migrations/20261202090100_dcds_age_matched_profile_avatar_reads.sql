-- Keep the private-media Worker avatar permission check aligned with the
-- signed-in age-matched public profile directory for both current and legacy
-- cohort-approved profiles. No anonymous or cross-age reads are introduced.

drop policy if exists "Age matched users view approved public profiles"
  on public.dcds_community_profiles;
create policy "Age matched users view approved public profiles"
  on public.dcds_community_profiles
  for select to authenticated
  using (
    user_id=(select auth.uid())
    or (select public.is_dcds_admin())
    or (
      visibility in ('public','cohort')
      and (select private.dcds_profile_verified_age_cohort(user_id))
          = (select private.dcds_profile_verified_age_cohort((select auth.uid())))
      and (select private.dcds_profile_verified_age_cohort(user_id)) is not null
      and not (select private.dcds_community_member_blocked_from_viewer(user_id))
    )
  );

comment on policy "Age matched users view approved public profiles"
  on public.dcds_community_profiles is
  'Allows signed-in owners/admins and independently age-verified same-age viewers to read public or legacy cohort profile fields; respects two-way blocks.';
