-- Publish only the aggregate milestone event table for live celebration refreshes.
do $block$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname='supabase_realtime')
     and not exists (
       select 1 from pg_catalog.pg_publication_tables
       where pubname='supabase_realtime'
         and schemaname='public'
         and tablename='dcds_member_milestone_events'
     ) then
    execute 'alter publication supabase_realtime add table public.dcds_member_milestone_events';
  end if;
end;
$block$;
