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
      coalesce(s.verified_sales,0)::integer AS verified_sales,
      coalesce(s.unique_learners,0)::integer AS unique_learners,
      coalesce(s.total_ngn_sales,0)::numeric(14,2) AS total_ngn_sales,
      row_number() OVER(ORDER BY coalesce(s.verified_sales,0) DESC,
        coalesce(s.total_ngn_sales,0) DESC,s.first_sale_at ASC NULLS LAST,p.affiliate_code ASC)::integer AS rank
    FROM public.dcds_affiliate_profiles p
    LEFT JOIN season_sales s ON s.affiliate_user_id=p.user_id
    WHERE p.leaderboard_visible=true
      AND p.membership_status IN ('active','expired')
      AND NOT private.dcds_is_designated_superintendent(p.user_id)
      AND coalesce(s.verified_sales,0)>0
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
      p.commission_rate,
      coalesce(s.verified_sales,0)::integer AS verified_sales,
      coalesce(s.unique_learners,0)::integer AS unique_learners,
      row_number() OVER(ORDER BY coalesce(s.verified_sales,0) DESC,
        coalesce(s.total_ngn_sales,0) DESC,s.first_sale_at ASC NULLS LAST,p.affiliate_code ASC)::integer AS rank
    FROM public.dcds_affiliate_profiles p
    LEFT JOIN season_sales s ON s.affiliate_user_id=p.user_id
    WHERE p.leaderboard_visible=true
      AND p.membership_status IN ('active','expired')
      AND NOT private.dcds_is_designated_superintendent(p.user_id)
      AND coalesce(s.verified_sales,0)>0
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'rank',rank,'display_name',display_name,'verified_sales',verified_sales,
    'unique_learners',unique_learners,'commission_rate',commission_rate
  ) ORDER BY rank),'[]'::jsonb)
  INTO v_leaderboard
  FROM ranked;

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
    'next_commission_rate',CASE WHEN v_profile.commission_rate>=50 THEN 50 WHEN v_win_count>=1 THEN 50 ELSE 45 END,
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
