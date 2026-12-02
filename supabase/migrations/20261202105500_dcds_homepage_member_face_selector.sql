-- DCDS homepage member-face selector.
-- Returns at most four age-matched, approved profile-image paths for a signed-in viewer.
-- The caller still reads each image through the private-media Worker; no public URL is exposed.

create index if not exists dcds_community_profile_face_candidates_idx
  on public.dcds_community_profiles (user_id)
  include (avatar_path)
  where visibility in ('public','cohort')
    and avatar_path is not null
    and btrim(avatar_path) <> '';

create or replace function public.dcds_homepage_member_face_candidates()
returns table (avatar_path text)
language plpgsql
volatile
security invoker
set search_path = pg_catalog, public
as $function$
declare
  v_viewer uuid := (select auth.uid());
  v_cohort text;
  v_is_admin boolean := false;
  v_pivot uuid;
  v_user_id uuid;
  v_avatar_path text;
  v_selected uuid[] := array[]::uuid[];
  v_slot integer;
begin
  if v_viewer is null then
    return;
  end if;

  v_cohort := (select private.dcds_profile_verified_age_cohort(v_viewer));
  v_is_admin := coalesce((select public.is_dcds_admin()), false);
  if v_cohort is null and not v_is_admin then
    return;
  end if;

  -- Four independent random UUID pivots use the partial user_id index.
  -- This avoids sorting/scanning the entire member table as membership grows.
  for v_slot in 1..4 loop
    v_pivot := gen_random_uuid();
    select p.user_id, p.avatar_path
      into v_user_id, v_avatar_path
    from public.dcds_community_profiles as p
    where p.visibility in ('public','cohort')
      and p.avatar_path is not null
      and btrim(p.avatar_path) <> ''
      and p.user_id >= v_pivot
      and not (p.user_id = any(v_selected))
    order by p.user_id
    limit 1;

    if not found then
      select p.user_id, p.avatar_path
        into v_user_id, v_avatar_path
      from public.dcds_community_profiles as p
      where p.visibility in ('public','cohort')
        and p.avatar_path is not null
        and btrim(p.avatar_path) <> ''
        and p.user_id < v_pivot
        and not (p.user_id = any(v_selected))
      order by p.user_id
      limit 1;
    end if;

    if found then
      avatar_path := v_avatar_path;
      return next;
      v_selected := array_append(v_selected, v_user_id);
    end if;
  end loop;
end;
$function$;

revoke all on function public.dcds_homepage_member_face_candidates() from public, anon;
grant execute on function public.dcds_homepage_member_face_candidates() to authenticated;

comment on function public.dcds_homepage_member_face_candidates() is
  'Returns up to four random approved profile avatar paths through caller RLS; age-band and block rules remain enforced.';
