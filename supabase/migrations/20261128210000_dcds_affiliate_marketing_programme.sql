-- DCDS independent Affiliate Marketing programme.
-- This migration is prepared for review on feature/dcds-affiliate-marketing.
-- Do not apply to production until the complete checkout, webhook and portal release is approved.

CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE IF NOT EXISTS public.dcds_affiliate_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  affiliate_code text NOT NULL UNIQUE,
  membership_status text NOT NULL DEFAULT 'pending'
    CHECK (membership_status IN ('pending','active','expired','suspended')),
  membership_exempt boolean NOT NULL DEFAULT false,
  membership_started_at timestamptz,
  membership_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dcds_affiliate_membership_dates_check
    CHECK (membership_expires_at IS NULL OR membership_started_at IS NULL OR membership_expires_at > membership_started_at)
);

CREATE TABLE IF NOT EXISTS public.dcds_affiliate_membership_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  tx_ref text NOT NULL UNIQUE,
  amount numeric(14,2) NOT NULL DEFAULT 3000.00 CHECK (amount = 3000.00),
  currency text NOT NULL DEFAULT 'NGN' CHECK (currency = 'NGN'),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','paid','failed','reversed')),
  provider text NOT NULL DEFAULT 'flutterwave' CHECK (provider = 'flutterwave'),
  provider_transaction_id text UNIQUE,
  checkout_url text,
  raw_response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS dcds_affiliate_one_pending_membership_payment_idx
  ON public.dcds_affiliate_membership_payments(user_id)
  WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS public.dcds_affiliate_clicks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  affiliate_user_id uuid NOT NULL REFERENCES public.dcds_affiliate_profiles(user_id) ON DELETE RESTRICT,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE RESTRICT,
  visitor_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  converted_order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  CONSTRAINT dcds_affiliate_click_window_check CHECK (expires_at > created_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS dcds_affiliate_click_visitor_course_idx
  ON public.dcds_affiliate_clicks(affiliate_user_id, course_id, visitor_id);
CREATE INDEX IF NOT EXISTS dcds_affiliate_click_expiry_idx
  ON public.dcds_affiliate_clicks(expires_at);

CREATE TABLE IF NOT EXISTS public.dcds_affiliate_commissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE RESTRICT,
  affiliate_user_id uuid NOT NULL REFERENCES public.dcds_affiliate_profiles(user_id) ON DELETE RESTRICT,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE RESTRICT,
  gross_amount numeric(14,2) NOT NULL CHECK (gross_amount > 0),
  affiliate_commission numeric(14,2) NOT NULL CHECK (affiliate_commission >= 0),
  dcds_share numeric(14,2) NOT NULL CHECK (dcds_share >= 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  commission_rate numeric(5,2) NOT NULL DEFAULT 40.00 CHECK (commission_rate = 40.00),
  dcds_rate numeric(5,2) NOT NULL DEFAULT 60.00 CHECK (dcds_rate = 60.00),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','available','paid','reversed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dcds_affiliate_commissions_owner_date_idx
  ON public.dcds_affiliate_commissions(affiliate_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS dcds_affiliate_commissions_status_idx
  ON public.dcds_affiliate_commissions(status, created_at DESC);

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS affiliate_click_id uuid;

DO $constraint$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'orders_affiliate_click_id_fkey'
      AND conrelid = 'public.orders'::regclass
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_affiliate_click_id_fkey
      FOREIGN KEY (affiliate_click_id)
      REFERENCES public.dcds_affiliate_clicks(id)
      ON DELETE SET NULL;
  END IF;
END;
$constraint$;

CREATE OR REPLACE FUNCTION private.dcds_is_designated_superintendent(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users AS a
    JOIN public.dcds_admins AS d ON d.user_id = a.user_id
    JOIN public.dcds_verified_owner_identities AS oi
      ON oi.user_id = a.user_id AND oi.is_active = true
    JOIN auth.users AS u ON u.id = a.user_id
    WHERE a.user_id = p_user_id
      AND a.role = 'super_admin'
      AND u.email IS NOT NULL
      AND u.email_confirmed_at IS NOT NULL
  );
$function$;
REVOKE ALL ON FUNCTION private.dcds_is_designated_superintendent(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.dcds_affiliate_ensure_account(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_code text;
  v_exempt boolean;
  v_profile public.dcds_affiliate_profiles%ROWTYPE;
BEGIN
  IF p_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user_id) THEN
    RAISE EXCEPTION 'A valid DCDS account is required.' USING ERRCODE = '22023';
  END IF;

  v_exempt := private.dcds_is_designated_superintendent(p_user_id);

  SELECT * INTO v_profile
  FROM public.dcds_affiliate_profiles
  WHERE user_id = p_user_id;

  IF NOT FOUND THEN
    LOOP
      v_code := 'DCDS-' || upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 10));
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM public.dcds_affiliate_profiles WHERE affiliate_code = v_code
      );
    END LOOP;

    INSERT INTO public.dcds_affiliate_profiles (
      user_id, affiliate_code, membership_status, membership_exempt,
      membership_started_at, membership_expires_at
    )
    VALUES (
      p_user_id, v_code,
      CASE WHEN v_exempt THEN 'active' ELSE 'pending' END,
      v_exempt,
      CASE WHEN v_exempt THEN now() ELSE NULL END,
      NULL
    )
    ON CONFLICT (user_id) DO NOTHING;
  END IF;

  IF v_exempt THEN
    UPDATE public.dcds_affiliate_profiles
    SET membership_status = 'active',
        membership_exempt = true,
        membership_started_at = coalesce(membership_started_at, now()),
        membership_expires_at = NULL,
        updated_at = now()
    WHERE user_id = p_user_id;
  ELSE
    UPDATE public.dcds_affiliate_profiles
    SET membership_exempt = false,
        membership_status = CASE
          WHEN membership_status = 'active' AND membership_expires_at <= now() THEN 'expired'
          ELSE membership_status
        END,
        updated_at = now()
    WHERE user_id = p_user_id;
  END IF;

  SELECT * INTO v_profile
  FROM public.dcds_affiliate_profiles
  WHERE user_id = p_user_id;

  RETURN jsonb_build_object(
    'success', true,
    'affiliate_code', v_profile.affiliate_code,
    'membership_status', v_profile.membership_status,
    'membership_exempt', v_profile.membership_exempt,
    'membership_started_at', v_profile.membership_started_at,
    'membership_expires_at', v_profile.membership_expires_at,
    'is_designated_superintendent', v_exempt
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.dcds_affiliate_ensure_account(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dcds_affiliate_ensure_account(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.dcds_affiliate_track_click(
  p_affiliate_code text,
  p_course_slug text,
  p_visitor_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_affiliate public.dcds_affiliate_profiles%ROWTYPE;
  v_course public.courses%ROWTYPE;
  v_click public.dcds_affiliate_clicks%ROWTYPE;
BEGIN
  IF p_visitor_id IS NULL
     OR p_affiliate_code IS NULL OR length(trim(p_affiliate_code)) < 8
     OR p_course_slug IS NULL OR length(trim(p_course_slug)) < 2 THEN
    RAISE EXCEPTION 'Invalid affiliate course link.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_affiliate
  FROM public.dcds_affiliate_profiles
  WHERE affiliate_code = upper(trim(p_affiliate_code));

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This affiliate link is not recognised.' USING ERRCODE = 'P0001';
  END IF;

  IF NOT (
    v_affiliate.membership_exempt
    AND private.dcds_is_designated_superintendent(v_affiliate.user_id)
  ) AND NOT (
    v_affiliate.membership_status = 'active'
    AND v_affiliate.membership_expires_at > now()
  ) THEN
    RAISE EXCEPTION 'This affiliate membership is not currently active.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_course
  FROM public.courses
  WHERE slug = trim(p_course_slug);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This DCDS course could not be found.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.dcds_affiliate_clicks (
    affiliate_user_id, course_id, visitor_id, created_at, expires_at
  )
  VALUES (
    v_affiliate.user_id, v_course.id, p_visitor_id, now(), now() + interval '30 days'
  )
  ON CONFLICT (affiliate_user_id, course_id, visitor_id)
  DO UPDATE SET
    created_at = now(),
    expires_at = now() + interval '30 days',
    converted_order_id = NULL
  RETURNING * INTO v_click;

  RETURN jsonb_build_object(
    'success', true,
    'click_id', v_click.id,
    'course_id', v_course.id,
    'course_slug', v_course.slug,
    'expires_at', v_click.expires_at
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.dcds_affiliate_track_click(text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.dcds_affiliate_track_click(text, text, uuid) TO anon, authenticated;

DROP FUNCTION IF EXISTS public.dcds_create_checkout_order(uuid, uuid, text, text, timestamptz);

CREATE UNIQUE INDEX IF NOT EXISTS orders_affiliate_click_open_order_idx
  ON public.orders(affiliate_click_id)
  WHERE affiliate_click_id IS NOT NULL AND status IN ('pending','successful');

CREATE OR REPLACE FUNCTION public.dcds_create_checkout_order(
  p_user_id uuid,
  p_course_id uuid,
  p_tx_ref text,
  p_currency text DEFAULT 'NGN',
  p_checkout_expires_at timestamptz DEFAULT (now() + interval '60 minutes'),
  p_affiliate_click_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user auth.users%rowtype;
  v_course public.courses%rowtype;
  v_existing_enrolment uuid;
  v_pending_order uuid;
  v_order public.orders%rowtype;
  v_currency text := upper(coalesce(nullif(trim(p_currency), ''), 'NGN'));
  v_amount numeric(14,2);
  v_checkout_expires_at timestamptz := coalesce(p_checkout_expires_at, now() + interval '60 minutes');
  v_click public.dcds_affiliate_clicks%rowtype;
  v_affiliate public.dcds_affiliate_profiles%rowtype;
BEGIN
  IF p_user_id IS NULL OR p_course_id IS NULL OR p_tx_ref IS NULL
     OR length(trim(p_tx_ref)) < 12 OR length(p_tx_ref) > 120
     OR v_currency !~ '^[A-Z]{3}$'
     OR v_checkout_expires_at <= now()
     OR v_checkout_expires_at > now() + interval '61 minutes' THEN
    RAISE EXCEPTION 'Invalid checkout request.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_user FROM auth.users WHERE id = p_user_id FOR SHARE;
  IF NOT FOUND OR v_user.email IS NULL THEN
    RAISE EXCEPTION 'Your account has no email address.' USING ERRCODE = 'P0001';
  END IF;
  IF v_user.email_confirmed_at IS NULL AND v_user.phone_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Please verify your email address or mobile number before making a payment.' USING ERRCODE = 'P0001';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text || ':' || p_course_id::text, 0)
  );

  SELECT id INTO v_existing_enrolment
  FROM public.enrollments
  WHERE user_id = p_user_id AND course_id = p_course_id
  LIMIT 1;
  IF v_existing_enrolment IS NOT NULL THEN
    RAISE EXCEPTION 'You are already enrolled in this course.' USING ERRCODE = 'P0001';
  END IF;

  SELECT id INTO v_pending_order
  FROM public.orders
  WHERE user_id = p_user_id AND course_id = p_course_id AND status = 'pending'
  ORDER BY created_at DESC
  LIMIT 1;
  IF v_pending_order IS NOT NULL THEN
    RAISE EXCEPTION 'A checkout is already pending for this course. Contact support to verify its status before trying again.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_course FROM public.courses WHERE id = p_course_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Course not found.' USING ERRCODE = 'P0001';
  END IF;

  IF p_affiliate_click_id IS NOT NULL THEN
    SELECT * INTO v_click
    FROM public.dcds_affiliate_clicks
    WHERE id = p_affiliate_click_id
      AND course_id = p_course_id
      AND created_at >= now() - interval '30 days'
      AND expires_at > now()
    FOR UPDATE;

    IF NOT FOUND OR v_click.converted_order_id IS NOT NULL THEN
      RAISE EXCEPTION 'This affiliate attribution has expired or has already been used.' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.orders
      WHERE affiliate_click_id = p_affiliate_click_id
        AND status IN ('pending','successful')
    ) THEN
      RAISE EXCEPTION 'This affiliate click is already connected to an active or completed checkout.' USING ERRCODE = 'P0001';
    END IF;

    SELECT * INTO v_affiliate
    FROM public.dcds_affiliate_profiles
    WHERE user_id = v_click.affiliate_user_id
    FOR SHARE;

    IF NOT FOUND OR v_affiliate.user_id = p_user_id THEN
      RAISE EXCEPTION 'This affiliate attribution cannot be applied to this purchase.' USING ERRCODE = '42501';
    END IF;

    IF NOT (
      v_affiliate.membership_exempt
      AND private.dcds_is_designated_superintendent(v_affiliate.user_id)
    ) AND NOT (
      v_affiliate.membership_status = 'active'
      AND v_affiliate.membership_expires_at > now()
    ) THEN
      RAISE EXCEPTION 'The affiliate membership is no longer active.' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF v_currency = coalesce(v_course.currency, 'NGN') THEN
    v_amount := v_course.price;
  ELSE
    SELECT rp.amount INTO v_amount
    FROM public.course_regional_prices rp
    WHERE rp.course_id = p_course_id
      AND rp.currency = v_currency
      AND rp.is_active = true;
    IF v_amount IS NULL THEN
      RAISE EXCEPTION 'This currency is not yet enabled for this course. Please select NGN or contact DCDS support.' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'Course price is invalid.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.orders (
    user_id, course_id, amount, currency, status, tx_ref, checkout_expires_at, affiliate_click_id
  )
  VALUES (
    p_user_id, p_course_id, v_amount, v_currency, 'pending', p_tx_ref,
    v_checkout_expires_at, p_affiliate_click_id
  )
  RETURNING * INTO v_order;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_order.id,
    'tx_ref', v_order.tx_ref,
    'amount', v_order.amount,
    'currency', v_order.currency,
    'course_title', v_course.title
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.dcds_create_checkout_order(uuid, uuid, text, text, timestamptz, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dcds_create_checkout_order(uuid, uuid, text, text, timestamptz, uuid)
  TO service_role;

CREATE OR REPLACE FUNCTION public.dcds_affiliate_confirm_membership_payment(
  p_tx_ref text,
  p_transaction_id text,
  p_amount numeric,
  p_currency text,
  p_raw_response jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_payment public.dcds_affiliate_membership_payments%ROWTYPE;
  v_exempt boolean;
  v_expiry timestamptz;
BEGIN
  IF p_tx_ref IS NULL OR p_transaction_id IS NULL OR p_amount IS NULL
     OR p_currency IS NULL OR p_raw_response IS NULL THEN
    RAISE EXCEPTION 'Verified membership payment details are incomplete.' USING ERRCODE = '22023';
  END IF;

  IF round(p_amount,2) <> 3000.00 OR upper(p_currency) <> 'NGN' THEN
    RAISE EXCEPTION 'The verified transaction does not match the DCDS affiliate activation fee.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_payment
  FROM public.dcds_affiliate_membership_payments
  WHERE tx_ref = p_tx_ref
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Affiliate membership payment reference not found.' USING ERRCODE = 'P0001';
  END IF;

  v_exempt := private.dcds_is_designated_superintendent(v_payment.user_id);
  IF v_exempt THEN
    RAISE EXCEPTION 'The designated Superintendent Admin is fee-exempt and must not be charged.' USING ERRCODE = '42501';
  END IF;

  IF v_payment.status = 'paid' THEN
    IF v_payment.provider_transaction_id IS DISTINCT FROM p_transaction_id THEN
      RAISE EXCEPTION 'This membership payment reference is already linked to another transaction.' USING ERRCODE = '23505';
    END IF;
    SELECT membership_expires_at INTO v_expiry
    FROM public.dcds_affiliate_profiles WHERE user_id = v_payment.user_id;
    RETURN jsonb_build_object('success', true, 'already_processed', true, 'membership_expires_at', v_expiry);
  END IF;

  IF v_payment.status <> 'pending' OR v_payment.amount <> round(p_amount,2) OR v_payment.currency <> upper(p_currency) THEN
    RAISE EXCEPTION 'This affiliate membership payment is not eligible for activation.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.dcds_affiliate_membership_payments
  SET status = 'paid',
      provider_transaction_id = p_transaction_id,
      raw_response = p_raw_response,
      paid_at = coalesce(paid_at, now()),
      updated_at = now()
  WHERE id = v_payment.id;

  UPDATE public.dcds_affiliate_profiles
  SET membership_status = 'active',
      membership_exempt = false,
      membership_started_at = now(),
      membership_expires_at = greatest(coalesce(membership_expires_at, now()), now()) + interval '12 months',
      updated_at = now()
  WHERE user_id = v_payment.user_id;

  SELECT membership_expires_at INTO v_expiry
  FROM public.dcds_affiliate_profiles WHERE user_id = v_payment.user_id;

  RETURN jsonb_build_object('success', true, 'already_processed', false, 'membership_expires_at', v_expiry);
END;
$function$;
REVOKE ALL ON FUNCTION public.dcds_affiliate_confirm_membership_payment(text, text, numeric, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dcds_affiliate_confirm_membership_payment(text, text, numeric, text, jsonb)
  TO service_role;

CREATE OR REPLACE FUNCTION private.dcds_create_affiliate_commission_from_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
  v_click public.dcds_affiliate_clicks%ROWTYPE;
BEGIN
  SELECT * INTO v_order
  FROM public.orders
  WHERE id = NEW.order_id;

  IF NOT FOUND OR v_order.affiliate_click_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'successful' THEN
    SELECT * INTO v_click
    FROM public.dcds_affiliate_clicks
    WHERE id = v_order.affiliate_click_id;

    IF NOT FOUND OR v_click.affiliate_user_id = v_order.user_id THEN
      RETURN NEW;
    END IF;

    INSERT INTO public.dcds_affiliate_commissions AS existing_commission (
      order_id, affiliate_user_id, course_id, gross_amount,
      affiliate_commission, dcds_share, currency, status
    )
    VALUES (
      v_order.id,
      v_click.affiliate_user_id,
      v_order.course_id,
      v_order.amount,
      round(v_order.amount * 0.40, 2),
      round(v_order.amount * 0.60, 2),
      upper(v_order.currency),
      'pending'
    )
    ON CONFLICT (order_id) DO UPDATE SET
      gross_amount = EXCLUDED.gross_amount,
      affiliate_commission = EXCLUDED.affiliate_commission,
      dcds_share = EXCLUDED.dcds_share,
      currency = EXCLUDED.currency,
      status = CASE
        WHEN existing_commission.status = 'paid' THEN 'paid'
        ELSE 'pending'
      END,
      updated_at = now();

    UPDATE public.dcds_affiliate_clicks
    SET converted_order_id = v_order.id
    WHERE id = v_click.id AND converted_order_id IS NULL;
  ELSE
    UPDATE public.dcds_affiliate_commissions
    SET status = 'reversed', updated_at = now()
    WHERE order_id = v_order.id AND status <> 'reversed';
  END IF;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.dcds_create_affiliate_commission_from_payment() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_dcds_affiliate_commission_on_payment ON public.payments;
CREATE TRIGGER trg_dcds_affiliate_commission_on_payment
AFTER INSERT OR UPDATE OF status ON public.payments
FOR EACH ROW EXECUTE FUNCTION private.dcds_create_affiliate_commission_from_payment();

ALTER TABLE public.dcds_affiliate_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dcds_affiliate_membership_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dcds_affiliate_clicks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dcds_affiliate_commissions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.dcds_affiliate_profiles FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.dcds_affiliate_membership_payments FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.dcds_affiliate_clicks FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.dcds_affiliate_commissions FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.dcds_affiliate_profiles TO authenticated;
GRANT SELECT ON public.dcds_affiliate_membership_payments TO authenticated;
GRANT SELECT ON public.dcds_affiliate_clicks TO authenticated;
GRANT SELECT ON public.dcds_affiliate_commissions TO authenticated;
GRANT ALL ON public.dcds_affiliate_profiles TO service_role;
GRANT ALL ON public.dcds_affiliate_membership_payments TO service_role;
GRANT ALL ON public.dcds_affiliate_clicks TO service_role;
GRANT ALL ON public.dcds_affiliate_commissions TO service_role;

DROP POLICY IF EXISTS "Affiliates read own profile" ON public.dcds_affiliate_profiles;
CREATE POLICY "Affiliates read own profile"
  ON public.dcds_affiliate_profiles FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Affiliates read own membership payments" ON public.dcds_affiliate_membership_payments;
CREATE POLICY "Affiliates read own membership payments"
  ON public.dcds_affiliate_membership_payments FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Affiliates read own clicks" ON public.dcds_affiliate_clicks;
CREATE POLICY "Affiliates read own clicks"
  ON public.dcds_affiliate_clicks FOR SELECT TO authenticated
  USING (affiliate_user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Affiliates read own commissions" ON public.dcds_affiliate_commissions;
CREATE POLICY "Affiliates read own commissions"
  ON public.dcds_affiliate_commissions FOR SELECT TO authenticated
  USING (affiliate_user_id = (SELECT auth.uid()));

COMMENT ON TABLE public.dcds_affiliate_profiles IS
  'Independent DCDS Affiliate Marketing memberships. The designated Superintendent Admin is exempt only when the private owner-identity mapping verifies.';
COMMENT ON TABLE public.dcds_affiliate_clicks IS
  'Course-specific 30-day affiliate attribution clicks; a click is accepted only for an active affiliate membership.';
COMMENT ON TABLE public.dcds_affiliate_commissions IS
  'Separate affiliate commission ledger: 40% to the affiliate and 60% to DCDS from a verified successful course payment; not the legacy ambassador reward ledger.';
