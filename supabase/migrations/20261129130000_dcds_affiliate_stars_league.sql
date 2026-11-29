-- DCDS Affiliate Stars League: calendar-year badge ladder, public leaderboard and earned commission rates.
-- Affiliate commission upgrades are permanent once earned and apply to future successful sales only.

ALTER TABLE public.dcds_affiliate_profiles
  ADD COLUMN commission_rate numeric(5,2) NOT NULL DEFAULT 40.00
    CHECK (commission_rate IN (40.00,45.00,50.00)),
  ADD COLUMN commission_rate_unlocked_at timestamptz,
  ADD COLUMN supreme_championship_count integer NOT NULL DEFAULT 0
    CHECK (supreme_championship_count >= 0),
  ADD COLUMN public_display_name text,
  ADD COLUMN leaderboard_visible boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS public.dcds_affiliate_badge_catalog (
  badge_code text PRIMARY KEY,
  badge_name text NOT NULL,
  badge_symbol text NOT NULL,
  description text NOT NULL,
  required_verified_sales integer NOT NULL UNIQUE CHECK (required_verified_sales > 0),
  display_order integer NOT NULL UNIQUE
);

INSERT INTO public.dcds_affiliate_badge_catalog
  (badge_code,badge_name,badge_symbol,description,required_verified_sales,display_order)
VALUES
  ('bronze_spark','Bronze Spark','✦','Your first five verified course sales.',5,1),
  ('silver_star','Silver Star','★','Ten verified course sales. Your momentum is growing.',10,2),
  ('gold_star','Gold Star','✧','Twenty verified course sales. A shining DCDS performer.',20,3),
  ('platinum_star','Platinum Star','✪','Thirty-five verified course sales. You are among the elite.',35,4),
  ('diamond_elite','Diamond Elite','◆','Fifty verified course sales. You have completed the full annual badge ladder.',50,5)
ON CONFLICT (badge_code) DO UPDATE SET
  badge_name=EXCLUDED.badge_name,
  badge_symbol=EXCLUDED.badge_symbol,
  description=EXCLUDED.description,
  required_verified_sales=EXCLUDED.required_verified_sales,
  display_order=EXCLUDED.display_order;

CREATE TABLE IF NOT EXISTS public.dcds_affiliate_badges (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.dcds_affiliate_profiles(user_id) ON DELETE RESTRICT,
  season_year integer NOT NULL CHECK (season_year BETWEEN 2020 AND 2200),
  badge_code text NOT NULL REFERENCES public.dcds_affiliate_badge_catalog(badge_code) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'earned' CHECK (status IN ('earned','revoked')),
  earned_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id,season_year,badge_code)
);
CREATE INDEX IF NOT EXISTS dcds_affiliate_badges_year_status_idx
  ON public.dcds_affiliate_badges(season_year,status,badge_code);

CREATE TABLE IF NOT EXISTS public.dcds_affiliate_annual_awards (
  season_year integer PRIMARY KEY CHECK (season_year BETWEEN 2020 AND 2200),
  winner_user_id uuid REFERENCES public.dcds_affiliate_profiles(user_id) ON DELETE RESTRICT,
  verified_sales integer NOT NULL DEFAULT 0 CHECK (verified_sales >= 0),
  total_ngn_sales numeric(14,2) NOT NULL DEFAULT 0 CHECK (total_ngn_sales >= 0),
  awarded_rate numeric(5,2),
  finalized_at timestamptz NOT NULL DEFAULT now(),
  notes text NOT NULL DEFAULT 'Annual season finalized after the seven-day reconciliation period.'
);
CREATE INDEX IF NOT EXISTS dcds_affiliate_annual_awards_winner_idx
  ON public.dcds_affiliate_annual_awards(winner_user_id,season_year)
  WHERE winner_user_id IS NOT NULL;

ALTER TABLE public.dcds_affiliate_badge_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dcds_affiliate_badges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dcds_affiliate_annual_awards ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.dcds_affiliate_badge_catalog FROM PUBLIC,anon,authenticated;
REVOKE ALL ON public.dcds_affiliate_badges FROM PUBLIC,anon,authenticated;
REVOKE ALL ON public.dcds_affiliate_annual_awards FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.dcds_affiliate_badge_catalog TO service_role;
GRANT ALL ON public.dcds_affiliate_badges TO service_role;
GRANT ALL ON public.dcds_affiliate_annual_awards TO service_role;

CREATE OR REPLACE FUNCTION private.dcds_sync_affiliate_badges(
  p_user_id uuid,
  p_season_year integer
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_sales integer;
  v_badge record;
BEGIN
  IF p_user_id IS NULL OR p_season_year IS NULL THEN
    RETURN;
  END IF;

  SELECT count(*)::integer INTO v_sales
  FROM public.dcds_affiliate_commissions c
  WHERE c.affiliate_user_id = p_user_id
    AND c.status <> 'reversed'
    AND (c.created_at AT TIME ZONE 'Africa/Lagos') >= pg_catalog.make_date(p_season_year,1,1)
    AND (c.created_at AT TIME ZONE 'Africa/Lagos') < pg_catalog.make_date(p_season_year+1,1,1);

  FOR v_badge IN
    SELECT badge_code,required_verified_sales
    FROM public.dcds_affiliate_badge_catalog
    ORDER BY display_order
  LOOP
    IF v_sales >= v_badge.required_verified_sales THEN
      INSERT INTO public.dcds_affiliate_badges(user_id,season_year,badge_code,status,earned_at,revoked_at,updated_at)
      VALUES(p_user_id,p_season_year,v_badge.badge_code,'earned',now(),NULL,now())
      ON CONFLICT(user_id,season_year,badge_code) DO UPDATE
        SET status='earned',revoked_at=NULL,updated_at=now();
    ELSE
      UPDATE public.dcds_affiliate_badges
      SET status='revoked',revoked_at=coalesce(revoked_at,now()),updated_at=now()
      WHERE user_id=p_user_id AND season_year=p_season_year
        AND badge_code=v_badge.badge_code AND status<>'revoked';
    END IF;
  END LOOP;
END;
$function$;
REVOKE ALL ON FUNCTION private.dcds_sync_affiliate_badges(uuid,integer) FROM PUBLIC,anon,authenticated;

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

CREATE OR REPLACE FUNCTION public.dcds_affiliate_get_stars_league(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_year integer := extract(year FROM now() AT TIME ZONE 'Africa/Lagos')::integer;
  v_profile public.dcds_affiliate_profiles%ROWTYPE;
  v_sales integer := 0;
  v_ngn_sales numeric(14,2) := 0;
  v_rank integer;
  v_win_count integer := 0;
  v_badge_count integer := 0;
  v_badges jsonb;
  v_leaderboard jsonb;
  v_awards jsonb;
BEGIN
  IF p_user_id IS NULL OR NOT EXISTS(SELECT 1 FROM auth.users WHERE id=p_user_id) THEN
    RAISE EXCEPTION 'A verified DCDS affiliate account is required.' USING ERRCODE='42501';
  END IF;

  PERFORM private.dcds_finalize_affiliate_seasons();
  PERFORM private.dcds_sync_affiliate_badges(p_user_id,v_year);

  SELECT * INTO v_profile FROM public.dcds_affiliate_profiles WHERE user_id=p_user_id;
  SELECT count(*)::integer,
    coalesce(sum(c.gross_amount) FILTER (WHERE c.currency='NGN'),0)::numeric(14,2)
  INTO v_sales,v_ngn_sales
  FROM public.dcds_affiliate_commissions c
  WHERE c.affiliate_user_id=p_user_id AND c.status<>'reversed'
    AND extract(year FROM c.created_at AT TIME ZONE 'Africa/Lagos')::integer=v_year;

  WITH season_sales AS (
    SELECT c.affiliate_user_id,
      count(DISTINCT c.order_id)::integer AS verified_sales,
      coalesce(sum(c.gross_amount) FILTER (WHERE c.currency='NGN'),0)::numeric(14,2) AS total_ngn_sales,
      count(DISTINCT o.user_id)::integer AS unique_learners,
      min(c.created_at) AS first_sale_at
    FROM public.dcds_affiliate_commissions c
    LEFT JOIN public.orders o ON o.id=c.order_id
    WHERE c.status<>'reversed'
      AND extract(year FROM c.created_at AT TIME ZONE 'Africa/Lagos')::integer=v_year
    GROUP BY c.affiliate_user_id
  ), ranked AS (
    SELECT p.user_id,
      coalesce(nullif(trim(p.public_display_name),''),'DCDS Affiliate '||right(p.affiliate_code,4)) AS display_name,
      p.affiliate_code,p.commission_rate,
      s.verified_sales,s.unique_learners,s.total_ngn_sales,
      row_number() OVER(ORDER BY s.verified_sales DESC,s.total_ngn_sales DESC,s.first_sale_at ASC,p.affiliate_code ASC)::integer AS rank
    FROM season_sales s
    JOIN public.dcds_affiliate_profiles p ON p.user_id=s.affiliate_user_id
    WHERE p.leaderboard_visible=true
      AND NOT private.dcds_is_designated_superintendent(p.user_id)
      AND s.verified_sales>0
  )
  SELECT rank INTO v_rank FROM ranked WHERE user_id=p_user_id;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'code',c.badge_code,'name',c.badge_name,'symbol',c.badge_symbol,
    'description',c.description,'required_sales',c.required_verified_sales,
    'earned',coalesce(b.status='earned',false),'earned_at',b.earned_at
  ) ORDER BY c.display_order),'[]'::jsonb)
  INTO v_badges
  FROM public.dcds_affiliate_badge_catalog c
  LEFT JOIN public.dcds_affiliate_badges b
    ON b.badge_code=c.badge_code AND b.user_id=p_user_id
    AND b.season_year=v_year AND b.status='earned';

  SELECT count(*)::integer INTO v_badge_count
  FROM public.dcds_affiliate_badges
  WHERE user_id=p_user_id AND season_year=v_year AND status='earned';

  SELECT count(*)::integer INTO v_win_count
  FROM public.dcds_affiliate_annual_awards
  WHERE winner_user_id=p_user_id;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'rank',rank,'display_name',display_name,'verified_sales',verified_sales,
    'unique_learners',unique_learners,'commission_rate',commission_rate
  ) ORDER BY rank),'[]'::jsonb)
  INTO v_leaderboard
  FROM (
    SELECT p.user_id,
      coalesce(nullif(trim(p.public_display_name),''),'DCDS Affiliate '||right(p.affiliate_code,4)) AS display_name,
      p.commission_rate,
      count(DISTINCT c.order_id)::integer AS verified_sales,
      count(DISTINCT o.user_id)::integer AS unique_learners,
      coalesce(sum(c.gross_amount) FILTER (WHERE c.currency='NGN'),0)::numeric(14,2) AS ngn_sales,
      min(c.created_at) AS first_sale_at,
      row_number() OVER(ORDER BY count(DISTINCT c.order_id) DESC,
        coalesce(sum(c.gross_amount) FILTER (WHERE c.currency='NGN'),0) DESC,
        min(c.created_at) ASC,p.affiliate_code ASC)::integer AS rank
    FROM public.dcds_affiliate_profiles p
    JOIN public.dcds_affiliate_commissions c ON c.affiliate_user_id=p.user_id
    LEFT JOIN public.orders o ON o.id=c.order_id
    WHERE c.status<>'reversed'
      AND extract(year FROM c.created_at AT TIME ZONE 'Africa/Lagos')::integer=v_year
      AND p.leaderboard_visible=true
      AND NOT private.dcds_is_designated_superintendent(p.user_id)
    GROUP BY p.user_id,p.public_display_name,p.affiliate_code,p.commission_rate
  ) ranked
  WHERE rank<=50;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'year',a.season_year,'is_champion',a.winner_user_id=p_user_id,
    'verified_sales',a.verified_sales,'awarded_rate',a.awarded_rate
  ) ORDER BY a.season_year DESC),'[]'::jsonb)
  INTO v_awards
  FROM public.dcds_affiliate_annual_awards a
  WHERE a.winner_user_id=p_user_id;

  RETURN jsonb_build_object(
    'season_year',v_year,
    'verified_sales',v_sales,
    'ngn_sales',v_ngn_sales,
    'current_rank',v_rank,
    'badge_count',v_badge_count,
    'badges',v_badges,
    'current_commission_rate',coalesce(v_profile.commission_rate,40),
    'next_commission_rate',CASE WHEN v_profile.commission_rate>=50 THEN 50
      WHEN v_win_count>=1 THEN 50 ELSE 45 END,
    'annual_championships',v_win_count,
    'supreme_champion',v_win_count>=2,
    'leaderboard_visible',v_profile.leaderboard_visible,
    'public_display_name',coalesce(nullif(trim(v_profile.public_display_name),''),'DCDS Affiliate '||right(v_profile.affiliate_code,4)),
    'leaderboard',v_leaderboard,
    'annual_awards',v_awards,
    'badge_thresholds',jsonb_build_array(5,10,20,35,50),
    'championship_rules',jsonb_build_object(
      'annual_champion_minimum_sales',50,
      '45_percent','Win a completed January–December season after earning all five annual badges.',
      '50_percent','Win two completed January–December seasons. The 50% rate is the permanent maximum.'
    )
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.dcds_affiliate_get_stars_league(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.dcds_affiliate_get_stars_league(uuid) TO service_role;

-- Rates are locked at the first verified commission creation for an order.
CREATE OR REPLACE FUNCTION private.dcds_create_affiliate_commission_from_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_order public.orders%ROWTYPE;
  v_click public.dcds_affiliate_clicks%ROWTYPE;
  v_affiliate_rate numeric(5,2);
  v_dcds_rate numeric(5,2);
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id=NEW.order_id;
  IF NOT FOUND OR v_order.affiliate_click_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.status='successful' THEN
    SELECT * INTO v_click FROM public.dcds_affiliate_clicks WHERE id=v_order.affiliate_click_id;
    IF NOT FOUND OR v_click.affiliate_user_id=v_order.user_id THEN
      RETURN NEW;
    END IF;

    PERFORM private.dcds_finalize_affiliate_seasons();

    SELECT coalesce(commission_rate,40.00) INTO v_affiliate_rate
    FROM public.dcds_affiliate_profiles WHERE user_id=v_click.affiliate_user_id;
    v_affiliate_rate := coalesce(v_affiliate_rate,40.00);
    v_dcds_rate := 100.00-v_affiliate_rate;

    INSERT INTO public.dcds_affiliate_commissions AS existing_commission(
      order_id,affiliate_user_id,course_id,gross_amount,
      affiliate_commission,dcds_share,currency,commission_rate,dcds_rate,status
    )
    VALUES(
      v_order.id,v_click.affiliate_user_id,v_order.course_id,v_order.amount,
      round(v_order.amount*v_affiliate_rate/100.00,2),
      round(v_order.amount*v_dcds_rate/100.00,2),
      upper(v_order.currency),v_affiliate_rate,v_dcds_rate,'pending'
    )
    ON CONFLICT(order_id) DO UPDATE SET
      gross_amount=EXCLUDED.gross_amount,
      affiliate_commission=round(EXCLUDED.gross_amount*existing_commission.commission_rate/100.00,2),
      dcds_share=round(EXCLUDED.gross_amount*existing_commission.dcds_rate/100.00,2),
      currency=EXCLUDED.currency,
      status=CASE WHEN existing_commission.status='paid' THEN 'paid' ELSE 'pending' END,
      updated_at=now();

    UPDATE public.dcds_affiliate_clicks
    SET converted_order_id=v_order.id
    WHERE id=v_click.id AND converted_order_id IS NULL;
  ELSE
    UPDATE public.dcds_affiliate_commissions
    SET status='reversed',updated_at=now()
    WHERE order_id=v_order.id AND status<>'reversed';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.dcds_create_affiliate_commission_from_payment() FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION private.dcds_affiliate_badge_on_commission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  PERFORM private.dcds_sync_affiliate_badges(
    NEW.affiliate_user_id,
    extract(year FROM NEW.created_at AT TIME ZONE 'Africa/Lagos')::integer
  );
  IF TG_OP='UPDATE' AND OLD.affiliate_user_id IS DISTINCT FROM NEW.affiliate_user_id THEN
    PERFORM private.dcds_sync_affiliate_badges(
      OLD.affiliate_user_id,
      extract(year FROM OLD.created_at AT TIME ZONE 'Africa/Lagos')::integer
    );
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.dcds_affiliate_badge_on_commission() FROM PUBLIC,anon,authenticated;

DROP TRIGGER IF EXISTS trg_dcds_affiliate_badges_on_commission ON public.dcds_affiliate_commissions;
CREATE TRIGGER trg_dcds_affiliate_badges_on_commission
AFTER INSERT OR UPDATE OF status ON public.dcds_affiliate_commissions
FOR EACH ROW EXECUTE FUNCTION private.dcds_affiliate_badge_on_commission();

COMMENT ON TABLE public.dcds_affiliate_badges IS
  'Annual badge ladder earned from verified non-reversed DCDS course sales: 5, 10, 20, 35 and 50 sales.';
COMMENT ON TABLE public.dcds_affiliate_annual_awards IS
  'Completed calendar-year Affiliate Stars League championships. One award per season after a seven-day payment/reversal reconciliation period; two annual wins unlock the permanent 50% rate.';
