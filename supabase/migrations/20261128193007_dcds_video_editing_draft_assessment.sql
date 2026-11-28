
-- Idempotent draft assessment seed for the existing Video Editing course.
-- Both activities remain in draft and are not visible to students until approved and published.
DO $dcds$
DECLARE
  v_course_id uuid;
  v_quiz_id uuid;
  v_question_id uuid;
  v_item record;
  v_questions jsonb := $questions$
  [
    {"question_text":"What should you do before making detailed edits?","options":[{"key":"A","text":"Organise and review the source media"},{"key":"B","text":"Add every available effect"},{"key":"C","text":"Export the final video"},{"key":"D","text":"Delete the original files"}],"correct_answer":"A","explanation":"Preparing and reviewing source assets before editing reduces missing media, duplicates and avoidable rework."},
    {"question_text":"What does trimming a clip generally do?","options":[{"key":"A","text":"Changes the music volume"},{"key":"B","text":"Removes unwanted time from the beginning or end of a clip"},{"key":"C","text":"Changes device screen brightness"},{"key":"D","text":"Adds captions automatically"}],"correct_answer":"B","explanation":"Trimming adjusts the visible duration of a clip by changing its start or end."},
    {"question_text":"Why is the editing timeline important?","options":[{"key":"A","text":"It stores the student's password"},{"key":"B","text":"It automatically chooses the best music"},{"key":"C","text":"It shows and controls the order and timing of project elements"},{"key":"D","text":"It guarantees a high-resolution export"}],"correct_answer":"C","explanation":"The timeline is where an editor arranges, trims and times clips and other project elements."},
    {"question_text":"When should a transition be added?","options":[{"key":"A","text":"Between every frame"},{"key":"B","text":"Only when it supports the flow or meaning of the sequence"},{"key":"C","text":"Whenever the video feels too short"},{"key":"D","text":"To replace all cuts"}],"correct_answer":"B","explanation":"Transitions should support a change or improve continuity, not distract from the message."},
    {"question_text":"What is a key quality of readable captions?","options":[{"key":"A","text":"They use the smallest possible font"},{"key":"B","text":"They appear only for a fraction of a second"},{"key":"C","text":"They sit outside the visible frame"},{"key":"D","text":"They are accurate, well-timed and easy to read"}],"correct_answer":"D","explanation":"Captions should match the spoken content, be timed properly and remain readable on the intended screen."},
    {"question_text":"What should you do when background music competes with narration?","options":[{"key":"A","text":"Increase the music further"},{"key":"B","text":"Lower the music and check the balance again"},{"key":"C","text":"Remove all narration"},{"key":"D","text":"Add more sound effects"}],"correct_answer":"B","explanation":"Background music should support the video without making speech difficult to understand."},
    {"question_text":"What is the purpose of basic colour correction?","options":[{"key":"A","text":"Make clips clearer and more visually consistent"},{"key":"B","text":"Hide every editing mistake with a filter"},{"key":"C","text":"Make every clip extremely saturated"},{"key":"D","text":"Change the video into a different aspect ratio"}],"correct_answer":"A","explanation":"Basic correction improves clarity and consistency while keeping important colours natural."},
    {"question_text":"What should guide the choice of aspect ratio?","options":[{"key":"A","text":"The longest clip in the project"},{"key":"B","text":"The editor's favourite effect"},{"key":"C","text":"The intended platform and viewing format"},{"key":"D","text":"The amount of background music"}],"correct_answer":"C","explanation":"The canvas ratio should match the intended delivery format and audience viewing context."},
    {"question_text":"What should you do after exporting a video?","options":[{"key":"A","text":"Delete the project immediately"},{"key":"B","text":"Assume the export is perfect"},{"key":"C","text":"Upload without opening the file"},{"key":"D","text":"Play the exported file and check picture, sound and text"}],"correct_answer":"D","explanation":"Review the actual exported file because export issues may not be obvious in the editing timeline."},
    {"question_text":"Which media-use practice is appropriate?","options":[{"key":"A","text":"Use any commercial song without checking permission"},{"key":"B","text":"Use original, licensed or otherwise authorised media"},{"key":"C","text":"Remove a creator's watermark and claim ownership"},{"key":"D","text":"Copy another editor's complete project"}],"correct_answer":"B","explanation":"Students should only use media they created or are permitted to use and share."}
  ]$questions$::jsonb;
BEGIN
  SELECT id INTO v_course_id
  FROM public.courses
  WHERE slug = 'video-editing';

  IF v_course_id IS NULL THEN
    RAISE EXCEPTION 'Video Editing course row was not found; no assessment content was created.';
  END IF;

  SELECT id INTO v_quiz_id
  FROM public.quizzes
  WHERE course_id = v_course_id
    AND title = 'Video Editing Fundamentals — Draft Quiz 1'
  ORDER BY created_at
  LIMIT 1;

  IF v_quiz_id IS NULL THEN
    INSERT INTO public.quizzes (
      course_id, title, description, instructions, status,
      time_limit_seconds, max_attempts, pass_mark
    ) VALUES (
      v_course_id,
      'Video Editing Fundamentals — Draft Quiz 1',
      'A draft knowledge check covering media organisation, timeline editing, transitions, captions, audio, colour correction, export review and responsible media use.',
      'Choose the best answer for each question. There are 10 questions worth 10 points each. Review the lesson materials before attempting this quiz.',
      'draft', 900, 2, 70
    )
    RETURNING id INTO v_quiz_id;
  END IF;

  FOR v_item IN
    SELECT *
    FROM jsonb_to_recordset(v_questions)
      AS q(question_text text, options jsonb, correct_answer text, explanation text)
  LOOP
    SELECT id INTO v_question_id
    FROM public.quiz_questions
    WHERE quiz_id = v_quiz_id
      AND question_text = v_item.question_text
    LIMIT 1;

    IF v_question_id IS NULL THEN
      INSERT INTO public.quiz_questions (
        quiz_id, question_text, question_type, options,
        points, sort_order, explanation
      ) VALUES (
        v_quiz_id,
        v_item.question_text,
        'multiple_choice',
        v_item.options,
        10,
        (SELECT count(*)::integer + 1 FROM public.quiz_questions WHERE quiz_id = v_quiz_id),
        v_item.explanation
      )
      RETURNING id INTO v_question_id;
    END IF;

    INSERT INTO public.quiz_answer_keys(question_id, correct_answer)
    VALUES (v_question_id, v_item.correct_answer)
    ON CONFLICT (question_id)
    DO UPDATE SET correct_answer = EXCLUDED.correct_answer;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM public.assignments
    WHERE course_id = v_course_id
      AND title = 'Capstone: Create a 45–60 Second Promotional Video in CapCut'
  ) THEN
    INSERT INTO public.assignments (
      course_id, title, description, instructions,
      status, due_at, max_score, allow_late_submissions
    ) VALUES (
      v_course_id,
      'Capstone: Create a 45–60 Second Promotional Video in CapCut',
      'Create a short promotional video for a real or fictional small business, digital service, school project or personal brand. Communicate one clear message to a defined audience.',
      'SUBMISSION REQUIREMENTS

1. Submit one exported video approximately 45–60 seconds long.
2. Include a short project brief naming your intended audience, main message and target platform.
3. List your media sources and confirm you have permission to use them.
4. Add a short reflection naming one editing decision you improved after reviewing your first export.

SUGGESTED PRODUCTION REQUIREMENTS

- Choose a canvas ratio appropriate to your selected platform.
- Use at least three distinct visual shots or scenes.
- Include a clear opening title and readable captions if speech is used.
- Include narration or a purposeful soundtrack.
- Keep music and sound effects from overpowering speech.
- Use transitions and effects purposefully.
- Export a complete playable file and review it before submission.

MARKING RUBRIC — 100 POINTS

- Brief, audience and message: 10
- Clip selection, sequencing and pacing: 20
- Clean cuts and purposeful transitions: 15
- Titles, captions and text readability: 10
- Audio clarity and balance: 15
- Visual consistency and basic colour correction: 10
- Export quality and full playback check: 10
- Rights-aware media use, file naming and reflection: 10

RESUBMISSION

If this assignment is returned for improvement, review the administrator feedback, correct the named areas and resubmit the improved version through the DCDS LMS resubmission workflow.

Use original, licensed or otherwise authorised media. Do not use commercial music or another creator’s work without permission.',
      'draft',
      NULL,
      100,
      false
    );
  END IF;
END;
$dcds$;
