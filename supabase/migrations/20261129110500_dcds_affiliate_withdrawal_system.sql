-- Independent affiliate bank accounts, commission reservations and cash-out lifecycle.
-- Nigerian NGN withdrawals only. This does not modify the Ambassador Rewards payout ledger.

CREATE TABLE IF NOT EXISTS public.dcds_affiliate_payout_accounts (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES public.dcds_affiliate_profiles(user_id) ON DELETE RESTRICT,
  bank_code text NOT NULL CHECK (bank_code ~ '^[0-9]{2,10}$'),
  bank_name text NOT NULL CHECK (length(trim(bank_name)) BETWEEN 2 AND 120),
  account_name text NOT NULL CHECK (length(trim(account_name)) BETWEEN 2 AND 160),
  account_number_ciphertext text NOT NULL,
  account_number_last4 text NOT NULL CHECK (account_number_last4 ~ '^[0-9]{4}$'),
  verification_status text NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN ('pending','verified','rejected','disabled')),
  verified_at timestamptz,
  verification_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.dcds_affiliate_withdrawals (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.dcds_affiliate_profiles(user_id) ON DELETE RESTRICT,
  payout_account_id uuid NOT NULL REFERENCES public.dcds_affiliate_payout_accounts(id) ON DELETE RESTRICT,
  amount numeric(14,2) NOT NULL CHECK (amount >= 20000.00),
  currency text NOT NULL DEFAULT 'NGN' CHECK (currency = 'NGN'),
  status text NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested','approved','paid','rejected','manual_review')),
  transfer_reference text UNIQUE,
  admin_note text,
  requested_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS dcds_affiliate_one_open_withdrawal_idx
  ON public.dcds_affiliate_withdrawals(user_id)
  WHERE status IN ('requested','approved','manual_review');
CREATE INDEX IF NOT EXISTS dcds_affiliate_withdrawals_status_date_idx
  ON public.dcds_affiliate_withdrawals(status, requested_at DESC);
CREATE INDEX IF NOT EXISTS dcds_affiliate_withdrawals_user_date_idx
  ON public.dcds_affiliate_withdrawals(user_id, requested_at DESC);

CREATE TABLE IF NOT EXISTS public.dcds_affiliate_withdrawal_allocations (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  withdrawal_id uuid NOT NULL REFERENCES public.dcds_affiliate_withdrawals(id) ON DELETE RESTRICT,
  commission_id uuid NOT NULL REFERENCES public.dcds_affiliate_commissions(id) ON DELETE RESTRICT,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'reserved'
    CHECK (status IN ('reserved','paid','released')),
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  released_at timestamptz,
  UNIQUE (withdrawal_id, commission_id)
);
CREATE INDEX IF NOT EXISTS dcds_affiliate_withdrawal_allocations_commission_idx
  ON public.dcds_affiliate_withdrawal_allocations(commission_id, status);

CREATE TABLE IF NOT EXISTS public.dcds_affiliate_withdrawal_events (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  withdrawal_id uuid NOT NULL REFERENCES public.dcds_affiliate_withdrawals(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.dcds_affiliate_profiles(user_id) ON DELETE RESTRICT,
  event_type text NOT NULL,
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dcds_affiliate_withdrawal_events_request_idx
  ON public.dcds_affiliate_withdrawal_events(withdrawal_id, created_at DESC);

ALTER TABLE public.dcds_affiliate_payout_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dcds_affiliate_withdrawals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dcds_affiliate_withdrawal_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dcds_affiliate_withdrawal_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.dcds_affiliate_payout_accounts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.dcds_affiliate_withdrawals FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.dcds_affiliate_withdrawal_allocations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.dcds_affiliate_withdrawal_events FROM PUBLIC, anon, authenticated;

GRANT ALL ON public.dcds_affiliate_payout_accounts TO service_role;
GRANT ALL ON public.dcds_affiliate_withdrawals TO service_role;
GRANT ALL ON public.dcds_affiliate_withdrawal_allocations TO service_role;
GRANT ALL ON public.dcds_affiliate_withdrawal_events TO service_role;

CREATE OR REPLACE FUNCTION public.dcds_affiliate_create_withdrawal(
  p_user_id uuid,
  p_amount numeric
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_profile public.dcds_affiliate_profiles%ROWTYPE;
  v_account public.dcds_affiliate_payout_accounts%ROWTYPE;
  v_withdrawal_id uuid;
  v_reference text;
  v_available numeric(14,2);
  v_remaining numeric(14,2);
  v_row record;
  v_allocate numeric(14,2);
BEGIN
  IF p_user_id IS NULL OR p_amount IS NULL OR p_amount < 20000.00
     OR p_amount > 100000000.00 OR p_amount <> round(p_amount, 2) THEN
    RAISE EXCEPTION 'The minimum affiliate withdrawal is ₦20,000. Enter a valid NGN amount.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_profile
  FROM public.dcds_affiliate_profiles
  WHERE user_id = p_user_id
  FOR UPDATE;
  IF NOT FOUND OR v_profile.membership_status = 'suspended' THEN
    RAISE EXCEPTION 'An eligible DCDS affiliate account is required to request a withdrawal.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_account
  FROM public.dcds_affiliate_payout_accounts
  WHERE user_id = p_user_id AND verification_status = 'verified'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Save and verify a Nigerian bank account before requesting a withdrawal.' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.dcds_affiliate_withdrawals
    WHERE user_id = p_user_id AND status IN ('requested','approved','manual_review')
  ) THEN
    RAISE EXCEPTION 'You already have an affiliate withdrawal request being processed.' USING ERRCODE = '23505';
  END IF;

  SELECT coalesce(sum(greatest(
    c.affiliate_commission - coalesce((
      SELECT sum(a.amount)
      FROM public.dcds_affiliate_withdrawal_allocations a
      WHERE a.commission_id = c.id AND a.status IN ('reserved','paid')
    ), 0), 0)), 0)::numeric(14,2)
  INTO v_available
  FROM public.dcds_affiliate_commissions c
  WHERE c.affiliate_user_id = p_user_id
    AND c.currency = 'NGN'
    AND c.status IN ('pending','approved','available');

  IF p_amount > v_available THEN
    RAISE EXCEPTION 'Your available NGN commission balance is below the amount requested.' USING ERRCODE = '22023';
  END IF;

  v_withdrawal_id := pg_catalog.gen_random_uuid();
  v_reference := 'DCDS-AFF-' || upper(replace(v_withdrawal_id::text, '-', ''));

  INSERT INTO public.dcds_affiliate_withdrawals (
    id, user_id, payout_account_id, amount, currency, status, transfer_reference
  ) VALUES (
    v_withdrawal_id, p_user_id, v_account.id, p_amount, 'NGN', 'requested', v_reference
  );

  v_remaining := p_amount;
  FOR v_row IN
    SELECT
      c.id,
      greatest(c.affiliate_commission - coalesce((
        SELECT sum(a.amount)
        FROM public.dcds_affiliate_withdrawal_allocations a
        WHERE a.commission_id = c.id AND a.status IN ('reserved','paid')
      ), 0), 0)::numeric(14,2) AS remaining
    FROM public.dcds_affiliate_commissions c
    WHERE c.affiliate_user_id = p_user_id
      AND c.currency = 'NGN'
      AND c.status IN ('pending','approved','available')
    ORDER BY c.created_at, c.id
    FOR UPDATE OF c
  LOOP
    EXIT WHEN v_remaining <= 0;
    v_allocate := least(v_remaining, v_row.remaining);
    IF v_allocate > 0 THEN
      INSERT INTO public.dcds_affiliate_withdrawal_allocations (
        withdrawal_id, commission_id, amount, status
      ) VALUES (v_withdrawal_id, v_row.id, v_allocate, 'reserved');
      v_remaining := v_remaining - v_allocate;
    END IF;
  END LOOP;

  IF v_remaining > 0.00 THEN
    RAISE EXCEPTION 'Commission balances changed while reserving this withdrawal. Refresh and try again.' USING ERRCODE = '40001';
  END IF;

  INSERT INTO public.dcds_affiliate_withdrawal_events (
    withdrawal_id, user_id, event_type, details
  ) VALUES (
    v_withdrawal_id, p_user_id, 'requested',
    pg_catalog.jsonb_build_object(
      'amount', p_amount, 'currency', 'NGN',
      'bank_name', v_account.bank_name,
      'account_last4', v_account.account_number_last4,
      'minimum_withdrawal', 20000
    )
  );

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'withdrawal_id', v_withdrawal_id,
    'amount', p_amount,
    'currency', 'NGN',
    'status', 'requested',
    'transfer_reference', v_reference,
    'message', 'Your withdrawal request has been submitted for DCDS review.'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.dcds_affiliate_create_withdrawal(uuid, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dcds_affiliate_create_withdrawal(uuid, numeric) TO service_role;

CREATE OR REPLACE FUNCTION public.dcds_affiliate_transition_withdrawal(
  p_withdrawal_id uuid,
  p_new_status text,
  p_actor_user_id uuid,
  p_transfer_reference text DEFAULT NULL,
  p_admin_note text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_request public.dcds_affiliate_withdrawals%ROWTYPE;
  v_reference text;
  v_note text;
BEGIN
  IF p_withdrawal_id IS NULL OR p_actor_user_id IS NULL
     OR p_new_status NOT IN ('approved','paid','rejected') THEN
    RAISE EXCEPTION 'Invalid affiliate withdrawal review request.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.dcds_admins d
    JOIN public.admin_users a ON a.user_id = d.user_id
    WHERE d.user_id = p_actor_user_id AND a.role = 'super_admin'
  ) THEN
    RAISE EXCEPTION 'Only the DCDS Superintendent Admin can review affiliate withdrawals.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_request
  FROM public.dcds_affiliate_withdrawals
  WHERE id = p_withdrawal_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Affiliate withdrawal request not found.' USING ERRCODE = 'P0002';
  END IF;

  v_note := nullif(left(trim(coalesce(p_admin_note, '')), 500), '');

  IF p_new_status = 'approved' THEN
    IF v_request.status NOT IN ('requested','manual_review') THEN
      RAISE EXCEPTION 'Only a new or reviewed withdrawal request can be approved.' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM public.dcds_affiliate_withdrawal_allocations a
      JOIN public.dcds_affiliate_commissions c ON c.id = a.commission_id
      WHERE a.withdrawal_id = p_withdrawal_id
        AND a.status = 'reserved'
        AND c.status = 'reversed'
    ) THEN
      RAISE EXCEPTION 'This request contains a reversed course commission and cannot be approved.' USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.dcds_affiliate_withdrawals
    SET status = 'approved', admin_note = v_note, updated_at = now()
    WHERE id = p_withdrawal_id;

  ELSIF p_new_status = 'paid' THEN
    v_reference := nullif(left(trim(coalesce(p_transfer_reference, '')), 120), '');
    IF v_request.status <> 'approved' OR v_reference IS NULL THEN
      RAISE EXCEPTION 'Approve the request first and enter the confirmed bank transfer reference.' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.dcds_affiliate_withdrawals
      WHERE transfer_reference = v_reference AND id <> p_withdrawal_id
    ) THEN
      RAISE EXCEPTION 'This transfer reference has already been used.' USING ERRCODE = '23505';
    END IF;
    UPDATE public.dcds_affiliate_withdrawals
    SET status = 'paid', transfer_reference = v_reference,
        admin_note = v_note, processed_at = now(), updated_at = now()
    WHERE id = p_withdrawal_id;
    UPDATE public.dcds_affiliate_withdrawal_allocations
    SET status = 'paid', paid_at = now()
    WHERE withdrawal_id = p_withdrawal_id AND status = 'reserved';

  ELSIF p_new_status = 'rejected' THEN
    IF v_request.status NOT IN ('requested','approved','manual_review') THEN
      RAISE EXCEPTION 'This withdrawal request is already closed.' USING ERRCODE = 'P0001';
    END IF;
    IF v_note IS NULL OR length(v_note) < 8 THEN
      RAISE EXCEPTION 'Enter a clear reason before rejecting a withdrawal request.' USING ERRCODE = '22023';
    END IF;
    UPDATE public.dcds_affiliate_withdrawals
    SET status = 'rejected', admin_note = v_note,
        processed_at = now(), updated_at = now()
    WHERE id = p_withdrawal_id;
    UPDATE public.dcds_affiliate_withdrawal_allocations
    SET status = 'released', released_at = now()
    WHERE withdrawal_id = p_withdrawal_id AND status = 'reserved';
  END IF;

  INSERT INTO public.dcds_affiliate_withdrawal_events (
    withdrawal_id, user_id, event_type, actor_user_id, details
  ) VALUES (
    p_withdrawal_id, v_request.user_id, p_new_status, p_actor_user_id,
    pg_catalog.jsonb_build_object(
      'amount', v_request.amount,
      'transfer_reference', CASE WHEN p_new_status = 'paid' THEN v_reference ELSE NULL END,
      'admin_note', v_note
    )
  );

  RETURN pg_catalog.jsonb_build_object('success', true, 'status', p_new_status);
END;
$function$;

REVOKE ALL ON FUNCTION public.dcds_affiliate_transition_withdrawal(uuid, text, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dcds_affiliate_transition_withdrawal(uuid, text, uuid, text, text) TO service_role;

-- If a sale is reversed while its commission is reserved for a withdrawal, stop the
-- payout for Superintendent Admin review. Already-paid withdrawals receive an audit event.
CREATE OR REPLACE FUNCTION private.dcds_flag_affiliate_withdrawal_reversal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_request record;
BEGIN
  IF NEW.status = 'reversed' AND OLD.status IS DISTINCT FROM 'reversed' THEN
    FOR v_request IN
      SELECT DISTINCT w.id, w.user_id, w.amount
      FROM public.dcds_affiliate_withdrawal_allocations a
      JOIN public.dcds_affiliate_withdrawals w ON w.id = a.withdrawal_id
      WHERE a.commission_id = NEW.id
        AND a.status = 'reserved'
        AND w.status IN ('requested','approved')
      FOR UPDATE OF w
    LOOP
      UPDATE public.dcds_affiliate_withdrawals
      SET status = 'manual_review',
          admin_note = 'A related course payment was reversed. Superintendent Admin review is required before payout.',
          updated_at = now()
      WHERE id = v_request.id;
      INSERT INTO public.dcds_affiliate_withdrawal_events (
        withdrawal_id, user_id, event_type, details
      ) VALUES (
        v_request.id, v_request.user_id, 'commission_reversed',
        pg_catalog.jsonb_build_object('commission_id', NEW.id, 'order_id', NEW.order_id)
      );
    END LOOP;

    INSERT INTO public.dcds_affiliate_withdrawal_events (
      withdrawal_id, user_id, event_type, details
    )
    SELECT DISTINCT w.id, w.user_id, 'commission_reversed_after_payout',
      pg_catalog.jsonb_build_object('commission_id', NEW.id, 'order_id', NEW.order_id,
        'note', 'A course payment was reversed after this affiliate withdrawal had been marked paid.')
    FROM public.dcds_affiliate_withdrawal_allocations a
    JOIN public.dcds_affiliate_withdrawals w ON w.id = a.withdrawal_id
    WHERE a.commission_id = NEW.id
      AND a.status = 'paid'
      AND w.status = 'paid';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.dcds_flag_affiliate_withdrawal_reversal() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_dcds_affiliate_withdrawal_reversal_review ON public.dcds_affiliate_commissions;
CREATE TRIGGER trg_dcds_affiliate_withdrawal_reversal_review
AFTER UPDATE OF status ON public.dcds_affiliate_commissions
FOR EACH ROW EXECUTE FUNCTION private.dcds_flag_affiliate_withdrawal_reversal();

COMMENT ON TABLE public.dcds_affiliate_payout_accounts IS
  'Encrypted Nigerian bank account details for the independent DCDS Affiliate Marketing programme. Accessible only through its authenticated Edge Function.';
COMMENT ON TABLE public.dcds_affiliate_withdrawals IS
  'Independent DCDS affiliate NGN withdrawal requests. Minimum ₦20,000; Superintendent Admin approval and manually confirmed bank transfer required.';
COMMENT ON TABLE public.dcds_affiliate_withdrawal_allocations IS
  'Atomic reservation of affiliate commission ledger amounts against a withdrawal. Released on rejection; settled on confirmed payment.';
