-- DCDS Phase 3: student-controlled Deyriva Learning Twin preferences.
-- Reuses the existing owner-scoped learning settings table. No duplicate
-- learning-history or conversation tables are introduced by this phase.

alter table public.student_learning_settings
  add column if not exists learning_goal text not null default '',
  add column if not exists preferred_learning_style text not null default 'step_by_step',
  add column if not exists preferred_pace text not null default 'steady',
  add column if not exists weekly_study_minutes integer not null default 180,
  add column if not exists focus_skill_areas text[] not null default '{}',
  add column if not exists deyriva_personalization_enabled boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.student_learning_settings'::regclass
      and conname='student_learning_settings_learning_goal_length_check'
  ) then
    alter table public.student_learning_settings
      add constraint student_learning_settings_learning_goal_length_check
      check (char_length(learning_goal) <= 500);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.student_learning_settings'::regclass
      and conname='student_learning_settings_learning_style_check'
  ) then
    alter table public.student_learning_settings
      add constraint student_learning_settings_learning_style_check
      check (preferred_learning_style in ('step_by_step','visual','reading','hands_on','mixed'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.student_learning_settings'::regclass
      and conname='student_learning_settings_pace_check'
  ) then
    alter table public.student_learning_settings
      add constraint student_learning_settings_pace_check
      check (preferred_pace in ('gentle','steady','intensive'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.student_learning_settings'::regclass
      and conname='student_learning_settings_weekly_study_minutes_check'
  ) then
    alter table public.student_learning_settings
      add constraint student_learning_settings_weekly_study_minutes_check
      check (weekly_study_minutes between 30 and 2400);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid='public.student_learning_settings'::regclass
      and conname='student_learning_settings_focus_skill_areas_count_check'
  ) then
    alter table public.student_learning_settings
      add constraint student_learning_settings_focus_skill_areas_count_check
      check (cardinality(focus_skill_areas) <= 8);
  end if;
end
$$;

alter table public.student_learning_settings enable row level security;
revoke all on public.student_learning_settings from anon;
grant select, insert, update on public.student_learning_settings to authenticated;

comment on column public.student_learning_settings.deyriva_personalization_enabled is
  'Student opt-in. When true, Deyriva may use a short owner-only Learning Twin summary from the student''s recorded lesson, quiz and assignment activity in that student''s private AI chats. It never uses private chat history as shared evidence.';
