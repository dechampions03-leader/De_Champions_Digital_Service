-- Efficient batch reader for the age-gated DCDS profile directory engagement cards.
-- Returns aggregate counters and only the signed-in viewer's own reaction.

create or replace function public.dcds_community_profile_engagement_batch(
  p_profile_user_ids uuid[]
)
returns table (
  profile_user_id uuid,
  view_count bigint,
  reaction_counts jsonb,
  viewer_reaction text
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
    raise exception 'Sign in with your verified DCDS account to view profile engagement.'
      using errcode = '42501';
  end if;

  v_viewer_cohort := (select private.dcds_profile_verified_age_cohort(v_viewer));
  if v_viewer_cohort is null then
    raise exception 'Complete DCDS age verification before viewing profile engagement.'
      using errcode = '42501';
  end if;

  if coalesce(pg_catalog.cardinality(p_profile_user_ids), 0) > 100 then
    raise exception 'Request no more than 100 DCDS profiles at a time.'
      using errcode = '22023';
  end if;

  return query
  select
    p.user_id,
    coalesce(m.view_count, 0::bigint),
    coalesce(m.reaction_counts, '{}'::jsonb),
    r.reaction_type
  from public.dcds_community_profiles p
  left join public.dcds_community_profile_metrics m
    on m.profile_user_id = p.user_id
  left join public.dcds_community_profile_reactions r
    on r.profile_user_id = p.user_id
   and r.user_id = v_viewer
  where p.user_id = any(coalesce(p_profile_user_ids, '{}'::uuid[]))
    and p.visibility in ('public','cohort')
    and (select private.dcds_profile_verified_age_cohort(p.user_id)) = v_viewer_cohort
    and not (select private.dcds_community_member_blocked_from_viewer(p.user_id));
end;
$function$;

revoke all on function public.dcds_community_profile_engagement_batch(uuid[])
  from public, anon;
grant execute on function public.dcds_community_profile_engagement_batch(uuid[])
  to authenticated;

comment on function public.dcds_community_profile_engagement_batch(uuid[]) is
  'Batch returns aggregate visits and emoji totals for up to 100 same-age visible DCDS profiles plus only the viewer own reaction; no viewer or reactor identities are exposed.';
