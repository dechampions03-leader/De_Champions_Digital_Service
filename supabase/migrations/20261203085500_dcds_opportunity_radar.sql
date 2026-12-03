-- DCDS Phase 4: Opportunity Radar matching preferences, evidence-aware listing metadata,
-- private saved opportunities and student-submitted listing safety reports.
-- Development branch migration; production must only receive this after review.

alter table public.dcds_career_profiles
  add column if not exists preferred_remote_mode text not null default 'any',
  add column if not exists preferred_opportunity_types text[] not null default '{}',
  add column if not exists preferred_locations text[] not null default '{}';

do $constraints$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.dcds_career_profiles'::regclass
      and conname='dcds_career_profiles_preferred_remote_mode_check'
  ) then
    alter table public.dcds_career_profiles
      add constraint dcds_career_profiles_preferred_remote_mode_check
      check (preferred_remote_mode in ('any','remote_only','onsite_or_hybrid'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.dcds_career_profiles'::regclass
      and conname='dcds_career_profiles_preferred_opportunity_types_check'
  ) then
    alter table public.dcds_career_profiles
      add constraint dcds_career_profiles_preferred_opportunity_types_check
      check (
        cardinality(preferred_opportunity_types) <= 5
        and preferred_opportunity_types <@ array['internship','job','freelance','scholarship','apprenticeship']::text[]
      );
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.dcds_career_profiles'::regclass
      and conname='dcds_career_profiles_preferred_locations_check'
  ) then
    alter table public.dcds_career_profiles
      add constraint dcds_career_profiles_preferred_locations_check
      check (
        cardinality(preferred_locations) <= 10
        and array_position(preferred_locations, '') is null
      );
  end if;
end
$constraints$;

alter table public.dcds_career_opportunities
  add column if not exists required_skills text[] not null default '{}',
  add column if not exists interest_tags text[] not null default '{}',
  add column if not exists work_mode text not null default 'onsite',
  add column if not exists source_url text,
  add column if not exists organisation_website text,
  add column if not exists verification_notes text not null default '';

-- Preserve existing remote flags while introducing an explicit remote / onsite / hybrid mode.
update public.dcds_career_opportunities
   set work_mode = case when is_remote then 'remote' else 'onsite' end
 where work_mode = 'onsite' and is_remote = true;

do $opportunity_constraints$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.dcds_career_opportunities'::regclass
      and conname='dcds_career_opportunities_work_mode_check'
  ) then
    alter table public.dcds_career_opportunities
      add constraint dcds_career_opportunities_work_mode_check
      check (work_mode in ('remote','onsite','hybrid'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.dcds_career_opportunities'::regclass
      and conname='dcds_career_opportunities_required_skills_check'
  ) then
    alter table public.dcds_career_opportunities
      add constraint dcds_career_opportunities_required_skills_check
      check (cardinality(required_skills) <= 20 and array_position(required_skills,'') is null);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.dcds_career_opportunities'::regclass
      and conname='dcds_career_opportunities_interest_tags_check'
  ) then
    alter table public.dcds_career_opportunities
      add constraint dcds_career_opportunities_interest_tags_check
      check (cardinality(interest_tags) <= 20 and array_position(interest_tags,'') is null);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.dcds_career_opportunities'::regclass
      and conname='dcds_career_opportunities_source_url_check'
  ) then
    alter table public.dcds_career_opportunities
      add constraint dcds_career_opportunities_source_url_check
      check (source_url is null or source_url ~* '^https?://'::text);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.dcds_career_opportunities'::regclass
      and conname='dcds_career_opportunities_organisation_website_check'
  ) then
    alter table public.dcds_career_opportunities
      add constraint dcds_career_opportunities_organisation_website_check
      check (organisation_website is null or organisation_website ~* '^https?://'::text);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.dcds_career_opportunities'::regclass
      and conname='dcds_career_opportunities_verification_notes_check'
  ) then
    alter table public.dcds_career_opportunities
      add constraint dcds_career_opportunities_verification_notes_check
      check (char_length(verification_notes) <= 1500);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.dcds_career_opportunities'::regclass
      and conname='dcds_career_opportunities_publication_verification_check'
  ) then
    -- NOT VALID allows legacy Production rows to be reviewed and repaired after release.
    -- The constraint still applies to all newly inserted or updated rows.
    alter table public.dcds_career_opportunities
      add constraint dcds_career_opportunities_publication_verification_check
      check (
        status <> 'published'
        or (
          verified_at is not null
          and verified_by is not null
          and source_url is not null
        )
      ) not valid;
  end if;
end
$opportunity_constraints$;

create or replace function public.dcds_sync_career_opportunity_work_mode()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if tg_op = 'INSERT' then
    if new.work_mode is distinct from 'onsite' then
      new.is_remote := (new.work_mode = 'remote');
    else
      new.work_mode := case when coalesce(new.is_remote,false) then 'remote' else 'onsite' end;
    end if;
  elsif new.work_mode is distinct from old.work_mode then
    new.is_remote := (new.work_mode = 'remote');
  elsif new.is_remote is distinct from old.is_remote then
    new.work_mode := case when coalesce(new.is_remote,false) then 'remote' else 'onsite' end;
  end if;
  return new;
end;
$function$;

drop trigger if exists dcds_sync_career_opportunity_work_mode on public.dcds_career_opportunities;
create trigger dcds_sync_career_opportunity_work_mode
before insert or update of work_mode,is_remote on public.dcds_career_opportunities
for each row execute function public.dcds_sync_career_opportunity_work_mode();

comment on column public.dcds_career_opportunities.required_skills is
  'Administrator-curated structured skill tags used for explainable opportunity matching. A match is not an eligibility or selection guarantee.';
comment on column public.dcds_career_opportunities.interest_tags is
  'Administrator-curated interest tags used for explainable opportunity matching.';
comment on column public.dcds_career_opportunities.source_url is
  'Original opportunity source or official programme page checked by DCDS before publication. Distinct from an optional direct application URL.';
comment on column public.dcds_career_opportunities.verification_notes is
  'Private administrator-only notes about organisation and source checks. Never expose to students.';
comment on column public.dcds_career_profiles.preferred_remote_mode is
  'Student preference for remote, onsite/hybrid or any work mode. Used only for private opportunity recommendations.';
comment on column public.dcds_career_profiles.preferred_opportunity_types is
  'Student-selected preferred opportunity categories. Used only for private recommendations.';

create table if not exists public.dcds_opportunity_saves (
  id uuid primary key default gen_random_uuid(),
  student_user_id uuid not null references auth.users(id) on delete cascade,
  opportunity_id uuid not null references public.dcds_career_opportunities(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint dcds_opportunity_saves_student_opportunity_unique unique(student_user_id,opportunity_id)
);

alter table public.dcds_opportunity_saves enable row level security;
revoke all on table public.dcds_opportunity_saves from public,anon,authenticated;
grant select,insert,delete on table public.dcds_opportunity_saves to authenticated;

drop policy if exists "Students view own saved opportunities" on public.dcds_opportunity_saves;
create policy "Students view own saved opportunities"
on public.dcds_opportunity_saves for select to authenticated
using (student_user_id = (select auth.uid()));

drop policy if exists "Verified students save current published opportunities" on public.dcds_opportunity_saves;
create policy "Verified students save current published opportunities"
on public.dcds_opportunity_saves for insert to authenticated
with check (
  student_user_id = (select auth.uid())
  and (select private.dcds_is_verified_ai_user())
  and exists (
    select 1 from public.dcds_career_opportunities o
     where o.id = opportunity_id
       and o.status = 'published'
       and (o.application_deadline is null or o.application_deadline >= current_date)
  )
);

drop policy if exists "Students remove own saved opportunities" on public.dcds_opportunity_saves;
create policy "Students remove own saved opportunities"
on public.dcds_opportunity_saves for delete to authenticated
using (student_user_id = (select auth.uid()));

create index if not exists dcds_opportunity_saves_student_created_idx
  on public.dcds_opportunity_saves(student_user_id,created_at desc);

create table if not exists public.dcds_opportunity_reports (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references public.dcds_career_opportunities(id) on delete cascade,
  student_user_id uuid not null references auth.users(id) on delete cascade,
  report_reason text not null check (
    report_reason in ('suspected_scam','request_for_payment','misleading_details','fake_organisation','suspicious_link','unsafe_or_discriminatory','other')
  ),
  report_details text not null default '' check (char_length(report_details) <= 1500),
  status text not null default 'open' check (status in ('open','reviewing','resolved','dismissed')),
  admin_resolution text check (admin_resolution is null or char_length(admin_resolution) <= 1500),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (status in ('open','reviewing') and reviewed_at is null)
    or (status in ('resolved','dismissed') and reviewed_at is not null and reviewed_by is not null)
  )
);

alter table public.dcds_opportunity_reports enable row level security;
revoke all on table public.dcds_opportunity_reports from public,anon,authenticated;
grant select,insert,update on table public.dcds_opportunity_reports to authenticated;

drop policy if exists "Students view own opportunity safety reports" on public.dcds_opportunity_reports;
create policy "Students view own opportunity safety reports"
on public.dcds_opportunity_reports for select to authenticated
using (student_user_id = (select auth.uid()) or (select is_dcds_admin()));

drop policy if exists "Verified students report published opportunities" on public.dcds_opportunity_reports;
create policy "Verified students report published opportunities"
on public.dcds_opportunity_reports for insert to authenticated
with check (
  student_user_id = (select auth.uid())
  and status = 'open'
  and reviewed_by is null
  and reviewed_at is null
  and (select private.dcds_is_verified_ai_user())
  and exists (
    select 1 from public.dcds_career_opportunities o
     where o.id = opportunity_id
       and o.status = 'published'
  )
);

drop policy if exists "DCDS admins review opportunity safety reports" on public.dcds_opportunity_reports;
create policy "DCDS admins review opportunity safety reports"
on public.dcds_opportunity_reports for update to authenticated
using ((select is_dcds_admin()))
with check ((select is_dcds_admin()));

create unique index if not exists dcds_opportunity_reports_one_open_per_student_idx
  on public.dcds_opportunity_reports(student_user_id,opportunity_id)
  where status in ('open','reviewing');

create index if not exists dcds_opportunity_reports_status_created_idx
  on public.dcds_opportunity_reports(status,created_at desc);

comment on table public.dcds_opportunity_saves is
  'Private per-student opportunity bookmarks. Saved items are not visible to other students or employers.';
comment on table public.dcds_opportunity_reports is
  'Private reports of suspicious or misleading opportunity listings. Visible only to the submitting student and authorised DCDS administrators; report notes are never displayed on the public opportunity listing.';
