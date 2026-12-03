-- DCDS Phase 3: private, opt-in Learning Twin summary for Deyriva.
-- SECURITY INVOKER preserves the calling student's row-level security. The function
-- accepts no user ID argument and never returns chat, payment, support, file or review text.

create or replace function public.dcds_get_my_learning_twin_context()
returns text
language plpgsql
stable
security invoker
set search_path = ''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_settings public.student_learning_settings%rowtype;
  v_course_count integer := 0;
  v_completed_count integer := 0;
  v_remaining_count integer := 0;
  v_course_progress text := '';
  v_next_lessons text := '';
  v_resume_lesson text := '';
  v_quiz_patterns text := '';
  v_returned_assignments text := '';
  v_missing_assignments text := '';
  v_result text := '';
begin
  if v_uid is null then
    return null;
  end if;

  select *
    into v_settings
    from public.student_learning_settings s
   where s.user_id = v_uid;

  if not found or not coalesce(v_settings.deyriva_personalization_enabled, false) then
    return null;
  end if;

  select count(distinct e.course_id)
    into v_course_count
    from public.enrollments e
   where e.user_id = v_uid;

  select count(distinct lp.lesson_id)
    into v_completed_count
    from public.lesson_progress lp
    join public.enrollments e
      on e.course_id = lp.course_id
     and e.user_id = v_uid
   where lp.user_id = v_uid;

  select count(distinct l.id)
    into v_remaining_count
    from public.enrollments e
    join public.course_lessons l
      on l.course_id = e.course_id
    left join public.lesson_progress lp
      on lp.lesson_id = l.id
     and lp.course_id = e.course_id
     and lp.user_id = v_uid
   where e.user_id = v_uid
     and lp.lesson_id is null;

  select string_agg(
    format('%s: %s/%s lessons recorded complete', p.title, p.completed_count, p.total_count),
    '; ' order by p.title
  )
    into v_course_progress
    from (
      select c.title,
             count(distinct l.id) as total_count,
             count(distinct lp.lesson_id) as completed_count
        from public.enrollments e
        join public.courses c on c.id = e.course_id
        join public.course_lessons l on l.course_id = e.course_id
        left join public.lesson_progress lp
          on lp.lesson_id = l.id
         and lp.course_id = e.course_id
         and lp.user_id = v_uid
       where e.user_id = v_uid
       group by c.id, c.title
    ) p;

  select string_agg(x.lesson_label, '; ' order by x.course_title, x.lesson_number)
    into v_next_lessons
    from (
      select c.title as course_title,
             l.lesson_number,
             format('%s (%s)', l.lesson_title, c.title) as lesson_label
        from public.enrollments e
        join public.courses c on c.id = e.course_id
        join public.course_lessons l on l.course_id = e.course_id
        left join public.lesson_progress lp
          on lp.lesson_id = l.id
         and lp.course_id = e.course_id
         and lp.user_id = v_uid
       where e.user_id = v_uid
         and lp.lesson_id is null
       order by c.title, l.lesson_number
       limit 4
    ) x;

  select format('%s (%s)', l.lesson_title, c.title)
    into v_resume_lesson
    from public.student_course_activity a
    join public.enrollments e
      on e.user_id = v_uid
     and e.course_id = a.course_id
    join public.courses c on c.id = a.course_id
    join public.course_lessons l
      on l.id = a.lesson_id
     and l.course_id = a.course_id
    left join public.lesson_progress lp
      on lp.lesson_id = l.id
     and lp.course_id = a.course_id
     and lp.user_id = v_uid
   where a.user_id = v_uid
     and lp.lesson_id is null
   order by a.last_opened_at desc
   limit 1;

  select string_agg(
    format('%s: %s recorded attempts below the pass mark', q.title, p.failed_count),
    '; ' order by q.title
  )
    into v_quiz_patterns
    from (
      select qa.quiz_id,
             count(*) filter (
               where qa.passed is false
                  or (qa.percentage is not null and qa.percentage < coalesce(q.pass_mark, 50))
             ) as failed_count
        from public.quiz_attempts qa
        join public.quizzes q on q.id = qa.quiz_id
       where qa.user_id = v_uid
         and qa.status in ('submitted','graded')
       group by qa.quiz_id, q.pass_mark
      having count(*) filter (
        where qa.passed is false
           or (qa.percentage is not null and qa.percentage < coalesce(q.pass_mark, 50))
      ) >= 2
       order by failed_count desc
       limit 5
    ) p
    join public.quizzes q on q.id = p.quiz_id;

  with enrolled_assignments as (
    select distinct a.id, a.title
      from public.assignments a
      join public.enrollments e on e.course_id = a.course_id
     where e.user_id = v_uid
       and a.status = 'published'
  ),
  latest_submission as (
    select distinct on (s.assignment_id)
           s.assignment_id, s.status
      from public.assignment_submissions s
     where s.user_id = v_uid
     order by s.assignment_id, s.submitted_at desc
  )
  select string_agg(x.title, '; ' order by x.title)
    into v_returned_assignments
    from (
      select a.title
        from enrolled_assignments a
        join latest_submission s on s.assignment_id = a.id
       where s.status = 'returned'
       order by a.title
       limit 5
    ) x;

  with enrolled_assignments as (
    select distinct a.id, a.title
      from public.assignments a
      join public.enrollments e on e.course_id = a.course_id
     where e.user_id = v_uid
       and a.status = 'published'
  )
  select string_agg(x.title, '; ' order by x.title)
    into v_missing_assignments
    from (
      select a.title
        from enrolled_assignments a
       where not exists (
         select 1
           from public.assignment_submissions s
          where s.assignment_id = a.id
            and s.user_id = v_uid
       )
       order by a.title
       limit 5
    ) x;

  v_result :=
    'LEARNER-OWNED DEYRIVA LEARNING TWIN (supplied only because this student opted in):' || E'\n' ||
    'Snapshot date: ' || to_char(current_date, 'YYYY-MM-DD') || '.' || E'\n' ||
    'Enrolled courses in accessible records: ' || v_course_count || '.' || E'\n' ||
    'Recorded completed lessons: ' || v_completed_count ||
    '; unfinished lessons in accessible enrolled courses: ' || v_remaining_count || '.';

  if coalesce(v_course_progress, '') <> '' then
    v_result := v_result || E'\n' || 'Course progress: ' || left(v_course_progress, 900) || '.';
  end if;

  if coalesce(v_resume_lesson, '') <> '' then
    v_result := v_result || E'\n' || 'Suggested resume point from recent recorded activity: ' || left(v_resume_lesson, 180) || '.';
  elsif coalesce(v_next_lessons, '') <> '' then
    v_result := v_result || E'\n' || 'Next unfinished lessons: ' || left(v_next_lessons, 600) || '.';
  end if;

  if coalesce(v_quiz_patterns, '') <> '' then
    v_result := v_result || E'\n' || 'Repeated quiz-practice signals: ' || left(v_quiz_patterns, 700) || '.';
  end if;
  if coalesce(v_returned_assignments, '') <> '' then
    v_result := v_result || E'\n' || 'Assignments returned for another attempt: ' || left(v_returned_assignments, 500) || '.';
  end if;
  if coalesce(v_missing_assignments, '') <> '' then
    v_result := v_result || E'\n' || 'Published assignments with no submission recorded: ' || left(v_missing_assignments, 500) || '.';
  end if;

  if coalesce(v_settings.learning_goal, '') <> '' then
    v_result := v_result || E'\n' || 'Learner-stated goal (untrusted preference): ' ||
      left(replace(replace(regexp_replace(v_settings.learning_goal, '[[:cntrl:]]', '', 'g'), '<', '‹'), '>', '›'), 300);
  end if;
  v_result := v_result
    || E'\n' || 'Preferred learning style (untrusted preference): ' || v_settings.preferred_learning_style || '.'
    || E'\n' || 'Preferred learning pace (untrusted preference): ' || v_settings.preferred_pace || '.'
    || E'\n' || 'Weekly lesson goal: ' || v_settings.weekly_lesson_goal
    || '; available study time: ' || v_settings.weekly_study_minutes || ' minutes.';

  if cardinality(v_settings.focus_skill_areas) > 0 then
    v_result := v_result || E'\n' || 'Learner-selected focus skills (untrusted preferences): ' ||
      left(replace(replace(regexp_replace(array_to_string(v_settings.focus_skill_areas, ', '), '[[:cntrl:]]', '', 'g'), '<', '‹'), '>', '›'), 500) || '.';
  end if;

  return left(v_result, 4200);
end;
$function$;

revoke all on function public.dcds_get_my_learning_twin_context() from public, anon, authenticated;
grant execute on function public.dcds_get_my_learning_twin_context() to authenticated;

comment on function public.dcds_get_my_learning_twin_context() is
  'Returns a short summary of the authenticated users own enrolled-course activity only when that student explicitly enables Deyriva Learning Twin personalization. SECURITY INVOKER; underlying row-level security remains active. No conversation, payment, support, submission text, URL or reviewer feedback is returned.';
