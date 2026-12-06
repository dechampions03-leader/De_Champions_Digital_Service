-- DCDS Community overview, member-safe roster, message delivery/read receipts,
-- personal starred messages, and short-lived administrator status updates.
-- Additive only: existing messages, approvals, rooms and age-review records remain intact.

create table if not exists public.dcds_community_message_receipts (
  message_id uuid not null references public.dcds_community_messages(id) on delete cascade,
  room_id uuid not null references public.dcds_community_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  delivered_at timestamptz,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (message_id, user_id),
  check (read_at is null or delivered_at is not null)
);
create index if not exists dcds_community_message_receipts_room_user_idx
  on public.dcds_community_message_receipts(room_id, user_id, read_at);
alter table public.dcds_community_message_receipts enable row level security;
revoke all on public.dcds_community_message_receipts from anon, public;
grant select on public.dcds_community_message_receipts to authenticated;

drop policy if exists "Members read their own message receipts and authors read message info" on public.dcds_community_message_receipts;
create policy "Members read their own message receipts and authors read message info"
on public.dcds_community_message_receipts for select to authenticated
using (
  user_id = (select auth.uid())
  or exists (
    select 1
    from public.dcds_community_messages m
    join public.dcds_community_rooms r on r.id = m.room_id
    join public.dcds_community_access a
      on a.user_id = (select auth.uid()) and a.cohort = r.cohort and a.status = 'active'
    where m.id = message_id
      and (
        m.author_id = (select auth.uid())
        or (
          (select public.is_dcds_admin())
          and (select private.dcds_community_has_current_rules())
        )
      )
      and (
        (select public.is_dcds_admin())
        or (
          (select private.dcds_community_has_current_rules())
          and exists (
            select 1 from public.dcds_community_memberships cm
            where cm.room_id = r.id and cm.user_id = (select auth.uid()) and cm.status = 'active'
          )
        )
      )
  )
);

create or replace function public.dcds_community_mark_messages_delivered(
  p_room_id uuid,
  p_message_ids uuid[]
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := (select auth.uid());
  v_cohort text;
  v_count integer := 0;
begin
  if v_user is null then
    raise exception 'Sign in to update message delivery.' using errcode = '42501';
  end if;
  if coalesce(array_length(p_message_ids,1),0) = 0
     or array_length(p_message_ids,1) > 100 then
    return 0;
  end if;

  select r.cohort into v_cohort
  from public.dcds_community_rooms r
  join public.dcds_community_access a
    on a.user_id = v_user and a.cohort = r.cohort and a.status = 'active'
  where r.id = p_room_id and r.is_active;
  if v_cohort is null then
    raise exception 'Approved DCDS community access is required.' using errcode = '42501';
  end if;
  if not (select public.is_dcds_admin()) then
    if not (select private.dcds_community_has_current_rules()) or not exists (
      select 1 from public.dcds_community_memberships cm
      where cm.room_id = p_room_id and cm.user_id = v_user and cm.status = 'active'
    ) then
      raise exception 'Active membership in this room is required.' using errcode = '42501';
    end if;
  end if;

  insert into public.dcds_community_message_receipts(message_id,room_id,user_id,delivered_at)
  select m.id, m.room_id, v_user, now()
  from public.dcds_community_messages m
  where m.room_id = p_room_id
    and m.id = any(p_message_ids)
    and m.author_id <> v_user
    and m.status = 'visible'
    and not exists (
      select 1 from public.dcds_community_blocks b
      where (b.blocker_user_id = v_user and b.blocked_user_id = m.author_id)
         or (b.blocker_user_id = m.author_id and b.blocked_user_id = v_user)
    )
  on conflict (message_id,user_id) do update
    set delivered_at = coalesce(public.dcds_community_message_receipts.delivered_at, excluded.delivered_at),
        updated_at = now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;
revoke all on function public.dcds_community_mark_messages_delivered(uuid,uuid[]) from public, anon;
grant execute on function public.dcds_community_mark_messages_delivered(uuid,uuid[]) to authenticated;

create or replace function public.dcds_community_mark_messages_read(
  p_room_id uuid,
  p_message_ids uuid[]
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user uuid := (select auth.uid());
  v_cohort text;
  v_count integer := 0;
begin
  if v_user is null then
    raise exception 'Sign in to update message read status.' using errcode = '42501';
  end if;
  if coalesce(array_length(p_message_ids,1),0) = 0
     or array_length(p_message_ids,1) > 100 then
    return 0;
  end if;

  select r.cohort into v_cohort
  from public.dcds_community_rooms r
  join public.dcds_community_access a
    on a.user_id = v_user and a.cohort = r.cohort and a.status = 'active'
  where r.id = p_room_id and r.is_active;
  if v_cohort is null then
    raise exception 'Approved DCDS community access is required.' using errcode = '42501';
  end if;
  if not (select public.is_dcds_admin()) then
    if not (select private.dcds_community_has_current_rules()) or not exists (
      select 1 from public.dcds_community_memberships cm
      where cm.room_id = p_room_id and cm.user_id = v_user and cm.status = 'active'
    ) then
      raise exception 'Active membership in this room is required.' using errcode = '42501';
    end if;
  end if;

  insert into public.dcds_community_message_receipts(message_id,room_id,user_id,delivered_at,read_at)
  select m.id, m.room_id, v_user, now(), now()
  from public.dcds_community_messages m
  where m.room_id = p_room_id
    and m.id = any(p_message_ids)
    and m.author_id <> v_user
    and m.status = 'visible'
    and not exists (
      select 1 from public.dcds_community_blocks b
      where (b.blocker_user_id = v_user and b.blocked_user_id = m.author_id)
         or (b.blocker_user_id = m.author_id and b.blocked_user_id = v_user)
    )
  on conflict (message_id,user_id) do update
    set delivered_at = coalesce(public.dcds_community_message_receipts.delivered_at, excluded.delivered_at),
        read_at = coalesce(public.dcds_community_message_receipts.read_at, excluded.read_at),
        updated_at = now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;
revoke all on function public.dcds_community_mark_messages_read(uuid,uuid[]) from public, anon;
grant execute on function public.dcds_community_mark_messages_read(uuid,uuid[]) to authenticated;

create or replace function public.dcds_community_message_receipt_details(p_message_id uuid)
returns table (
  user_id uuid,
  display_name text,
  avatar_path text,
  delivery_state text,
  delivered_at timestamptz,
  read_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user uuid := (select auth.uid());
  v_room uuid;
  v_author uuid;
  v_cohort text;
begin
  if v_user is null then
    raise exception 'Sign in to view message information.' using errcode = '42501';
  end if;

  select m.room_id,m.author_id,r.cohort
    into v_room,v_author,v_cohort
  from public.dcds_community_messages m
  join public.dcds_community_rooms r on r.id = m.room_id
  where m.id = p_message_id and m.status = 'visible';
  if v_room is null then
    raise exception 'This message is no longer available.' using errcode = 'P0002';
  end if;
  if v_author <> v_user and not (select public.is_dcds_admin()) then
    raise exception 'Only the message author or an authorised administrator can view message information.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.dcds_community_access a
    where a.user_id = v_user and a.cohort = v_cohort and a.status = 'active'
  ) then
    raise exception 'Approved access to this age cohort is required.' using errcode = '42501';
  end if;
  if not (select public.is_dcds_admin()) and not (select private.dcds_community_has_current_rules()) then
    raise exception 'Accept the current Community Rules before viewing message information.' using errcode = '42501';
  end if;

  return query
  select cm.user_id,
         coalesce(nullif(profile.display_name,''),'DCDS member')::text,
         profile.avatar_path,
         case
           when receipt.read_at is not null then 'read'
           when receipt.delivered_at is not null then 'delivered'
           else 'sent'
         end::text,
         receipt.delivered_at,
         receipt.read_at
  from public.dcds_community_memberships cm
  join public.dcds_community_access access_row
    on access_row.user_id = cm.user_id
   and access_row.cohort = v_cohort
   and access_row.status = 'active'
  left join public.dcds_community_profiles profile on profile.user_id = cm.user_id
  left join public.dcds_community_message_receipts receipt
    on receipt.message_id = p_message_id and receipt.user_id = cm.user_id
  where cm.room_id = v_room
    and cm.status = 'active'
    and cm.user_id <> v_author
    and not exists (
      select 1 from public.dcds_community_blocks b
      where (b.blocker_user_id = cm.user_id and b.blocked_user_id = v_author)
         or (b.blocker_user_id = v_author and b.blocked_user_id = cm.user_id)
    )
  order by case when receipt.read_at is not null then 0 when receipt.delivered_at is not null then 1 else 2 end,
           lower(coalesce(profile.display_name,'DCDS member'));
end;
$function$;
revoke all on function public.dcds_community_message_receipt_details(uuid) from public, anon;
grant execute on function public.dcds_community_message_receipt_details(uuid) to authenticated;

create table if not exists public.dcds_community_message_stars (
  message_id uuid not null references public.dcds_community_messages(id) on delete cascade,
  room_id uuid not null references public.dcds_community_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id,user_id)
);
create index if not exists dcds_community_message_stars_user_idx
  on public.dcds_community_message_stars(user_id,created_at desc);
alter table public.dcds_community_message_stars enable row level security;
revoke all on public.dcds_community_message_stars from anon, public;
grant select, insert, delete on public.dcds_community_message_stars to authenticated;

drop policy if exists "Members manage their own starred community messages" on public.dcds_community_message_stars;
create policy "Members manage their own starred community messages"
on public.dcds_community_message_stars for all to authenticated
using (
  user_id = (select auth.uid())
  and exists (
    select 1
    from public.dcds_community_messages m
    join public.dcds_community_rooms r on r.id = m.room_id
    join public.dcds_community_access a
      on a.user_id = (select auth.uid()) and a.cohort = r.cohort and a.status = 'active'
    join public.dcds_community_memberships cm
      on cm.room_id = r.id and cm.user_id = (select auth.uid()) and cm.status = 'active'
    where m.id = message_id and m.status = 'visible'
      and (select private.dcds_community_has_current_rules())
  )
)
with check (
  user_id = (select auth.uid())
  and exists (
    select 1
    from public.dcds_community_messages m
    join public.dcds_community_rooms r on r.id = m.room_id
    join public.dcds_community_access a
      on a.user_id = (select auth.uid()) and a.cohort = r.cohort and a.status = 'active'
    join public.dcds_community_memberships cm
      on cm.room_id = r.id and cm.user_id = (select auth.uid()) and cm.status = 'active'
    where m.id = message_id and m.room_id = dcds_community_message_stars.room_id
      and m.status = 'visible' and r.is_active
      and (select private.dcds_community_has_current_rules())
      and not exists (
        select 1 from public.dcds_community_blocks b
        where (b.blocker_user_id = (select auth.uid()) and b.blocked_user_id = m.author_id)
           or (b.blocker_user_id = m.author_id and b.blocked_user_id = (select auth.uid()))
      )
  )
);

create or replace function public.dcds_community_member_summary()
returns table (
  cohort text,
  member_count bigint,
  visible_profile_count bigint,
  active_room_count bigint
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
begin
  if v_user is null then
    raise exception 'Sign in to view DCDS Community membership.' using errcode = '42501';
  end if;
  v_admin := coalesce((select public.is_dcds_admin()),false);
  select a.cohort into v_cohort
  from public.dcds_community_access a
  where a.user_id = v_user and a.status = 'active'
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
  select v_cohort,
         (select count(*) from public.dcds_community_access a where a.cohort=v_cohort and a.status='active'),
         (select count(*)
          from public.dcds_community_access a
          join public.dcds_community_profiles p on p.user_id=a.user_id
          where a.cohort=v_cohort and a.status='active'
            and p.visibility in ('public','cohort')
            and (select private.dcds_profile_verified_age_cohort(p.user_id))=v_cohort
            and not (select private.dcds_community_member_blocked_from_viewer(p.user_id))),
         (select count(*) from public.dcds_community_rooms r where r.cohort=v_cohort and r.is_active);
end;
$function$;
revoke all on function public.dcds_community_member_summary() from public, anon;
grant execute on function public.dcds_community_member_summary() to authenticated;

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
  select p.user_id,p.username,p.display_name,p.headline,p.avatar_path,
         badge.badge_code,leader.role_label,a.approved_at
  from public.dcds_community_access a
  join public.dcds_community_profiles p on p.user_id=a.user_id
  left join lateral (
    select br.badge_code
    from public.dcds_community_admin_badge_roles(array[p.user_id]) br
    limit 1
  ) badge on true
  left join lateral (
    select appointment.role_label
    from public.dcds_community_leader_appointments appointment
    where appointment.user_id=p.user_id
      and appointment.cohort=v_cohort
      and appointment.status='active'
    order by appointment.appointed_at desc
    limit 1
  ) leader on true
  where a.cohort=v_cohort
    and a.status='active'
    and p.visibility in ('public','cohort')
    and (select private.dcds_profile_verified_age_cohort(p.user_id))=v_cohort
    and not (select private.dcds_community_member_blocked_from_viewer(p.user_id))
  order by case when badge.badge_code is not null then 0 else 1 end,
           lower(p.display_name),p.user_id
  limit v_limit offset v_offset;
end;
$function$;
revoke all on function public.dcds_community_member_roster(integer,integer) from public, anon;
grant execute on function public.dcds_community_member_roster(integer,integer) to authenticated;

create table if not exists public.dcds_community_statuses (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users(id) on delete cascade,
  cohort text not null check (cohort in ('adult_18_plus','teen_13_17')),
  body text not null check (char_length(trim(body)) between 1 and 500),
  status text not null default 'visible' check (status in ('visible','hidden','removed')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  check (expires_at > created_at and expires_at <= created_at + interval '24 hours 5 minutes'),
  check (body !~* '(https?://|www\.|t\.me/|wa\.me/|bit\.ly/|tinyurl\.com)')
);
create index if not exists dcds_community_statuses_cohort_expiry_idx
  on public.dcds_community_statuses(cohort,expires_at desc)
  where status='visible';
alter table public.dcds_community_statuses enable row level security;
revoke all on public.dcds_community_statuses from anon, public;
grant select, insert, update, delete on public.dcds_community_statuses to authenticated;

drop policy if exists "Cohort members view active DCDS community statuses" on public.dcds_community_statuses;
create policy "Cohort members view active DCDS community statuses"
on public.dcds_community_statuses for select to authenticated
using (
  exists (
    select 1 from public.dcds_community_access a
    where a.user_id=(select auth.uid())
      and a.cohort=dcds_community_statuses.cohort
      and a.status='active'
  )
  and (
    (status='visible' and expires_at>now()
      and (select private.dcds_community_has_current_rules()))
    or author_id=(select auth.uid())
    or (select public.is_dcds_admin())
  )
  and not (select private.dcds_community_member_blocked_from_viewer(author_id))
);

drop policy if exists "DCDS admins publish cohort community statuses" on public.dcds_community_statuses;
create policy "DCDS admins publish cohort community statuses"
on public.dcds_community_statuses for insert to authenticated
with check (
  author_id=(select auth.uid())
  and (select public.is_dcds_admin())
  and exists (
    select 1 from public.dcds_community_access a
    where a.user_id=(select auth.uid())
      and a.cohort=dcds_community_statuses.cohort
      and a.status='active'
  )
  and status='visible'
  and expires_at>now()
  and expires_at<=now()+interval '24 hours 5 minutes'
);

drop policy if exists "DCDS admins manage cohort community statuses" on public.dcds_community_statuses;
create policy "DCDS admins manage cohort community statuses"
on public.dcds_community_statuses for update to authenticated
using (
  (select public.is_dcds_admin())
  and exists (
    select 1 from public.dcds_community_access a
    where a.user_id=(select auth.uid())
      and a.cohort=dcds_community_statuses.cohort
      and a.status='active'
  )
)
with check (
  (select public.is_dcds_admin())
  and exists (
    select 1 from public.dcds_community_access a
    where a.user_id=(select auth.uid())
      and a.cohort=dcds_community_statuses.cohort
      and a.status='active'
  )
);

drop policy if exists "DCDS admins remove cohort community statuses" on public.dcds_community_statuses;
create policy "DCDS admins remove cohort community statuses"
on public.dcds_community_statuses for delete to authenticated
using (
  (select public.is_dcds_admin())
  and exists (
    select 1 from public.dcds_community_access a
    where a.user_id=(select auth.uid())
      and a.cohort=dcds_community_statuses.cohort
      and a.status='active'
  )
);

comment on table public.dcds_community_message_receipts is
  'Per-member delivery and read receipts for visible messages in the member''s approved cohort room. Only message authors or authorised same-cohort admins can inspect other members'' receipts.';
comment on table public.dcds_community_message_stars is
  'Personal, cross-device saved messages. A star is private to the member who created it.';
comment on table public.dcds_community_statuses is
  'Short-lived text status updates visible for up to 24 hours only to active members of the matching age cohort. Publishing is restricted to DCDS administrators.';

do $publication$
begin
  if exists (select 1 from pg_publication where pubname='supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='dcds_community_message_receipts') then
      execute 'alter publication supabase_realtime add table public.dcds_community_message_receipts';
    end if;
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='dcds_community_statuses') then
      execute 'alter publication supabase_realtime add table public.dcds_community_statuses';
    end if;
  end if;
end;
$publication$;
