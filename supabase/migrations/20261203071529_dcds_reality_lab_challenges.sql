-- DCDS Reality Lab: cross-course, administrator-published practical challenges.
-- Submissions and review decisions are private to the student and authorised DCDS admins.
-- The Lab is intentionally separate from course-bound assignments and the public Showcase.

create table if not exists public.dcds_reality_challenges (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 3 and 160),
  summary text not null check (char_length(trim(summary)) between 10 and 500),
  skill_area text not null check (char_length(trim(skill_area)) between 2 and 100),
  challenge_type text not null default 'practice'
    check (challenge_type in ('practice','competition','sponsored')),
  difficulty text not null default 'beginner'
    check (difficulty in ('beginner','intermediate','advanced')),
  brief text not null check (char_length(trim(brief)) between 20 and 5000),
  instructions text not null default '' check (char_length(instructions) <= 6000),
  deliverables text[] not null default '{}'
    check (cardinality(deliverables) <= 8),
  evaluation_criteria text[] not null default '{}'
    check (cardinality(evaluation_criteria) <= 8),
  estimated_minutes integer not null default 60
    check (estimated_minutes between 10 and 10080),
  due_at timestamptz,
  timezone text not null default 'Africa/Lagos'
    check (char_length(trim(timezone)) between 1 and 80),
  allow_late_submissions boolean not null default false,
  status text not null default 'draft'
    check (status in ('draft','published','closed','archived')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists dcds_reality_challenges_status_due_idx
  on public.dcds_reality_challenges(status,due_at);
create index if not exists dcds_reality_challenges_skill_idx
  on public.dcds_reality_challenges(skill_area,status);

create table if not exists public.dcds_reality_submissions (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.dcds_reality_challenges(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  submission_title text not null
    check (char_length(trim(submission_title)) between 3 and 160),
  explanation text not null default ''
    check (char_length(trim(explanation)) <= 4000),
  submission_url text
    check (submission_url is null or submission_url ~* '^https?://'),
  submitted_at timestamptz not null default now(),
  revision_submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (challenge_id,user_id),
  check (char_length(trim(explanation)) >= 10 or submission_url is not null)
);

create index if not exists dcds_reality_submissions_user_idx
  on public.dcds_reality_submissions(user_id,submitted_at desc);
create index if not exists dcds_reality_submissions_challenge_idx
  on public.dcds_reality_submissions(challenge_id,submitted_at desc);

create table if not exists public.dcds_reality_reviews (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null unique
    references public.dcds_reality_submissions(id) on delete cascade,
  status text not null default 'under_review'
    check (status in ('under_review','revision_requested','completed','not_approved')),
  score numeric(5,2)
    check (score is null or score between 0 and 100),
  feedback text not null default ''
    check (char_length(feedback) <= 2500),
  reviewed_by uuid not null references auth.users(id) on delete restrict,
  reviewed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists dcds_reality_reviews_status_idx
  on public.dcds_reality_reviews(status,reviewed_at desc);

revoke all on public.dcds_reality_challenges from anon,authenticated;
revoke all on public.dcds_reality_submissions from anon,authenticated;
revoke all on public.dcds_reality_reviews from anon,authenticated;

grant select,insert,update,delete on public.dcds_reality_challenges to authenticated;
grant select,insert,update on public.dcds_reality_submissions to authenticated;
grant select,insert,update on public.dcds_reality_reviews to authenticated;

alter table public.dcds_reality_challenges enable row level security;
alter table public.dcds_reality_submissions enable row level security;
alter table public.dcds_reality_reviews enable row level security;

create policy "Verified students view published Reality Lab challenges"
on public.dcds_reality_challenges for select to authenticated
using (
  (
    status in ('published','closed','archived')
    and (select private.dcds_is_verified_ai_user())
  )
  or (select public.is_dcds_admin())
);

create policy "DCDS admins create Reality Lab challenges"
on public.dcds_reality_challenges for insert to authenticated
with check (
  (select public.is_dcds_admin())
  and (created_by is null or created_by = (select auth.uid()))
);

create policy "DCDS admins update Reality Lab challenges"
on public.dcds_reality_challenges for update to authenticated
using ((select public.is_dcds_admin()))
with check ((select public.is_dcds_admin()));

create policy "DCDS admins delete draft Reality Lab challenges"
on public.dcds_reality_challenges for delete to authenticated
using (
  (select public.is_dcds_admin())
  and status = 'draft'
  and not exists (
    select 1 from public.dcds_reality_submissions s
    where s.challenge_id = dcds_reality_challenges.id
  )
);

create policy "Students and admins view Reality Lab submissions"
on public.dcds_reality_submissions for select to authenticated
using (
  user_id = (select auth.uid())
  or (select public.is_dcds_admin())
);

create policy "Verified students submit to published Reality Lab challenges"
on public.dcds_reality_submissions for insert to authenticated
with check (
  user_id = (select auth.uid())
  and (select private.dcds_is_verified_ai_user())
  and exists (
    select 1 from public.dcds_reality_challenges c
    where c.id = challenge_id
      and c.status = 'published'
      and (
        c.due_at is null
        or now() <= c.due_at
        or c.allow_late_submissions
      )
  )
);

create policy "Students update their own unreviewed or revision-requested submissions"
on public.dcds_reality_submissions for update to authenticated
using (
  user_id = (select auth.uid())
  and (
    not exists (
      select 1 from public.dcds_reality_reviews r
      where r.submission_id = dcds_reality_submissions.id
    )
    or exists (
      select 1 from public.dcds_reality_reviews r
      where r.submission_id = dcds_reality_submissions.id
        and r.status = 'revision_requested'
    )
  )
)
with check (user_id = (select auth.uid()));

create policy "Students and admins view Reality Lab reviews"
on public.dcds_reality_reviews for select to authenticated
using (
  exists (
    select 1 from public.dcds_reality_submissions s
    where s.id = submission_id
      and s.user_id = (select auth.uid())
  )
  or (select public.is_dcds_admin())
);

create policy "DCDS admins create Reality Lab reviews"
on public.dcds_reality_reviews for insert to authenticated
with check (
  (select public.is_dcds_admin())
  and reviewed_by = (select auth.uid())
);

create policy "DCDS admins update Reality Lab reviews"
on public.dcds_reality_reviews for update to authenticated
using ((select public.is_dcds_admin()))
with check (
  (select public.is_dcds_admin())
  and reviewed_by = (select auth.uid())
);

create or replace function private.dcds_reality_submission_guard()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if tg_op = 'INSERT' then
    if (select auth.uid()) is null or new.user_id is distinct from (select auth.uid()) then
      raise exception 'A Reality Lab submission must belong to the signed-in student.'
        using errcode = '42501';
    end if;
    new.submitted_at := now();
    new.revision_submitted_at := null;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  if new.user_id is distinct from old.user_id
     or new.challenge_id is distinct from old.challenge_id
     or new.submitted_at is distinct from old.submitted_at
     or new.created_at is distinct from old.created_at then
    raise exception 'Reality Lab submission ownership and original submission time cannot be changed.'
      using errcode = '42501';
  end if;

  if new.revision_submitted_at is distinct from old.revision_submitted_at then
    raise exception 'Revision timestamps are managed by DCDS.'
      using errcode = '42501';
  end if;

  if exists (
    select 1 from public.dcds_reality_reviews r
    where r.submission_id = old.id
      and r.status = 'revision_requested'
  ) then
    new.revision_submitted_at := now();
  end if;

  new.updated_at := now();
  return new;
end;
$function$;

revoke all on function private.dcds_reality_submission_guard()
  from public,anon,authenticated;

create trigger dcds_reality_submission_guard
before insert or update on public.dcds_reality_submissions
for each row execute function private.dcds_reality_submission_guard();

create or replace function private.dcds_reality_review_audit()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if not coalesce((select public.is_dcds_admin()),false) then
    raise exception 'Only authorised DCDS administrators can review Reality Lab submissions.'
      using errcode = '42501';
  end if;
  new.reviewed_by := (select auth.uid());
  new.reviewed_at := now();
  new.updated_at := now();
  return new;
end;
$function$;

revoke all on function private.dcds_reality_review_audit()
  from public,anon,authenticated;

create trigger dcds_reality_review_audit
before insert or update on public.dcds_reality_reviews
for each row execute function private.dcds_reality_review_audit();

comment on table public.dcds_reality_challenges is
  'Administrator-managed cross-course DCDS practical challenges. Published briefs are available only to verified DCDS students.';
comment on table public.dcds_reality_submissions is
  'Private student challenge submissions. Only the owner and authorised DCDS administrators can read them.';
comment on table public.dcds_reality_reviews is
  'Private administrator feedback and completion decisions for Reality Lab submissions. Completed items may be represented as evidence in the owners private Skill Passport.';
