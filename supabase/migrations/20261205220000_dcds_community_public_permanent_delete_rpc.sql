-- Expose the authenticated permanent-delete operation through the public
-- PostgREST RPC schema. The underlying private function enforces ownership,
-- active membership, and administrator-only attachment cleanup.
create or replace function public.dcds_community_permanently_delete_message(p_message_id uuid)
returns uuid
language sql
security definer
set search_path = ''
as $$
  select private.dcds_community_permanently_delete_message(p_message_id);
$$;

revoke all on function public.dcds_community_permanently_delete_message(uuid) from public, anon;
grant execute on function public.dcds_community_permanently_delete_message(uuid) to authenticated;
