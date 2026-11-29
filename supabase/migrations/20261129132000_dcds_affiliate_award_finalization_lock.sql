CREATE OR REPLACE FUNCTION private.dcds_finalize_affiliate_seasons()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_year integer;
  v_winner record;
  v_win_count integer;
  v_new_rate numeric(5,2);
BEGIN
  FOR v_year IN
    SELECT DISTINCT extract(year FROM c.created_at AT TIME ZONE 'Africa/Lagos')::integer AS season_year
    FROM public.dcds_affiliate_commissions c
    WHERE extract(year FROM c.created_at AT TIME ZONE 'Africa/Lagos')::integer
      < extract(year FROM now() AT TIME ZONE 'Africa/Lagos')::integer
    ORDER BY season_year
  LOOP
    PERFORM pg_catalog.pg_advisory_xact_lock(287641,v_year);
    IF now() < (pg_catalog.make_timestamptz(v_year+1,1,8,0,0,0,'Africa/Lagos')) THEN
      CONTINUE;
    END IF;
    IF EXISTS (SELECT 1 FROM public.dcds_affiliate_annual_awards a WHERE a.season_year=v_year) THEN
      CONTINUE;
    END IF;

    PERFORM private.dcds_sync_affiliate_badges(p.user_id,v_year)
    FROM public.dcds_affiliate_profiles p
    WHERE EXISTS (
      SELECT 1 FROM public.dcds_affiliate_commissions c
      WHERE c.affiliate_user_id=p.user_id
        AND extract(year FROM c.created_at AT TIME ZONE 'Africa/Lagos')::integer=v_year
    );

    WITH season_sales AS (
      SELECT
        c.affiliate_user_id,
        count(DISTINCT c.order_id)::integer AS verified_sales,
        coalesce(sum(c.gross_amount) FILTER (WHERE c.currency='NGN'),0)::numeric(14,2) AS total_ngn_sales,
        min(c.created_at) AS first_sale_at
      FROM public.dcds_affiliate_commissions c
      WHERE c.status<>'reversed'
        AND extract(year FROM c.created_at AT TIME ZONE 'Africa/Lagos')::integer=v_year
      GROUP BY c.affiliate_user_id
    )
    SELECT s.affiliate_user_id,s.verified_sales,s.total_ngn_sales
    INTO v_winner
    FROM season_sales s
    JOIN public.dcds_affiliate_profiles p ON p.user_id=s.affiliate_user_id
    WHERE s.verified_sales >= 50
      AND NOT private.dcds_is_designated_superintendent(p.user_id)
      AND (SELECT count(*) FROM public.dcds_affiliate_badges b
           WHERE b.user_id=p.user_id AND b.season_year=v_year
             AND b.status='earned')=5
    ORDER BY s.verified_sales DESC,s.total_ngn_sales DESC,s.first_sale_at ASC,p.affiliate_code ASC
    LIMIT 1;

    IF FOUND THEN
      SELECT count(*)::integer + 1 INTO v_win_count
      FROM public.dcds_affiliate_annual_awards a
      WHERE a.winner_user_id=v_winner.affiliate_user_id;

      v_new_rate := CASE WHEN v_win_count >= 2 THEN 50.00 ELSE 45.00 END;

      INSERT INTO public.dcds_affiliate_annual_awards(
        season_year,winner_user_id,verified_sales,total_ngn_sales,awarded_rate,finalized_at
      )
      VALUES(v_year,v_winner.affiliate_user_id,v_winner.verified_sales,
        v_winner.total_ngn_sales,v_new_rate,now());

      UPDATE public.dcds_affiliate_profiles
      SET supreme_championship_count=v_win_count,
          commission_rate=greatest(commission_rate,v_new_rate),
          commission_rate_unlocked_at=coalesce(commission_rate_unlocked_at,now()),
          updated_at=now()
      WHERE user_id=v_winner.affiliate_user_id;
    ELSE
      INSERT INTO public.dcds_affiliate_annual_awards(
        season_year,winner_user_id,verified_sales,total_ngn_sales,awarded_rate,finalized_at,notes
      ) VALUES(
        v_year,NULL,0,0,NULL,now(),
        'Season finalized with no eligible annual champion. Eligibility requires the full five-badge ladder and at least 50 verified sales.'
      );
    END IF;
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION private.dcds_finalize_affiliate_seasons() FROM PUBLIC,anon,authenticated;
