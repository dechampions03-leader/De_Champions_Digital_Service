-- DCDS member milestone ladder and once-only celebration history.
-- Milestones are driven by the verified DCDS account aggregate, not demo numbers.

create table if not exists public.dcds_member_milestone_catalog (
  target_value bigint primary key check (target_value > 0),
  sort_order integer not null unique,
  milestone_label text not null,
  celebration_title text not null,
  celebration_message text not null,
  celebration_emoji text not null default '🎉',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.dcds_member_milestone_catalog
  (target_value,sort_order,milestone_label,celebration_title,celebration_message,celebration_emoji)
values
(100,1,'First 100 members','Our First 100','DCDS has reached its first 100 verified members. Every learner, creator and supporter helped build this milestone.','🎉'),
(1000,2,'1,000 members','A Thousand Strong','DCDS has reached 1,000 verified members. Our community of learning and creativity is growing stronger.','🎉'),
(10000,3,'10,000 members','Ten Thousand Strong','10,000 verified members! DCDS is growing into an even bigger home for digital skills and innovation.','🎉'),
(100000,4,'100,000 members','The 100K Celebration','DCDS has reached 100,000 verified members. A remarkable community milestone worth celebrating together.','🎉'),
(500000,5,'500,000 members','Half a Million Members','Half a million verified members! Thank you for helping DCDS reach this extraordinary milestone.','🎉'),
(1000000,6,'1 million members','One Million Strong','One million verified DCDS members. A landmark achievement for our global learning community.','🎉'),
(5000000,7,'5 million members','Five Million and Growing','DCDS has reached five million verified members. Our shared journey continues to inspire.','🎉'),
(10000000,8,'10 million members','Ten Million Strong','Ten million verified members! DCDS is building a remarkable global community.','🎉'),
(25000000,9,'25 million members','25 Million Milestone','Twenty-five million verified members. Thank you for being part of the DCDS story.','🎉'),
(50000000,10,'50 million members','50 Million Milestone','Fifty million verified members. The DCDS community continues to grow.','🎉'),
(100000000,11,'100 million members','100 Million Strong','One hundred million verified members. A historic DCDS community achievement.','🎉'),
(500000000,12,'500 million members','Half a Billion Members','Half a billion verified members. What an extraordinary DCDS milestone.','🎉'),
(1000000000,13,'1 billion members','One Billion Strong','One billion verified members. DCDS has reached a truly global milestone.','🎉'),
(5000000000,14,'5 billion members','Five Billion Milestone','Five billion verified members. A landmark in the DCDS global journey.','🎉'),
(10000000000,15,'10 billion members','Ten Billion Milestone','Ten billion verified members. The DCDS journey reaches another extraordinary level.','🎉'),
(25000000000,16,'25 billion members','25 Billion Milestone','Twenty-five billion verified members. Thank you for growing with DCDS.','🎉'),
(50000000000,17,'50 billion members','50 Billion Milestone','Fifty billion verified members. Our community journey continues.','🎉'),
(100000000000,18,'100 billion members','100 Billion Strong','One hundred billion verified members. A remarkable milestone for DCDS.','🎉'),
(500000000000,19,'500 billion members','Half a Trillion Members','Half a trillion verified members. An extraordinary DCDS milestone.','🎉'),
(1000000000000,20,'1 trillion members','One Trillion Strong','One trillion verified members. DCDS celebrates another landmark in its journey.','🎉'),
(5000000000000,21,'5 trillion members','Five Trillion Milestone','Five trillion verified members. Thank you for being part of this journey.','🎉'),
(10000000000000,22,'10 trillion members','Ten Trillion Milestone','Ten trillion verified members. DCDS keeps reaching for new horizons.','🎉'),
(25000000000000,23,'25 trillion members','25 Trillion Milestone','Twenty-five trillion verified members. A new chapter in the DCDS journey.','🎉'),
(50000000000000,24,'50 trillion members','50 Trillion Milestone','Fifty trillion verified members. DCDS celebrates this extraordinary achievement.','🎉'),
(100000000000000,25,'100 trillion members','100 Trillion Strong','One hundred trillion verified members. Another historic DCDS milestone.','🎉'),
(500000000000000,26,'500 trillion members','Half a Quadrillion','Half a quadrillion verified members. The DCDS story reaches another landmark.','🎉'),
(1000000000000000,27,'1 quadrillion members','One Quadrillion Strong','One quadrillion verified members. DCDS celebrates another major milestone.','🎉'),
(5000000000000000,28,'5 quadrillion members','Five Quadrillion Milestone','Five quadrillion verified members. Our journey continues beyond imagination.','🎉'),
(10000000000000000,29,'10 quadrillion members','Ten Quadrillion Milestone','Ten quadrillion verified members. DCDS celebrates continued growth.','🎉'),
(100000000000000000,30,'100 quadrillion members','100 Quadrillion Milestone','One hundred quadrillion verified members. A landmark in the DCDS story.','🎉'),
(500000000000000000,31,'500 quadrillion members','Half a Quintillion','Half a quintillion verified members. DCDS celebrates an extraordinary achievement.','🎉'),
(1000000000000000000,32,'1 quintillion members','One Quintillion Strong','One quintillion verified members. A landmark celebration in the DCDS journey.','🎉')
on conflict (target_value) do update
set sort_order=excluded.sort_order,
    milestone_label=excluded.milestone_label,
    celebration_title=excluded.celebration_title,
    celebration_message=excluded.celebration_message,
    celebration_emoji=excluded.celebration_emoji,
    is_active=true;

create table if not exists public.dcds_member_milestone_events (
  id uuid primary key default gen_random_uuid(),
  target_value bigint not null unique
    references public.dcds_member_milestone_catalog(target_value) on delete restrict,
  milestone_label text not null,
  celebration_title text not null,
  celebration_message text not null,
  celebration_emoji text not null default '🎉',
  verified_members_at_reach bigint not null check (verified_members_at_reach >= target_value),
  reached_at timestamptz not null default clock_timestamp()
);

alter table public.dcds_member_milestone_catalog enable row level security;
alter table public.dcds_member_milestone_events enable row level security;

revoke all on table public.dcds_member_milestone_catalog from anon,authenticated;
revoke all on table public.dcds_member_milestone_events from anon,authenticated;
grant select on table public.dcds_member_milestone_catalog to anon,authenticated;
grant select on table public.dcds_member_milestone_events to anon,authenticated;

drop policy if exists "Anyone can read DCDS milestone ladder"
  on public.dcds_member_milestone_catalog;
create policy "Anyone can read DCDS milestone ladder"
  on public.dcds_member_milestone_catalog
  for select to anon,authenticated
  using (is_active);

drop policy if exists "Anyone can read DCDS milestone celebrations"
  on public.dcds_member_milestone_events;
create policy "Anyone can read DCDS milestone celebrations"
  on public.dcds_member_milestone_events
  for select to anon,authenticated
  using (true);

create or replace function private.dcds_record_member_milestones()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  if new.metric_key='verified_members'
     and new.metric_value>old.metric_value then
    insert into public.dcds_member_milestone_events(
      target_value,milestone_label,celebration_title,celebration_message,
      celebration_emoji,verified_members_at_reach,reached_at
    )
    select
      milestone.target_value,milestone.milestone_label,milestone.celebration_title,
      milestone.celebration_message,milestone.celebration_emoji,
      new.metric_value,clock_timestamp()
    from public.dcds_member_milestone_catalog milestone
    where milestone.is_active
      and milestone.target_value>old.metric_value
      and milestone.target_value<=new.metric_value
    on conflict (target_value) do nothing;
  end if;
  return new;
end;
$function$;

revoke all on function private.dcds_record_member_milestones()
  from public,anon,authenticated;

drop trigger if exists dcds_record_member_milestones
  on public.dcds_community_pulse_metrics;
create trigger dcds_record_member_milestones
after update of metric_value on public.dcds_community_pulse_metrics
for each row
when (new.metric_key='verified_members' and new.metric_value>old.metric_value)
execute function private.dcds_record_member_milestones();

comment on table public.dcds_member_milestone_catalog is
  'DCDS verified-member celebration thresholds. Add future milestones as needed; target_value uses PostgreSQL bigint.';
comment on table public.dcds_member_milestone_events is
  'Immutable, once-only milestone achievement and celebration history for the verified DCDS member aggregate.';
