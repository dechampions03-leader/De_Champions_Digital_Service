-- Realtime updates for Community Connect reactions, pins and message attachment metadata.
-- Messages were already published by the original community realtime migration.
do $$
declare t text;
begin
  foreach t in array array[
    'dcds_community_message_reactions',
    'dcds_community_message_pins',
    'dcds_community_message_attachments'
  ]
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname='supabase_realtime' and schemaname='public' and tablename=t
    ) then
      execute format('alter publication supabase_realtime add table public.%I',t);
    end if;
  end loop;
end;
$$;
