-- Public-facing administrator identity labels for DCDS Community.
-- This exposes only whether a requested account is an authorised DCDS admin
-- and whether its protected admin_users role is super_admin. It grants no
-- moderation or administrator capabilities.
create or replace function public.dcds_community_admin_badge_roles(p_user_ids uuid[])
returns table(user_id uuid, badge_code text)
language sql
stable
security definer
set search_path = ''
as $function$
  select d.user_id,
         case when a.role = 'super_admin' then 'super_admin' else 'admin' end as badge_code
  from public.dcds_admins d
  left join public.admin_users a on a.user_id = d.user_id
  where auth.uid() is not null
    and d.user_id = any(coalesce(p_user_ids, '{}'::uuid[]));
$function$;

revoke all on function public.dcds_community_admin_badge_roles(uuid[]) from public, anon;
grant execute on function public.dcds_community_admin_badge_roles(uuid[]) to authenticated;
