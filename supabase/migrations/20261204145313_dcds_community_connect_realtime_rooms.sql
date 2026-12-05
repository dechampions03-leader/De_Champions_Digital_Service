-- Publish Community Connect room changes for live close/reopen controls.
-- The related chat, reaction, pin and attachment tables were published by earlier migrations.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname='supabase_realtime' and schemaname='public' and tablename='dcds_community_rooms'
  ) then
    alter publication supabase_realtime add table public.dcds_community_rooms;
  end if;
end;
$$;
