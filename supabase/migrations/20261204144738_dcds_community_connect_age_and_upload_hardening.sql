-- Tighten Community Connect policy boundaries.
-- Members may only send voice recordings; image/video/PDF/document uploads stay administrator-only.
-- Every member write remains bound to the active membership and matching approved age cohort.

create or replace function public.dcds_community_can_upload_media(p_room_id uuid, p_media_kind text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare allowed boolean := false;
begin
  if (select auth.uid()) is null then return false; end if;
  if p_media_kind not in ('voice','image','video','document') then return false; end if;
  if (select public.is_dcds_admin()) then
    return exists (select 1 from public.dcds_community_rooms r where r.id=p_room_id and r.is_active);
  end if;
  if p_media_kind <> 'voice' then return false; end if;
  select exists (
    select 1
    from public.dcds_community_rooms r
    join public.dcds_community_access a
      on a.user_id=(select auth.uid()) and a.cohort=r.cohort and a.status='active'
    join public.dcds_community_memberships cm
      on cm.room_id=r.id and cm.user_id=(select auth.uid()) and cm.status='active'
    where r.id=p_room_id and r.is_active and r.posting_mode='members'
      and (select private.dcds_is_verified_ai_user())
      and (select private.dcds_community_has_current_rules())
  ) into allowed;
  return coalesce(allowed,false);
end;
$$;
revoke all on function public.dcds_community_can_upload_media(uuid,text) from public, anon;
grant execute on function public.dcds_community_can_upload_media(uuid,text) to authenticated;

drop policy if exists "Room members and DCDS admins send messages while posting is open" on public.dcds_community_messages;
create policy "Room members and DCDS admins send messages while posting is open"
on public.dcds_community_messages for insert to authenticated
with check (
  author_id=(select auth.uid())
  and (
    (select public.is_dcds_admin())
    or (
      (select private.dcds_is_verified_ai_user())
      and (select private.dcds_community_has_current_rules())
      and exists (
        select 1
        from public.dcds_community_rooms r
        join public.dcds_community_access a
          on a.user_id=(select auth.uid()) and a.cohort=r.cohort and a.status='active'
        join public.dcds_community_memberships cm
          on cm.room_id=r.id and cm.user_id=(select auth.uid()) and cm.status='active'
        where r.id=dcds_community_messages.room_id
          and r.is_active and r.posting_mode='members'
      )
    )
  )
);

-- Keep student-sent messages inside the original age-gated room controls.
comment on function public.dcds_community_can_upload_media(uuid,text) is
  'Checks active DCDS access, same age cohort, current community rules, membership and room posting mode. Non-admin members may upload voice notes only; other media types are administrator-only.';
