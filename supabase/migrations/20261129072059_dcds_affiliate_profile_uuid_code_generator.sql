-- Repair affiliate profile code generation using the built-in PostgreSQL UUID generator.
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
      v_code := 'DCDS-' || upper(substr(replace(pg_catalog.gen_random_uuid()::text, '-', ''), 1, 10));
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
