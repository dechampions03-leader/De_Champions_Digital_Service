-- Limit Affiliate withdrawal approval authority to the protected, designated Superintendent Admin identity.
CREATE OR REPLACE FUNCTION public.dcds_affiliate_is_designated_superintendent(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT private.dcds_is_designated_superintendent(p_user_id);
$function$;
REVOKE ALL ON FUNCTION public.dcds_affiliate_is_designated_superintendent(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dcds_affiliate_is_designated_superintendent(uuid) TO service_role;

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

  IF NOT private.dcds_is_designated_superintendent(p_actor_user_id) THEN
    RAISE EXCEPTION 'Only the designated DCDS Superintendent Admin can review affiliate withdrawals.' USING ERRCODE = '42501';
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
