-- Security tightening for the age-gated profile read functions.
-- Anonymous callers must not be able to invoke these SECURITY DEFINER RPCs.
revoke all on function public.dcds_community_directory_profiles(integer) from anon, public;
revoke all on function public.dcds_community_profile_by_username(text) from anon, public;
grant execute on function public.dcds_community_directory_profiles(integer) to authenticated, service_role;
grant execute on function public.dcds_community_profile_by_username(text) to authenticated, service_role;
