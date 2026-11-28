-- DCDS 25-course General Course package and bundle enrolment support.
-- Existing orders retain their recorded amount so a previously created payment
-- can still be checked against the original order amount.

ALTER TABLE public.enrollments
  DROP CONSTRAINT IF EXISTS enrollments_enrollment_source_check;

ALTER TABLE public.enrollments
  ADD CONSTRAINT enrollments_enrollment_source_check
  CHECK (enrollment_source = ANY (ARRAY['purchase'::text, 'admin_grant'::text, 'bundle_purchase'::text]));

INSERT INTO public.courses (slug, title, price, currency)
VALUES
  ('virtual-assistant', 'Professional Virtual Assistant & Remote Operations Masterclass', 45000, 'NGN'),
  ('digital-marketing', 'Digital Marketing Strategy, Branding & Growth Masterclass', 40000, 'NGN'),
  ('social-media-growth', 'Social Media Visibility, Audience Growth & Engagement Blueprint', 5000, 'NGN'),
  ('whatsapp-account-safety', 'WhatsApp Account Safety, Compliance & Business Growth Masterclass', 12000, 'NGN'),
  ('mobile-app-development', 'End-to-End Mobile App Development Masterclass', 35000, 'NGN'),
  ('website-design-from-scratch', 'Professional Website Design & Development: From Zero to Launch', 55000, 'NGN'),
  ('smartphone-digital-income', 'Smartphone-Based Digital Income & Online Business Masterclass', 25000, 'NGN'),
  ('youtube-monetization', 'YouTube Creator Growth & Monetization Masterclass', 25000, 'NGN'),
  ('instagram-growth-monetization', 'Instagram Growth, Branding & Monetization Masterclass', 20000, 'NGN'),
  ('chatgpt-masterclass', 'ChatGPT Mastery: Prompt Engineering & Practical AI Workflows', 15000, 'NGN'),
  ('ebook-publishing', 'The Millionaire E-book Blueprint: Digital Publishing & Sales Strategies', 110000, 'NGN'),
  ('graphic-designer-toolkit', 'The Professional Graphic Designer''s Toolkit & Resource Masterclass', 6000, 'NGN'),
  ('cybersecurity-foundations', 'Cybersecurity Foundations & Practical Defense Masterclass', 68000, 'NGN')
ON CONFLICT (slug) DO UPDATE
SET title = EXCLUDED.title,
    price = EXCLUDED.price,
    currency = EXCLUDED.currency;

UPDATE public.courses
SET title = 'DCDS General Course — 25 Courses + 100+ Learning Library',
    price = 299000,
    currency = 'NGN'
WHERE id = 'a1030000-0000-4000-8000-000000000001'::uuid
  AND slug = 'general-course';

CREATE OR REPLACE FUNCTION public.process_dcds_successful_course_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_code text;
  v_referral public.dcds_referrals%rowtype;
  v_inserted integer := 0;
begin
  if new.status <> 'successful' then
    return new;
  end if;

  -- Ensure a General Course purchase has its primary bundle enrolment.
  if new.course_id = 'a1030000-0000-4000-8000-000000000001'::uuid then
    insert into public.enrollments(user_id, course_id, order_id, enrollment_source)
    values(new.user_id, new.course_id, new.id, 'purchase')
    on conflict (user_id, course_id) do nothing;

    -- A single verified General Course purchase grants an enrolment in every
    -- included individual course. These rows intentionally have no order_id:
    -- the bundle purchase is represented by the General Course order above.
    insert into public.enrollments(user_id, course_id, enrollment_source)
    select new.user_id, c.id, 'bundle_purchase'
    from public.courses c
    where c.slug = any(ARRAY['video-editing', 'ai-video-creativity', 'graphic-design', 'ai-tools-prompts', 'ai-image-creativity', 'whiteboard-animation', 'website-designing', 'app-building', 'kids-nursery-rhymes', '3d-cartoon-animation', 'affiliate-marketing', 'social-media-management', 'virtual-assistant', 'digital-marketing', 'social-media-growth', 'whatsapp-account-safety', 'mobile-app-development', 'website-design-from-scratch', 'smartphone-digital-income', 'youtube-monetization', 'instagram-growth-monetization', 'chatgpt-masterclass', 'ebook-publishing', 'graphic-designer-toolkit', 'cybersecurity-foundations']::text[])
    on conflict (user_id, course_id) do nothing;
  end if;

  -- Activate the purchaser as an ambassador after their first verified purchase.
  if not exists (
    select 1 from public.dcds_ambassadors a where a.user_id = new.user_id
  ) then
    loop
      v_code := upper(encode(gen_random_bytes(5), 'hex'));
      insert into public.dcds_ambassadors(user_id, referral_code, status, activated_at)
      values (new.user_id, v_code, 'active', now())
      on conflict do nothing;

      exit when exists (
        select 1 from public.dcds_ambassadors a where a.user_id = new.user_id
      );
    end loop;
  end if;

  -- A referral can earn only once per distinct course for that referred student.
  select *
    into v_referral
  from public.dcds_referrals r
  where r.referred_user_id = new.user_id
    and r.status in ('attributed', 'qualified')
  for update;

  if found then
    insert into public.dcds_reward_ledger(
      ambassador_user_id, referred_user_id, order_id, course_id,
      amount, currency, status, available_at
    )
    values (
      v_referral.referrer_user_id, new.user_id, new.id, new.course_id,
      1000.00, 'NGN', 'available', now()
    )
    on conflict do nothing;

    get diagnostics v_inserted = row_count;

    if v_referral.status = 'attributed' then
      update public.dcds_referrals
      set status = 'qualified',
          qualified_at = coalesce(qualified_at, now())
      where id = v_referral.id;
    end if;
  end if;

  return new;
end;
$function$;

-- Backfill every existing General Course holder. Existing individually
-- purchased courses and admin grants are preserved by ON CONFLICT DO NOTHING.
INSERT INTO public.enrollments (user_id, course_id, enrollment_source)
SELECT DISTINCT general_enrolment.user_id, included_course.id, 'bundle_purchase'
FROM public.enrollments AS general_enrolment
CROSS JOIN public.courses AS included_course
WHERE general_enrolment.course_id = 'a1030000-0000-4000-8000-000000000001'::uuid
  AND included_course.slug = any(ARRAY['video-editing', 'ai-video-creativity', 'graphic-design', 'ai-tools-prompts', 'ai-image-creativity', 'whiteboard-animation', 'website-designing', 'app-building', 'kids-nursery-rhymes', '3d-cartoon-animation', 'affiliate-marketing', 'social-media-management', 'virtual-assistant', 'digital-marketing', 'social-media-growth', 'whatsapp-account-safety', 'mobile-app-development', 'website-design-from-scratch', 'smartphone-digital-income', 'youtube-monetization', 'instagram-growth-monetization', 'chatgpt-masterclass', 'ebook-publishing', 'graphic-designer-toolkit', 'cybersecurity-foundations']::text[])
ON CONFLICT (user_id, course_id) DO NOTHING;
