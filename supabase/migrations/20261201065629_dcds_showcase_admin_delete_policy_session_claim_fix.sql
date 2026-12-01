-- DCDS Showcase media cleanup remains admin-only. The admin registry is the
-- authorization source of truth; don't depend on the optional is_anonymous JWT
-- claim being present on older authenticated sessions.
drop policy if exists "DCDS admins delete creative showcase media" on storage.objects;

create policy "DCDS admins delete creative showcase media"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'dcds-creative-showcase'
    and (select public.is_dcds_admin())
  );
