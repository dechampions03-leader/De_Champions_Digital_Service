-- Repair legacy profile handles and provide tightly scoped milestone administration.

-- Existing profiles created before usernames were required must have a stable
-- routeable handle. Reserve the CEO's previously selected handle, then assign
-- deterministic non-identifying handles to any other legacy NULL rows.
update public.dcds_community_profiles
set username='jeremiahdcds',
    updated_at=now()
where username is null
  and lower(display_name) in ('de champions | founder & ceo','de champions founder & ceo')
  and not exists (
    select 1 from public.dcds_community_profiles existing
    where lower(existing.username)='jeremiahdcds'
  );

update public.dcds_community_profiles p
set username='member_'||substr(replace(p.user_id::text,'-',''),1,12),
    updated_at=now()
where p.username is null;

create unique index if not exists dcds_community_profiles_username_ci_uidx
  on public.dcds_community_profiles (lower(username));

alter table public.dcds_community_profiles
  alter column username set not null;

-- Only authorised DCDS administrators can create or edit milestone levels.
grant insert,update on table public.dcds_member_milestone_catalog to authenticated;
revoke delete,truncate,references,trigger on table public.dcds_member_milestone_catalog from authenticated,anon;

drop policy if exists "DCDS admins manage milestone catalog"
  on public.dcds_member_milestone_catalog;
create policy "DCDS admins manage milestone catalog"
  on public.dcds_member_milestone_catalog
  for all to authenticated
  using ((select public.is_dcds_admin()))
  with check ((select public.is_dcds_admin()));

comment on index public.dcds_community_profiles_username_ci_uidx is
  'Enforces case-insensitive unique DCDS profile handles.';
