-- Restrict Showcase Storage object listing/metadata reads to registered DCDS admins.
-- Public delivery of known objects remains available through the public bucket; this
-- policy prevents authenticated non-admin users from enumerating the bucket.
-- This SELECT policy also supports the admin Storage API cleanup workflow.

DROP POLICY IF EXISTS "DCDS admins list creative showcase media" ON storage.objects;

CREATE POLICY "DCDS admins list creative showcase media"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'dcds-creative-showcase'
    AND (SELECT public.is_dcds_admin())
  );
