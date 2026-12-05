-- Public PostgREST entry point for administrator-authorised permanent community message deletion.
-- The private SECURITY DEFINER function performs ownership, membership, and attachment checks.
create or replace function public.dcds_community_permanently_delete_message(p_message_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  return private.dcds_community_permanently_delete_message(p_message_id);
end;
$$;

revoke all on function public.dcds_community_permanently_delete_message(uuid) from public, anon;
grant execute on function public.dcds_community_permanently_delete_message(uuid) to authenticated;
