-- Allow authenticated DCDS administrators to change only the member-posting
-- mode. The existing rooms RLS policy still restricts this operation to admins.
grant update (posting_mode)
on table public.dcds_community_rooms
to authenticated;
