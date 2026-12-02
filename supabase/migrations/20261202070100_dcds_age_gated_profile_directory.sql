-- DCDS Professional Directory now lists approved age-restricted public profiles.
-- The viewer must be signed in and have an independently verified matching age band.
-- No active Community membership or Community Rules acceptance is needed for this directory.
create or replace function public.dcds_community_directory_profiles(p_limit integer default 60)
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
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_cohort text;
  v_limit integer := greatest(1,least(coalesce(p_limit,60),100));
begin
  if v_user_id is null then
    raise exception 'Sign in to view the DCDS public profile directory.' using errcode='42501';
  end if;
  v_cohort := (select private.dcds_profile_verified_age_cohort(v_user_id));
  if v_cohort is null then
    raise exception 'Complete DCDS age verification before viewing public profiles.' using errcode='42501';
  end if;

  return query
  select p.user_id,p.username,p.display_name,p.headline,p.bio,
         p.skill_tags,p.interest_tags,p.avatar_path
  from public.dcds_community_profiles p
  where p.visibility in ('public','cohort')
    and (select private.dcds_profile_verified_age_cohort(p.user_id))=v_cohort
    and not (select private.dcds_community_member_blocked_from_viewer(p.user_id))
  order by lower(p.display_name),p.user_id
  limit v_limit;
end;
$function$;

revoke all on function public.dcds_community_directory_profiles(integer) from public,anon;
grant execute on function public.dcds_community_directory_profiles(integer) to authenticated;

comment on function public.dcds_community_directory_profiles(integer) is
  'Returns approved public DCDS profile cards only to signed-in accounts with a verified matching age cohort. Does not require Community membership. Two-way blocks are respected.';
