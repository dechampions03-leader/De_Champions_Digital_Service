-- The private R2 Worker may confirm a receipt object only for DCDS admins.
-- Grant access to just the receipt_path column, and protect it with an admin-only
-- SELECT policy. Payment review records and all other columns remain unchanged.

grant select (receipt_path)
  on table public.dcds_payment_receipt_reviews
  to authenticated;

drop policy if exists "DCDS admins view payment receipt path"
  on public.dcds_payment_receipt_reviews;

create policy "DCDS admins view payment receipt path"
  on public.dcds_payment_receipt_reviews
  for select
  to authenticated
  using ((select public.is_dcds_admin()));
