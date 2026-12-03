-- DCDS-DEVELOPMENT ONLY. Never include this bootstrap in the standard migration path.
-- In this Development project there was exactly one confirmed dcds_admins member
-- and no admin_users role rows. This creates the protected role for that sole member.
-- Fail closed if the expected one-member/verified-email state is no longer true.

do $bootstrap$
declare
  v_admin_count integer;
  v_verified_count integer;
begin
  select count(*) into v_admin_count from public.dcds_admins;
  select count(*) into v_verified_count
    from public.dcds_admins d
    join auth.users u on u.id = d.user_id
   where u.email is not null and u.email_confirmed_at is not null;

  if v_admin_count <> 1 or v_verified_count <> 1 then
    raise exception 'Development administrator bootstrap stopped: expected exactly one confirmed DCDS admin member.';
  end if;

  if exists (select 1 from public.admin_users) then
    raise exception 'Development administrator bootstrap stopped: admin_users already contains role records.';
  end if;

  insert into public.admin_users (user_id, role)
  select d.user_id, 'super_admin'
    from public.dcds_admins d
    join auth.users u on u.id = d.user_id
   where u.email is not null and u.email_confirmed_at is not null;

  if not exists (
    select 1 from public.admin_users a
    join public.dcds_admins d on d.user_id = a.user_id
    where a.role = 'super_admin'
  ) then
    raise exception 'Development administrator bootstrap failed to create the protected role row.';
  end if;
end
$bootstrap$;
