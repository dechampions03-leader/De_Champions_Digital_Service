-- Restore Deyriva's protected Superintendent Admin role and owner-identity checks.
-- Idempotent. Uses the existing admin membership plus protected super_admin role.

create or replace function public.is_dcds_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
      from public.admin_users as a
      join public.dcds_admins as d on d.user_id = a.user_id
     where a.user_id = (select auth.uid())
       and a.role = 'super_admin'
  );
$function$;

comment on function public.is_dcds_super_admin() is
  'Returns true only for the authenticated user who has both DCDS admin membership and the super_admin role. Used for verified DCDS root-admin recognition in Deyriva.';

revoke all on function public.is_dcds_super_admin() from public;
revoke all on function public.is_dcds_super_admin() from anon;
grant execute on function public.is_dcds_super_admin() to authenticated;

create table if not exists public.dcds_verified_owner_identities (
  user_id uuid primary key references auth.users(id) on delete cascade,
  owner_name text not null,
  owner_alias text not null,
  founder_title text not null,
  platform_title text not null,
  organisation text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.dcds_verified_owner_identities enable row level security;
revoke all on table public.dcds_verified_owner_identities from public;
revoke all on table public.dcds_verified_owner_identities from anon;
revoke all on table public.dcds_verified_owner_identities from authenticated;
grant all on table public.dcds_verified_owner_identities to service_role;

comment on table public.dcds_verified_owner_identities is
  'Private mapping of specifically designated DCDS owner accounts to approved founder identities. Never readable by anon or authenticated clients.';

-- Seed only if exactly one protected super_admin has a confirmed email.
-- Multiple protected super_admin accounts fail closed and do not get owner identity.
insert into public.dcds_verified_owner_identities (
  user_id, owner_name, owner_alias, founder_title, platform_title, organisation, is_active
)
select a.user_id,
       'Jeremiah Chuks Godspower',
       'De Champions',
       'Founder & CEO',
       'Superintendent Admin',
       'De Champions Digital Services',
       true
  from public.admin_users a
  join public.dcds_admins d on d.user_id = a.user_id
  join auth.users u on u.id = a.user_id
 where a.role = 'super_admin'
   and u.email is not null
   and u.email_confirmed_at is not null
   and (
     select count(*)
       from public.admin_users all_admins
      where all_admins.role = 'super_admin'
   ) = 1
on conflict (user_id) do nothing;

create or replace function public.dcds_get_verified_superintendent_identity()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_email_confirmed boolean := false;
  v_owner public.dcds_verified_owner_identities%rowtype;
begin
  if v_user_id is null or not coalesce(public.is_dcds_super_admin(), false) then
    return jsonb_build_object(
      'identity_verified', false,
      'email_verified', false,
      'administrator_membership_verified', false,
      'protected_role_verified', false,
      'designated_owner_mapping_verified', false
    );
  end if;

  select (u.email is not null and u.email_confirmed_at is not null)
    into v_email_confirmed
    from auth.users u
   where u.id = v_user_id;

  if not coalesce(v_email_confirmed, false) then
    return jsonb_build_object(
      'identity_verified', false,
      'email_verified', false,
      'administrator_membership_verified', true,
      'protected_role_verified', true,
      'designated_owner_mapping_verified', false
    );
  end if;

  select oi.*
    into v_owner
    from public.dcds_verified_owner_identities oi
   where oi.user_id = v_user_id
     and oi.is_active = true;

  if not found then
    return jsonb_build_object(
      'identity_verified', false,
      'email_verified', true,
      'administrator_membership_verified', true,
      'protected_role_verified', true,
      'designated_owner_mapping_verified', false
    );
  end if;

  return jsonb_build_object(
    'identity_verified', true,
    'email_verified', true,
    'administrator_membership_verified', true,
    'protected_role_verified', true,
    'designated_owner_mapping_verified', true,
    'owner_name', v_owner.owner_name,
    'owner_alias', v_owner.owner_alias,
    'founder_title', v_owner.founder_title,
    'platform_title', v_owner.platform_title,
    'organisation', v_owner.organisation
  );
end;
$function$;

revoke all on function public.dcds_get_verified_superintendent_identity() from public;
revoke all on function public.dcds_get_verified_superintendent_identity() from anon;
grant execute on function public.dcds_get_verified_superintendent_identity() to authenticated;

comment on function public.dcds_get_verified_superintendent_identity() is
  'Returns Founder & CEO identity only to the authenticated account with confirmed email, DCDS admin membership, super_admin role and an active private designated-owner identity. Does not disclose the account email or grant privileges.';
