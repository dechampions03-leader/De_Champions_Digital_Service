create or replace function public.dcds_community_member_roster(p_limit integer default 40,p_offset integer default 0)
returns table (
  user_id uuid,
  username text,
  display_name text,
  headline text,
  avatar_path text,
  badge_code text,
  role_label text,
  joined_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user uuid := (select auth.uid());
  v_cohort text;
  v_admin boolean;
  v_limit integer := greatest(1,least(coalesce(p_limit,40),100));
  v_offset integer := greatest(0,least(coalesce(p_offset,0),100000));
begin
  if v_user is null then
    raise exception 'Sign in to view DCDS Community members.' using errcode = '42501';
  end if;

  v_admin := coalesce((select public.is_dcds_admin()),false);

  select a.cohort into v_cohort
  from public.dcds_community_access a
  where a.user_id=v_user and a.status='active'
  order by a.approved_at desc
  limit 1;

  if v_cohort is null then
    raise exception 'Approved DCDS Community access is required.' using errcode = '42501';
  end if;

  if not v_admin and (
    (select private.dcds_profile_verified_age_cohort(v_user)) is distinct from v_cohort
    or not (select private.dcds_community_has_current_rules())
  ) then
    raise exception 'Verified access and current Community Rules are required.' using errcode = '42501';
  end if;

  return query
  select
    a.user_id,
    case
      when p.visibility in ('public','cohort') then p.username
      else null::text
    end,
    case
      when p.visibility in ('public','cohort')
        then coalesce(nullif(btrim(p.display_name),''),'DCDS member')
      else 'Private DCDS member'::text
    end,
    case
      when p.visibility in ('public','cohort')
        then coalesce(nullif(btrim(p.headline),''),'DCDS community member')
      else 'Profile details are private'::text
    end,
    case
      when p.visibility in ('public','cohort') then p.avatar_path
      else null::text
    end,
    case
      when p.visibility in ('public','cohort') then badge.badge_code
      else null::text
    end,
    case
      when p.visibility in ('public','cohort') then leader.role_label
      else null::text
    end,
    case
      when p.visibility in ('public','cohort') then a.approved_at
      else null::timestamptz
    end
  from public.dcds_community_access a
  left join public.dcds_community_profiles p on p.user_id=a.user_id
  left join lateral (
    select br.badge_code
    from public.dcds_community_admin_badge_roles(array[a.user_id]) br
    limit 1
  ) badge on true
  left join lateral (
    select appointment.role_label
    from public.dcds_community_leader_appointments appointment
    where appointment.user_id=a.user_id
      and appointment.cohort=v_cohort
      and appointment.status='active'
    order by appointment.appointed_at desc
    limit 1
  ) leader on true
  where a.cohort=v_cohort
    and a.status='active'
    and (select private.dcds_profile_verified_age_cohort(a.user_id))=v_cohort
    and not (select private.dcds_community_member_blocked_from_viewer(a.user_id))
  order by
    case when badge.badge_code is not null and p.visibility in ('public','cohort') then 0 else 1 end,
    case
      when p.visibility in ('public','cohort') then lower(coalesce(p.display_name,''))
      else 'private dcds member'
    end,
    a.approved_at desc,
    a.user_id
  limit v_limit offset v_offset;
end;
$function$;

revoke all on function public.dcds_community_member_roster(integer,integer) from public, anon;
grant execute on function public.dcds_community_member_roster(integer,integer) to authenticated;
