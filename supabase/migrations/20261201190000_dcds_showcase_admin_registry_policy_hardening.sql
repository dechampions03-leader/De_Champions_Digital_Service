-- Keep Creative Showcase administration tied to the server-owned admin registry.
-- Do not depend on the optional is_anonymous JWT claim: older authenticated
-- sessions may omit it. is_dcds_admin() checks auth.uid() against dcds_admins.

DROP POLICY IF EXISTS "DCDS admins view draft showcase items"
  ON public.dcds_showcase_items;
DROP POLICY IF EXISTS "DCDS admins view all showcase items"
  ON public.dcds_showcase_items;

CREATE POLICY "DCDS admins view all showcase items"
  ON public.dcds_showcase_items
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_dcds_admin()));

DROP POLICY IF EXISTS "DCDS admins insert showcase items"
  ON public.dcds_showcase_items;
CREATE POLICY "DCDS admins insert showcase items"
  ON public.dcds_showcase_items
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT public.is_dcds_admin()));

DROP POLICY IF EXISTS "DCDS admins update showcase items"
  ON public.dcds_showcase_items;
CREATE POLICY "DCDS admins update showcase items"
  ON public.dcds_showcase_items
  FOR UPDATE
  TO authenticated
  USING ((SELECT public.is_dcds_admin()))
  WITH CHECK ((SELECT public.is_dcds_admin()));

DROP POLICY IF EXISTS "DCDS admins delete showcase items"
  ON public.dcds_showcase_items;
CREATE POLICY "DCDS admins delete showcase items"
  ON public.dcds_showcase_items
  FOR DELETE
  TO authenticated
  USING ((SELECT public.is_dcds_admin()));
