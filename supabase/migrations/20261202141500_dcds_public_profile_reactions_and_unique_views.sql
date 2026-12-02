-- DCDS public student profiles: private emoji reactions + unique profile visits.
-- View identities and reactor identities are never readable from the client.

create table if not exists public.dcds_community_profile_metrics (
  profile_user_id uuid primary key references public.dcds_community_profiles(user_id) on delete cascade,
  view_count bigint not null default 0 check (view_count >= 0),
  reaction_counts jsonb not null default '{}'::jsonb check (jsonb_typeof(reaction_counts) = 'object'),
  updated_at timestamptz not null default pg_catalog.now()
);

create table if not exists public.dcds_community_profile_views (
  profile_user_id uuid not null references public.dcds_community_profiles(user_id) on delete cascade,
  viewer_user_id uuid not null references auth.users(id) on delete cascade,
  viewed_at timestamptz not null default pg_catalog.now(),
  primary key (profile_user_id, viewer_user_id)
);

create table if not exists public.dcds_community_profile_reactions (
  profile_user_id uuid not null references public.dcds_community_profiles(user_id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reaction_type text not null check (reaction_type = any (array[
    '💕','✅','🙏','😨','😃','🥺','🙂','😭','🚀','😘','🟣','💖',
    '🤔','🫵','😌','🥱','🤣','😏','🥲','🥹','😔','😛','🫡','😐','😜','😝'
  ]::text[])),
  created_at timestamptz not null default pg_catalog.now(),
  primary key (profile_user_id, user_id)
);

create index if not exists dcds_community_profile_reactions_user_idx
  on public.dcds_community_profile_reactions(user_id, created_at desc);

alter table public.dcds_community_profile_metrics enable row level security;
alter table public.dcds_community_profile_views enable row level security;
alter table public.dcds_community_profile_reactions enable row level security;

revoke all on public.dcds_community_profile_metrics from public, anon, authenticated;
grant select on public.dcds_community_profile_metrics to authenticated;
revoke all on public.dcds_community_profile_views from public, anon, authenticated;
grant insert on public.dcds_community_profile_views to authenticated;
revoke all on public.dcds_community_profile_reactions from public, anon, authenticated;

drop policy if exists "Verified same-age members view profile engagement totals" on public.dcds_community_profile_metrics;
create policy "Verified same-age members view profile engagement totals"
on public.dcds_community_profile_metrics for select to authenticated
using (
  exists (
    select 1 from public.dcds_community_profiles p
    where p.user_id = dcds_community_profile_metrics.profile_user_id
      and p.visibility in ('public','cohort')
      and (select private.dcds_profile_verified_age_cohort(p.user_id))
          = (select private.dcds_profile_verified_age_cohort((select auth.uid())))
      and (select private.dcds_profile_verified_age_cohort(p.user_id)) is not null
      and not (select private.dcds_community_member_blocked_from_viewer(p.user_id))
  )
);

drop policy if exists "Verified same-age members record unique profile visits" on public.dcds_community_profile_views;
create policy "Verified same-age members record unique profile visits"
on public.dcds_community_profile_views for insert to authenticated
with check (
  viewer_user_id = (select auth.uid())
  and profile_user_id <> (select auth.uid())
  and (select private.dcds_profile_verified_age_cohort((select auth.uid()))) is not null
  and exists (
    select 1 from public.dcds_community_profiles p
    where p.user_id = dcds_community_profile_views.profile_user_id
      and p.visibility in ('public','cohort')
      and (select private.dcds_profile_verified_age_cohort(p.user_id))
          = (select private.dcds_profile_verified_age_cohort((select auth.uid())))
      and not (select private.dcds_community_member_blocked_from_viewer(p.user_id))
  )
);

create or replace function private.dcds_increment_community_profile_view_count()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  insert into public.dcds_community_profile_metrics(profile_user_id, view_count)
  values (new.profile_user_id, 1)
  on conflict (profile_user_id) do update set
    view_count = public.dcds_community_profile_metrics.view_count + 1,
    updated_at = pg_catalog.now();
  return new;
end;
$function$;
revoke all on function private.dcds_increment_community_profile_view_count() from public, anon, authenticated;

drop trigger if exists dcds_community_profile_view_count_after_insert on public.dcds_community_profile_views;
create trigger dcds_community_profile_view_count_after_insert
after insert on public.dcds_community_profile_views
for each row execute function private.dcds_increment_community_profile_view_count();

create or replace function private.dcds_update_community_profile_reaction_counts()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare
  v_profile_id uuid;
  v_reaction text;
  v_count bigint;
begin
  if tg_op = 'INSERT' then
    v_profile_id := new.profile_user_id;
    v_reaction := new.reaction_type;
    insert into public.dcds_community_profile_metrics(profile_user_id, reaction_counts)
    values (v_profile_id, pg_catalog.jsonb_build_object(v_reaction, 1))
    on conflict (profile_user_id) do update set
      reaction_counts = coalesce(public.dcds_community_profile_metrics.reaction_counts, '{}'::jsonb)
        || pg_catalog.jsonb_build_object(
          v_reaction,
          coalesce((public.dcds_community_profile_metrics.reaction_counts ->> v_reaction)::bigint, 0) + 1
        ),
      updated_at = pg_catalog.now();
    return new;
  end if;

  v_profile_id := old.profile_user_id;
  v_reaction := old.reaction_type;
  select coalesce((m.reaction_counts ->> v_reaction)::bigint, 0)
    into v_count
  from public.dcds_community_profile_metrics m
  where m.profile_user_id = v_profile_id
  for update;

  if found then
    if v_count <= 1 then
      update public.dcds_community_profile_metrics
      set reaction_counts = coalesce(reaction_counts, '{}'::jsonb) - v_reaction,
          updated_at = pg_catalog.now()
      where profile_user_id = v_profile_id;
    else
      update public.dcds_community_profile_metrics
      set reaction_counts = pg_catalog.jsonb_set(
            coalesce(reaction_counts, '{}'::jsonb),
            array[v_reaction],
            pg_catalog.to_jsonb(v_count - 1),
            true
          ),
          updated_at = pg_catalog.now()
      where profile_user_id = v_profile_id;
    end if;
  end if;
  return old;
end;
$function$;
revoke all on function private.dcds_update_community_profile_reaction_counts() from public, anon, authenticated;

drop trigger if exists dcds_community_profile_reaction_count_change on public.dcds_community_profile_reactions;
create trigger dcds_community_profile_reaction_count_change
after insert or delete on public.dcds_community_profile_reactions
for each row execute function private.dcds_update_community_profile_reaction_counts();

create or replace function public.dcds_set_community_profile_reaction(p_username text, p_reaction text)
returns text language plpgsql volatile security definer set search_path = ''
as $function$
declare
  v_viewer uuid := (select auth.uid());
  v_viewer_cohort text;
  v_profile_id uuid;
  v_existing text;
begin
  if v_viewer is null then
    raise exception 'Sign in with your verified DCDS account to react to a profile.' using errcode = '42501';
  end if;
  v_viewer_cohort := (select private.dcds_profile_verified_age_cohort(v_viewer));
  if v_viewer_cohort is null then
    raise exception 'Complete DCDS age verification before reacting to profiles.' using errcode = '42501';
  end if;
  if p_reaction is not null and p_reaction <> all (array[
    '💕','✅','🙏','😨','😃','🥺','🙂','😭','🚀','😘','🟣','💖',
    '🤔','🫵','😌','🥱','🤣','😏','🥲','🥹','😔','😛','🫡','😐','😜','😝'
  ]::text[]) then
    raise exception 'Choose a reaction from the DCDS emoji bank.' using errcode = '22023';
  end if;

  select p.user_id into v_profile_id
  from public.dcds_community_profiles p
  where lower(p.username) = lower(pg_catalog.btrim(p_username))
    and p.visibility in ('public','cohort')
    and (select private.dcds_profile_verified_age_cohort(p.user_id)) = v_viewer_cohort
    and not (select private.dcds_community_member_blocked_from_viewer(p.user_id))
  limit 1;

  if v_profile_id is null then
    raise exception 'This profile is not available to your verified DCDS age group.' using errcode = '42501';
  end if;
  if v_profile_id = v_viewer then
    raise exception 'You cannot react to your own DCDS profile.' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_profile_id::text || ':' || v_viewer::text, 0)
  );
  select r.reaction_type into v_existing
  from public.dcds_community_profile_reactions r
  where r.profile_user_id = v_profile_id and r.user_id = v_viewer
  for update;

  delete from public.dcds_community_profile_reactions
  where profile_user_id = v_profile_id and user_id = v_viewer;
  if p_reaction is null or p_reaction = v_existing then
    return null;
  end if;

  insert into public.dcds_community_profile_reactions(profile_user_id, user_id, reaction_type)
  values (v_profile_id, v_viewer, p_reaction);
  return p_reaction;
end;
$function$;
revoke all on function public.dcds_set_community_profile_reaction(text, text) from public, anon;
grant execute on function public.dcds_set_community_profile_reaction(text, text) to authenticated;

create or replace function public.dcds_community_profile_engagement(p_username text)
returns table(profile_user_id uuid, view_count bigint, reaction_counts jsonb, viewer_reaction text)
language plpgsql stable security definer set search_path = ''
as $function$
declare
  v_viewer uuid := (select auth.uid());
  v_viewer_cohort text;
  v_profile_id uuid;
begin
  if v_viewer is null then
    raise exception 'Sign in with your verified DCDS account to view profile engagement.' using errcode = '42501';
  end if;
  v_viewer_cohort := (select private.dcds_profile_verified_age_cohort(v_viewer));
  if v_viewer_cohort is null then
    raise exception 'Complete DCDS age verification before viewing profile engagement.' using errcode = '42501';
  end if;

  select p.user_id into v_profile_id
  from public.dcds_community_profiles p
  where lower(p.username) = lower(pg_catalog.btrim(p_username))
    and p.visibility in ('public','cohort')
    and (select private.dcds_profile_verified_age_cohort(p.user_id)) = v_viewer_cohort
    and not (select private.dcds_community_member_blocked_from_viewer(p.user_id))
  limit 1;
  if v_profile_id is null then
    raise exception 'This profile is not available to your verified DCDS age group.' using errcode = '42501';
  end if;

  return query
  select v_profile_id, coalesce(m.view_count, 0::bigint),
         coalesce(m.reaction_counts, '{}'::jsonb), r.reaction_type
  from (select 1) as seed
  left join public.dcds_community_profile_metrics m on m.profile_user_id = v_profile_id
  left join public.dcds_community_profile_reactions r
    on r.profile_user_id = v_profile_id and r.user_id = v_viewer;
end;
$function$;
revoke all on function public.dcds_community_profile_engagement(text) from public, anon;
grant execute on function public.dcds_community_profile_engagement(text) to authenticated;

comment on table public.dcds_community_profile_metrics is
  'Aggregate unique profile views and emoji reaction totals. Contains no viewer or reactor identities.';
comment on table public.dcds_community_profile_views is
  'Private lifetime-unique DCDS public-profile visits. Viewer identities are not readable by clients.';
comment on table public.dcds_community_profile_reactions is
  'Private one-reaction-per-member records for age-matched DCDS public profiles.';
comment on function public.dcds_community_profile_engagement(text) is
  'Returns only aggregate engagement counts and the signed-in viewer own reaction for a visible same-age DCDS profile.';
comment on function public.dcds_set_community_profile_reaction(text, text) is
  'Toggles one DCDS emoji reaction per verified same-age member per profile while respecting blocks.';

do $publication$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public'
      and tablename='dcds_community_profile_metrics'
  ) then
    alter publication supabase_realtime add table public.dcds_community_profile_metrics;
  end if;
end;
$publication$;
