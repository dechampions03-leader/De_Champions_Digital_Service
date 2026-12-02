-- Publish only the single aggregate Community Pulse row for near-real-time UI updates.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'dcds_community_pulse_metrics'
    ) then
      execute 'alter publication supabase_realtime add table public.dcds_community_pulse_metrics';
    end if;
  else
    execute 'create publication supabase_realtime for table public.dcds_community_pulse_metrics';
  end if;
end
$$;
