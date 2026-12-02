-- Align DCDS Community-only recognition and highlights with the new public profile state.
-- Community membership remains required for leadership appointments, Community highlights
-- and in-Community award table reads. Public profile discovery itself does not need membership.

create or replace function private.dcds_community_leader_appointment_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_cohort text;
begin
  if not coalesce((select public.is_dcds_admin()),false) then
    raise exception 'Only authorised DCDS administrators may appoint community leaders.'
      using errcode='42501';
  end if;
  if tg_op='INSERT' then
    new.appointed_by := (select auth.uid());
    new.appointed_at := now();
  end if;
  if new.status='active' then
    select a.cohort into v_cohort
    from public.dcds_community_access a
    where a.user_id=new.user_id and a.status='active';
    if v_cohort is null or v_cohort<>new.cohort then
      raise exception 'A leader must have active Community access in the same age cohort.';
    end if;
    if not exists (
      select 1 from public.dcds_community_profiles p
      where p.user_id=new.user_id
        and p.visibility in ('public','cohort')
        and (select private.dcds_profile_verified_age_cohort(p.user_id))=new.cohort
    ) then
      raise exception 'A leader must have a DCDS-approved age-restricted public profile.';
    end if;
    new.ended_at := null;
  elsif new.status='ended' then
    new.ended_at := coalesce(new.ended_at,now());
  end if;
  return new;
end;
$function$;

revoke all on function private.dcds_community_leader_appointment_guard() from public,anon,authenticated;

create or replace function public.dcds_community_highlight_achievements(p_limit integer default 12)
returns table(
  post_id uuid,
  title text,
  body text,
  created_at timestamptz,
  display_name text,
  avatar_path text,
  room_title text
)
language plpgsql
stable
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_cohort text;
  v_limit integer := greatest(1,least(coalesce(p_limit,12),20));
begin
  if v_user_id is null then
    raise exception 'Sign in to view Community achievements.' using errcode='42501';
  end if;
  if not coalesce((select private.dcds_community_has_current_rules()),false) then
    raise exception 'Accept the current DCDS Community Rules before viewing achievements.' using errcode='42501';
  end if;
  select a.cohort into v_cohort
  from public.dcds_community_access a
  where a.user_id=v_user_id and a.status='active';
  if v_cohort is null then
    raise exception 'Active DCDS Community membership is required.' using errcode='42501';
  end if;
  return query
  select post.id,post.title,post.body,post.created_at,profile.display_name,profile.avatar_path,room.title
  from public.dcds_community_posts post
  join public.dcds_community_rooms room
    on room.id=post.room_id and room.cohort=v_cohort and room.is_active
  join public.dcds_community_access owner_access
    on owner_access.user_id=post.author_id
   and owner_access.status='active'
   and owner_access.cohort=v_cohort
  join public.dcds_community_profiles profile
    on profile.user_id=post.author_id
   and profile.visibility in ('public','cohort')
  where post.status='approved'
    and post.post_type='achievement'
    and not (select private.dcds_community_member_blocked_from_viewer(post.author_id))
  order by post.created_at desc
  limit v_limit;
end;
$function$;

revoke all on function public.dcds_community_highlight_achievements(integer) from public,anon;
grant execute on function public.dcds_community_highlight_achievements(integer) to authenticated;

create or replace function public.dcds_community_highlight_members(p_limit integer default 100)
returns table(
  user_id uuid,
  display_name text,
  headline text,
  skill_tags text[],
  interest_tags text[],
  avatar_path text,
  member_since timestamptz,
  approved_posts bigint,
  appreciations bigint,
  leader_title text
)
language plpgsql
stable
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_cohort text;
  v_limit integer := greatest(1,least(coalesce(p_limit,100),100));
begin
  if v_user_id is null then
    raise exception 'Sign in to view Community highlights.' using errcode='42501';
  end if;
  if not coalesce((select private.dcds_community_has_current_rules()),false) then
    raise exception 'Accept the current DCDS Community Rules before viewing highlights.' using errcode='42501';
  end if;
  select a.cohort into v_cohort
  from public.dcds_community_access a
  where a.user_id=v_user_id and a.status='active';
  if v_cohort is null then
    raise exception 'Active DCDS Community membership is required.' using errcode='42501';
  end if;

  return query
  with member_activity as (
    select
      p.author_id,
      count(distinct p.id) filter(where p.post_type in ('project','achievement'))::bigint as approved_posts,
      count(r.post_id)::bigint as appreciations
    from public.dcds_community_posts p
    join public.dcds_community_rooms room
      on room.id=p.room_id and room.cohort=v_cohort
    join public.dcds_community_access author_access
      on author_access.user_id=p.author_id
     and author_access.status='active'
     and author_access.cohort=v_cohort
    left join public.dcds_community_post_reactions r
      on r.post_id=p.id
     and r.user_id<>p.author_id
     and not (select private.dcds_community_member_blocked_from_viewer(r.user_id))
    where p.status='approved'
    group by p.author_id
  ),
  current_leaders as (
    select distinct on(l.user_id) l.user_id,l.role_label
    from public.dcds_community_leader_appointments l
    where l.cohort=v_cohort and l.status='active'
    order by l.user_id,l.appointed_at desc
  )
  select
    p.user_id,p.display_name,p.headline,p.skill_tags,p.interest_tags,p.avatar_path,
    p.created_at,coalesce(ma.approved_posts,0)::bigint,
    coalesce(ma.appreciations,0)::bigint,cl.role_label
  from public.dcds_community_profiles p
  join public.dcds_community_access owner_access
    on owner_access.user_id=p.user_id
   and owner_access.status='active'
   and owner_access.cohort=v_cohort
  left join member_activity ma on ma.author_id=p.user_id
  left join current_leaders cl on cl.user_id=p.user_id
  where p.visibility in ('public','cohort')
    and not (select private.dcds_community_member_blocked_from_viewer(p.user_id))
  order by p.created_at desc,lower(p.display_name)
  limit v_limit;
end;
$function$;

revoke all on function public.dcds_community_highlight_members(integer) from public,anon;
grant execute on function public.dcds_community_highlight_members(integer) to authenticated;

drop policy if exists "Members view recognition in their age cohort"
  on public.dcds_community_recognition_awards;
create policy "Members view recognition in their age cohort"
  on public.dcds_community_recognition_awards
  for select to authenticated
  using (
    status in ('published','archived')
    and (select private.dcds_community_has_current_rules())
    and exists (
      select 1 from public.dcds_community_access viewer
      where viewer.user_id=(select auth.uid())
        and viewer.status='active'
        and viewer.cohort=dcds_community_recognition_awards.cohort
    )
    and exists (
      select 1
      from public.dcds_community_profiles p
      join public.dcds_community_access owner_access
        on owner_access.user_id=p.user_id
       and owner_access.status='active'
       and owner_access.cohort=dcds_community_recognition_awards.cohort
      where p.user_id=dcds_community_recognition_awards.user_id
        and p.visibility in ('public','cohort')
        and (select private.dcds_profile_verified_age_cohort(p.user_id))
            = dcds_community_recognition_awards.cohort
    )
    and not (select private.dcds_community_member_blocked_from_viewer(dcds_community_recognition_awards.user_id))
  );

comment on function public.dcds_community_highlight_members(integer) is
  'Returns active Community members with approved DCDS public profiles in the viewer''s same active age cohort.';
comment on function public.dcds_community_highlight_achievements(integer) is
  'Returns only approved achievement posts from active Community members in the viewer''s same active age cohort.';
