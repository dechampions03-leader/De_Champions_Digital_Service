-- Restrict the SECURITY DEFINER click-attribution RPC to server-side use only.
-- Public visitors submit links through dcds-affiliate-track-click instead.
REVOKE ALL ON FUNCTION public.dcds_affiliate_track_click(text, text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dcds_affiliate_track_click(text, text, uuid)
  TO service_role;
