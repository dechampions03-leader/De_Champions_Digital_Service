-- DCDS Student Identity, cohort-safe learning journey, and Recognition Hall.
-- This extends the existing student/community profile row. It does not create another Auth account.

alter table public.dcds_community_profiles
  add column if not exists username text,
  add column if not exists profile_completed_at timestamptz,
  add column if not exists profile_onboarding_dismissed_at timestamptz,
  add column if not exists show_courses boolean not null default false,
  add column if not exists show_certificates boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.dcds_community_profiles'::regclass
      and conname = 'dcds_community_profiles_username_check'
  ) then
    alter table public.dcds_community_profiles
      add constraint dcds_community_profiles_username_check
      check (username is null or username ~ '^[a-z0-9][a-z0-9_]{2,29}$');
  end if;
end $$;

create unique index if not exists dcds_community_profiles_username_lower_idx
  on public.dcds_community_profiles (lower(username))
  where username is not null;

-- Students may save a private identity profile as soon as they have a verified
-- DCDS account. Community visibility still requires separate membership and admin approval.
drop policy if exists "Students create own community profile"
  on public.dcds_community_profiles;
create policy "Verified students create own private identity profile"
  on public.dcds_community_profiles
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and visibility in ('private','pending_review')
    and (
      visibility = 'private'
      or exists (
        select 1 from public.dcds_community_access a
        where a.user_id = (select auth.uid()) and a.status = 'active'
      )
    )
    and (avatar_path is null or avatar_path like ((select auth.uid())::text || '/%'))
  );

drop policy if exists "Students update own community profile"
  on public.dcds_community_profiles;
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
      and visibility in ('private','pending_review','cohort')
      and (avatar_path is null or avatar_path like ((select auth.uid())::text || '/%'))
    )
  );

create or replace function private.dcds_community_profile_visibility_guard()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if coalesce((select public.is_dcds_admin()), false) then
    return new;
  end if;

  if new.user_id is distinct from (select auth.uid()) then
    raise exception 'Students may only edit their own DCDS identity profile.'
      using errcode = '42501';
  end if;

  if new.avatar_path is not null
     and new.avatar_path not like (select auth.uid())::text || '/%' then
    raise exception 'Profile image paths must belong to the signed-in student.'
      using errcode = '42501';
  end if;

  if new.visibility = 'cohort' and (tg_op = 'INSERT' or old.visibility <> 'cohort') then
    raise exception 'A DCDS administrator must approve cohort profile visibility.'
      using errcode = '42501';
  end if;

  if new.visibility = 'pending_review'
     and not exists (
       select 1 from public.dcds_community_access a
       where a.user_id = (select auth.uid()) and a.status = 'active'
     ) then
    raise exception 'Active DCDS Community access is required before requesting cohort visibility.'
      using errcode = '42501';
  end if;

  return new;
end;
$function$;

drop trigger if exists dcds_community_profile_visibility_guard
  on public.dcds_community_profiles;
create trigger dcds_community_profile_visibility_guard
  before insert or update on public.dcds_community_profiles
  for each row execute function private.dcds_community_profile_visibility_guard();

revoke all on function private.dcds_community_profile_visibility_guard()
  from public, anon, authenticated;

-- Username availability reveals only a boolean and never exposes another member's record.
create or replace function public.dcds_student_username_available(p_username text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select
    (select auth.uid()) is not null
    and p_username ~ '^[a-z0-9][a-z0-9_]{2,29}$'
    and not exists (
      select 1
      from public.dcds_community_profiles p
      where lower(p.username) = lower(p_username)
        and p.user_id <> (select auth.uid())
    );
$function$;

revoke all on function public.dcds_student_username_available(text) from public, anon;
grant execute on function public.dcds_student_username_available(text) to authenticated;

-- A profile link resolves only to an approved member in the viewer's own age cohort.
create or replace function public.dcds_community_profile_by_username(p_username text)
returns table (
  username text,
  display_name text,
  headline text,
  bio text,
  skill_tags text[],
  interest_tags text[],
  avatar_path text,
  member_since timestamptz,
  show_courses boolean,
  show_certificates boolean
)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  v_viewer uuid := (select auth.uid());
  v_cohort text;
begin
  if v_viewer is null then
    raise exception 'Sign in to view a DCDS student profile.' using errcode = '42501';
  end if;

  if not coalesce((select private.dcds_community_has_current_rules()), false) then
    raise exception 'Accept the current DCDS Community Rules before viewing profiles.'
      using errcode = '42501';
  end if;

  select a.cohort into v_cohort
  from public.dcds_community_access a
  where a.user_id = v_viewer and a.status = 'active';

  if v_cohort is null then
    raise exception 'Active DCDS Community access is required.' using errcode = '42501';
  end if;

  return query
  select p.username, p.display_name, p.headline, p.bio,
         p.skill_tags, p.interest_tags, p.avatar_path,
         p.created_at, p.show_courses, p.show_certificates
  from public.dcds_community_profiles p
  join public.dcds_community_access owner_access
    on owner_access.user_id = p.user_id
   and owner_access.status = 'active'
   and owner_access.cohort = v_cohort
  where lower(p.username) = lower(p_username)
    and p.visibility = 'cohort'
  limit 1;
end;
$function$;

revoke all on function public.dcds_community_profile_by_username(text) from public, anon;
grant execute on function public.dcds_community_profile_by_username(text) to authenticated;

-- Learning journey is an allow-listed summary. It never returns IDs, contact data,
-- certificate numbers, attachments, or revoked certificates.
create or replace function public.dcds_community_profile_learning_journey(p_username text)
returns table (
  item_type text,
  display_title text,
  activity_at timestamptz,
  item_status text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_viewer uuid := (select auth.uid());
  v_target uuid;
  v_viewer_cohort text;
  v_target_cohort text;
  v_show_courses boolean;
  v_show_certificates boolean;
begin
  if v_viewer is null then
    raise exception 'Sign in to view a DCDS learning journey.' using errcode = '42501';
  end if;

  if not coalesce((select private.dcds_community_has_current_rules()), false) then
    raise exception 'Accept the current DCDS Community Rules before viewing learning journeys.'
      using errcode = '42501';
  end if;

  select a.cohort into v_viewer_cohort
  from public.dcds_community_access a
  where a.user_id = v_viewer and a.status = 'active';

  if v_viewer_cohort is null then
    raise exception 'Active DCDS Community access is required.' using errcode = '42501';
  end if;

  select p.user_id, p.show_courses, p.show_certificates, a.cohort
    into v_target, v_show_courses, v_show_certificates, v_target_cohort
  from public.dcds_community_profiles p
  join public.dcds_community_access a
    on a.user_id = p.user_id and a.status = 'active'
  where lower(p.username) = lower(p_username)
    and p.visibility = 'cohort'
  limit 1;

  if v_target is null or v_target_cohort <> v_viewer_cohort then
    raise exception 'This student profile is not available in your DCDS age cohort.'
      using errcode = '42501';
  end if;

  return query
  select 'course'::text, c.title::text, e.created_at, 'Enrolled'::text
  from public.enrollments e
  join public.courses c on c.id = e.course_id
  where v_show_courses and e.user_id = v_target

  union all

  select 'certificate'::text, c.title::text, cert.issued_at, 'Verified certificate'::text
  from public.certificates cert
  join public.courses c on c.id = cert.course_id
  where v_show_certificates
    and cert.user_id = v_target
    and cert.status in ('issued','admin_verified')

  order by 3 desc nulls last
  limit 100;
end;
$function$;

revoke all on function public.dcds_community_profile_learning_journey(text) from public, anon;
grant execute on function public.dcds_community_profile_learning_journey(text) to authenticated;

create table if not exists public.dcds_community_recognition_awards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  cohort text not null check (cohort in ('teen_13_17','adult_18_plus')),
  award_type text not null check (award_type in (
    'Member of the Month',
    'Top Creator',
    'Rising Creator',
    'Community Helper',
    'Outstanding Achievement'
  )),
  period_label text not null check (char_length(trim(period_label)) between 3 and 60),
  description text not null default '' check (char_length(trim(description)) <= 500),
  status text not null default 'published' check (status in ('published','archived')),
  awarded_by uuid not null references auth.users(id) on delete restrict,
  awarded_at timestamptz not null default now()
);

create unique index if not exists dcds_community_recognition_unique_award
  on public.dcds_community_recognition_awards(user_id, cohort, award_type, period_label);

create index if not exists dcds_community_recognition_archive_idx
  on public.dcds_community_recognition_awards(cohort, awarded_at desc);

alter table public.dcds_community_recognition_awards enable row level security;
revoke all on table public.dcds_community_recognition_awards from anon, authenticated;
grant select, insert, update, delete on table public.dcds_community_recognition_awards to authenticated;

drop policy if exists "DCDS admins manage community recognition awards"
  on public.dcds_community_recognition_awards;
create policy "DCDS admins manage community recognition awards"
  on public.dcds_community_recognition_awards
  for all to authenticated
  using ((select public.is_dcds_admin()))
  with check ((select public.is_dcds_admin()));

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
      where viewer.user_id = (select auth.uid())
        and viewer.status = 'active'
        and viewer.cohort = dcds_community_recognition_awards.cohort
    )
    and exists (
      select 1 from public.dcds_community_profiles p
      join public.dcds_community_access owner_access
        on owner_access.user_id = p.user_id
       and owner_access.status = 'active'
       and owner_access.cohort = dcds_community_recognition_awards.cohort
      where p.user_id = dcds_community_recognition_awards.user_id
        and p.visibility = 'cohort'
    )
  );

create or replace function private.dcds_community_recognition_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_cohort text;
begin
  if not coalesce((select public.is_dcds_admin()), false) then
    raise exception 'Only authorised DCDS administrators may manage recognition awards.'
      using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    new.awarded_by := (select auth.uid());
    new.awarded_at := now();
  end if;

  if new.status = 'published' then
    select a.cohort into v_cohort
    from public.dcds_community_access a
    where a.user_id = new.user_id and a.status = 'active';

    if v_cohort is null or v_cohort <> new.cohort then
      raise exception 'An award recipient must have active community access in the same cohort.';
    end if;

    if not exists (
      select 1 from public.dcds_community_profiles p
      where p.user_id = new.user_id and p.visibility = 'cohort'
    ) then
      raise exception 'An award recipient must have an approved cohort-visible profile.';
    end if;
  end if;

  return new;
end;
$function$;

revoke all on function private.dcds_community_recognition_guard()
  from public, anon, authenticated;

drop trigger if exists dcds_community_recognition_guard
  on public.dcds_community_recognition_awards;
create trigger dcds_community_recognition_guard
  before insert or update on public.dcds_community_recognition_awards
  for each row execute function private.dcds_community_recognition_guard();

create or replace function public.dcds_community_recognition_hall(p_limit integer default 30)
returns table (
  award_id uuid,
  username text,
  display_name text,
  avatar_path text,
  cohort text,
  award_type text,
  period_label text,
  description text,
  award_status text,
  awarded_at timestamptz
)
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_cohort text;
  v_limit integer := greatest(1, least(coalesce(p_limit, 30), 100));
begin
  if v_user_id is null then
    raise exception 'Sign in to view the DCDS Recognition Hall.' using errcode = '42501';
  end if;

  if not coalesce((select private.dcds_community_has_current_rules()), false) then
    raise exception 'Accept the current DCDS Community Rules before viewing recognition.'
      using errcode = '42501';
  end if;

  select a.cohort into v_cohort
  from public.dcds_community_access a
  where a.user_id = v_user_id and a.status = 'active';

  if v_cohort is null then
    raise exception 'Active DCDS Community access is required.' using errcode = '42501';
  end if;

  return query
  select award.id, profile.username, profile.display_name, profile.avatar_path,
         award.cohort, award.award_type, award.period_label, award.description,
         award.status, award.awarded_at
  from public.dcds_community_recognition_awards award
  join public.dcds_community_profiles profile on profile.user_id = award.user_id
  where award.cohort = v_cohort
    and award.status in ('published','archived')
    and profile.visibility = 'cohort'
  order by award.awarded_at desc
  limit v_limit;
end;
$function$;

revoke all on function public.dcds_community_recognition_hall(integer) from public, anon;
grant execute on function public.dcds_community_recognition_hall(integer) to authenticated;

comment on table public.dcds_community_recognition_awards is
  'DCDS administrator-issued monthly and special recognition awards. Recognition only; no permissions are granted.';
comment on function public.dcds_community_profile_learning_journey(text) is
  'Returns course titles and valid issued certificate course titles only when the approved profile owner opted in. The caller must be an active member of the same accepted age cohort.';
