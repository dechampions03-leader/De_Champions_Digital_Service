-- Keep the student privacy / admin-approval guard on UPDATE only.
-- RLS independently restricts INSERT to private or pending-review rows.
-- This allows INSERT ... ON CONFLICT DO UPDATE to preserve an already approved profile.

drop trigger if exists dcds_community_profile_visibility_guard
  on public.dcds_community_profiles;

create trigger dcds_community_profile_visibility_guard
  before update on public.dcds_community_profiles
  for each row execute function private.dcds_community_profile_visibility_guard();
