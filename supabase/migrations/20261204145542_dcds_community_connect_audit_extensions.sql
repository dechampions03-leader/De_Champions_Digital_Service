-- Extend the existing DCDS moderation audit vocabulary for Community Connect room controls.
alter table public.dcds_community_moderation_actions
  drop constraint if exists dcds_community_moderation_actions_action_check;
alter table public.dcds_community_moderation_actions
  add constraint dcds_community_moderation_actions_action_check
  check (action in (
    'publish','hide','remove','reject','verify','suspend','restore',
    'resolve_report','dismiss_report','note',
    'admin_post','close_room_posting','reopen_room_posting'
  ));

alter table public.dcds_community_moderation_actions
  drop constraint if exists dcds_community_moderation_actions_object_type_check;
alter table public.dcds_community_moderation_actions
  add constraint dcds_community_moderation_actions_object_type_check
  check (object_type in (
    'message','post','reply','report','credential','membership','access',
    'live_session','age_review','profile','room'
  ));
