-- DCDS Community Lounge: emoji reactions and unique member post views.
-- Views are recorded only after an approved post is visibly on screen.
-- The view-event table never exposes viewer identities; only an aggregate count is readable.

alter table public.dcds_community_post_reactions
  drop constraint if exists dcds_community_post_reactions_reaction_type_check,
  add constraint dcds_community_post_reactions_reaction_type_check
    check (reaction_type = any (array[
      'helpful','celebrate','support',
      '💕','✅','🙏','😨','😃','🥺','🙂','😭','🚀','😘','🟣','💖',
      '🤔','🫵','😌','🥱','🤣','😏','🥲','🥹','😔','😛','🫡','😐','😜','😝'
    ]::text[]));

-- Keep exactly one current reaction per member per post.
-- Existing reactions are retained; this unique index is safe because the existing
-- Development and Production reaction tables were verified to contain no rows.
create unique index if not exists dcds_community_post_reactions_one_per_member_idx
  on public.dcds_community_post_reactions(post_id,user_id);

create table if not exists public.dcds_community_post_metrics (
  post_id uuid primary key references public.dcds_community_posts(id) on delete cascade,
  view_count bigint not null default 0 check (view_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.dcds_community_post_views (
  post_id uuid not null references public.dcds_community_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key(post_id,user_id)
);

create index if not exists dcds_community_post_views_user_idx
  on public.dcds_community_post_views(user_id,viewed_at desc);

alter table public.dcds_community_post_metrics enable row level security;
alter table public.dcds_community_post_views enable row level security;

revoke all on public.dcds_community_post_metrics from public,anon,authenticated;
grant select on public.dcds_community_post_metrics to authenticated;

revoke all on public.dcds_community_post_views from public,anon,authenticated;
grant insert on public.dcds_community_post_views to authenticated;

drop policy if exists "Eligible members view aggregate post metrics"
  on public.dcds_community_post_metrics;
create policy "Eligible members view aggregate post metrics"
on public.dcds_community_post_metrics for select to authenticated
using (
  (select public.is_dcds_admin())
  or (
    (select private.dcds_community_has_current_rules())
    and exists (
      select 1
      from public.dcds_community_posts p
      join public.dcds_community_memberships m on m.room_id=p.room_id
      where p.id=dcds_community_post_metrics.post_id
        and p.status='approved'
        and m.user_id=(select auth.uid())
        and m.status='active'
        and not (select private.dcds_community_member_blocked_from_viewer(p.author_id))
    )
  )
);

drop policy if exists "Eligible unblocked members record unique post views"
  on public.dcds_community_post_views;
create policy "Eligible unblocked members record unique post views"
on public.dcds_community_post_views for insert to authenticated
with check (
  user_id=(select auth.uid())
  and (select private.dcds_community_has_current_rules())
  and exists (
    select 1
    from public.dcds_community_posts p
    join public.dcds_community_memberships m on m.room_id=p.room_id
    where p.id=dcds_community_post_views.post_id
      and p.status='approved'
      and p.author_id<>(select auth.uid())
      and m.user_id=(select auth.uid())
      and m.status='active'
      and not (select private.dcds_community_member_blocked_from_viewer(p.author_id))
  )
);

create or replace function private.dcds_increment_community_post_view_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.dcds_community_post_metrics(post_id,view_count)
  values (new.post_id,1)
  on conflict (post_id)
  do update set
    view_count=public.dcds_community_post_metrics.view_count+1,
    updated_at=pg_catalog.now();
  return new;
end;
$function$;

revoke all on function private.dcds_increment_community_post_view_count() from public,anon,authenticated;

drop trigger if exists dcds_community_post_view_count_after_insert
  on public.dcds_community_post_views;
create trigger dcds_community_post_view_count_after_insert
after insert on public.dcds_community_post_views
for each row execute function private.dcds_increment_community_post_view_count();

create or replace function public.dcds_set_community_post_reaction(
  p_post_id uuid,
  p_reaction text
)
returns text
language plpgsql
volatile
security invoker
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_existing text;
begin
  if v_user_id is null then
    raise exception 'Sign in to react to a DCDS community post.' using errcode='42501';
  end if;

  if p_reaction is not null and p_reaction <> all (array[
    '💕','✅','🙏','😨','😃','🥺','🙂','😭','🚀','😘','🟣','💖',
    '🤔','🫵','😌','🥱','🤣','😏','🥲','🥹','😔','😛','🫡','😐','😜','😝'
  ]::text[]) then
    raise exception 'Choose a reaction from the DCDS emoji bank.' using errcode='22023';
  end if;

  if not (select private.dcds_community_has_current_rules())
     or not exists (
       select 1
       from public.dcds_community_posts p
       join public.dcds_community_memberships m on m.room_id=p.room_id
       where p.id=p_post_id
         and p.status='approved'
         and m.user_id=v_user_id
         and m.status='active'
         and not (select private.dcds_community_member_blocked_from_viewer(p.author_id))
     ) then
    raise exception 'This post is not available for reactions in your DCDS community.' using errcode='42501';
  end if;

  select r.reaction_type into v_existing
  from public.dcds_community_post_reactions r
  where r.post_id=p_post_id and r.user_id=v_user_id
  order by r.created_at desc
  limit 1;

  delete from public.dcds_community_post_reactions
  where post_id=p_post_id and user_id=v_user_id;

  if p_reaction is null or p_reaction=v_existing then
    return null;
  end if;

  insert into public.dcds_community_post_reactions(post_id,user_id,reaction_type)
  values (p_post_id,v_user_id,p_reaction);

  return p_reaction;
end;
$function$;

revoke all on function public.dcds_set_community_post_reaction(uuid,text) from public,anon;
grant execute on function public.dcds_set_community_post_reaction(uuid,text) to authenticated;

comment on table public.dcds_community_post_metrics is
  'Aggregate unique member view counts for approved DCDS Community Lounge posts. Does not expose viewer identities.';
comment on table public.dcds_community_post_views is
  'Private deduplicated post-view events; only the aggregate counter is readable by eligible cohort members.';
comment on function public.dcds_set_community_post_reaction(uuid,text) is
  'Atomically toggles one emoji reaction per member per approved post, respecting DCDS membership and block rules.';

do $publication$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname='supabase_realtime'
      and schemaname='public'
      and tablename='dcds_community_post_metrics'
  ) then
    alter publication supabase_realtime
      add table public.dcds_community_post_metrics;
  end if;
end;
$publication$;
