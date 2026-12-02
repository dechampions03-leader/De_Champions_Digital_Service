-- Record approval of a public age-restricted profile as a verification event.
create or replace function private.dcds_community_audit_status_change()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  old_json jsonb := to_jsonb(old);
  new_json jsonb := to_jsonb(new);
  table_name text := tg_table_name;
  v_action text;
  v_object_type text;
  v_object_id uuid;
  v_target_user_id uuid;
  v_old_status text;
  v_new_status text;
begin
  if not (select public.is_dcds_admin()) then
    return new;
  end if;

  v_old_status := coalesce(old_json ->> 'status',old_json ->> 'verification_status',old_json ->> 'visibility');
  v_new_status := coalesce(new_json ->> 'status',new_json ->> 'verification_status',new_json ->> 'visibility');
  if v_old_status is not distinct from v_new_status then return new; end if;

  v_object_id := nullif(new_json ->> 'id','')::uuid;
  v_target_user_id := coalesce(
    nullif(new_json ->> 'student_user_id','')::uuid,
    nullif(new_json ->> 'author_id','')::uuid,
    nullif(new_json ->> 'user_id','')::uuid,
    nullif(new_json ->> 'reporter_user_id','')::uuid
  );

  if table_name = 'dcds_community_messages' then
    v_object_type := 'message';
    v_action := case v_new_status when 'visible' then 'publish' when 'hidden' then 'hide' when 'removed' then 'remove' else 'note' end;
  elsif table_name = 'dcds_community_posts' then
    v_object_type := 'post';
    v_action := case v_new_status when 'approved' then 'publish' when 'hidden' then 'hide' when 'rejected' then 'reject' else 'note' end;
  elsif table_name = 'dcds_community_post_replies' then
    v_object_type := 'reply';
    v_action := case v_new_status when 'visible' then 'publish' when 'hidden' then 'hide' when 'removed' then 'remove' else 'note' end;
  elsif table_name in ('dcds_community_access_requests','dcds_community_access') then
    v_object_type := 'access';
    v_action := case v_new_status when 'approved' then 'restore' when 'active' then 'restore' when 'suspended' then 'suspend' when 'rejected' then 'reject' else 'note' end;
  elsif table_name = 'dcds_community_credentials' then
    v_object_type := 'credential';
    v_action := case v_new_status when 'verified' then 'verify' when 'rejected' then 'reject' else 'note' end;
  elsif table_name = 'dcds_community_reports' then
    v_object_type := 'report';
    v_action := case v_new_status when 'resolved' then 'resolve_report' when 'dismissed' then 'dismiss_report' else 'note' end;
  elsif table_name = 'dcds_community_memberships' then
    v_object_type := 'membership';
    v_action := case v_new_status when 'suspended' then 'suspend' when 'active' then 'restore' else 'note' end;
  elsif table_name = 'dcds_community_live_sessions' then
    v_object_type := 'live_session';
    v_action := case v_new_status when 'cancelled' then 'remove' when 'completed' then 'note' else 'note' end;
  elsif table_name = 'dcds_community_age_requests' then
    v_object_type := 'age_review';
    v_action := case v_new_status when 'verified' then 'verify' when 'rejected' then 'reject' else 'note' end;
  elsif table_name = 'dcds_community_guardian_consents' then
    v_object_type := 'age_review';
    v_action := case v_new_status when 'verified' then 'verify' when 'rejected' then 'reject' else 'note' end;
  elsif table_name = 'dcds_community_profiles' then
    v_object_type := 'profile';
    v_action := case when v_new_status in ('cohort','public') then 'verify' when v_new_status = 'private' then 'hide' else 'note' end;
  else
    return new;
  end if;

  insert into public.dcds_community_moderation_actions(
    moderator_user_id,target_user_id,object_type,object_id,action,note
  )
  values (
    (select auth.uid()),v_target_user_id,v_object_type,v_object_id,v_action,
    'Status changed from ' || coalesce(v_old_status,'unknown') || ' to ' || coalesce(v_new_status,'unknown')
  );
  return new;
end;
$function$;

revoke all on function private.dcds_community_audit_status_change() from public,anon,authenticated;
