-- Keep private DCDS profiles private in message-read details.
-- Delivery/read state remains visible to the message author; profile identity is shown only
-- where the member has opted into same-cohort/public profile visibility.
create or replace function public.dcds_community_message_receipt_details(p_message_id uuid)
returns table (
  user_id uuid,
  display_name text,
  avatar_path text,
  delivery_state text,
  delivered_at timestamptz,
  read_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_user uuid := (select auth.uid());
  v_room uuid;
  v_author uuid;
  v_cohort text;
begin
  if v_user is null then
    raise exception 'Sign in to view message information.' using errcode = '42501';
  end if;

  select m.room_id,m.author_id,r.cohort
    into v_room,v_author,v_cohort
  from public.dcds_community_messages m
  join public.dcds_community_rooms r on r.id = m.room_id
  where m.id = p_message_id and m.status = 'visible';
  if v_room is null then
    raise exception 'This message is no longer available.' using errcode = 'P0002';
  end if;
  if v_author <> v_user and not (select public.is_dcds_admin()) then
    raise exception 'Only the message author or an authorised administrator can view message information.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.dcds_community_access a
    where a.user_id = v_user and a.cohort = v_cohort and a.status = 'active'
  ) then
    raise exception 'Approved access to this age cohort is required.' using errcode = '42501';
  end if;
  if not (select public.is_dcds_admin()) and not (select private.dcds_community_has_current_rules()) then
    raise exception 'Accept the current Community Rules before viewing message information.' using errcode = '42501';
  end if;

  return query
  select cm.user_id,
         case
           when profile.visibility in ('public','cohort')
             and (select private.dcds_profile_verified_age_cohort(profile.user_id)) = v_cohort
             then coalesce(nullif(profile.display_name,''),'DCDS member')
           else 'DCDS member'
         end::text,
         case
           when profile.visibility in ('public','cohort')
             and (select private.dcds_profile_verified_age_cohort(profile.user_id)) = v_cohort
             then profile.avatar_path
           else null
         end,
         case
           when receipt.read_at is not null then 'read'
           when receipt.delivered_at is not null then 'delivered'
           else 'sent'
         end::text,
         receipt.delivered_at,
         receipt.read_at
  from public.dcds_community_memberships cm
  join public.dcds_community_access access_row
    on access_row.user_id = cm.user_id
   and access_row.cohort = v_cohort
   and access_row.status = 'active'
  left join public.dcds_community_profiles profile on profile.user_id = cm.user_id
  left join public.dcds_community_message_receipts receipt
    on receipt.message_id = p_message_id and receipt.user_id = cm.user_id
  where cm.room_id = v_room
    and cm.status = 'active'
    and cm.user_id <> v_author
    and not exists (
      select 1 from public.dcds_community_blocks b
      where (b.blocker_user_id = cm.user_id and b.blocked_user_id = v_author)
         or (b.blocker_user_id = v_author and b.blocked_user_id = cm.user_id)
    )
  order by case when receipt.read_at is not null then 0 when receipt.delivered_at is not null then 1 else 2 end,
           lower(coalesce(profile.display_name,'DCDS member'));
end;
$function$;
revoke all on function public.dcds_community_message_receipt_details(uuid) from public, anon;
grant execute on function public.dcds_community_message_receipt_details(uuid) to authenticated;
