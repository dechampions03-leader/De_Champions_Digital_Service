# DCDS Community Connect — Development Readiness

**Snapshot:** 4 December 2026  
**Working branch:** `feature/dcds-community-connect-20261204`  
**Environment:** DCDS Development Supabase and Cloudflare development Worker only  
**Release status:** Not approved for production

## Implemented in the development branch

### Group messaging
- Age-separated group rooms; no student-to-student direct messages or private member-created rooms.
- Text messages, live message refresh, reactions, reports, blocks, message pins and admin-only/read-only room mode.
- Same-room replies to published messages, with a parent-message preview.
- Author-only text editing and soft deletion, limited to 15 minutes; attachments are excluded from those actions.
- Per-room unread message counts and opt-in browser notifications.

### Voice and media
- Browser voice recording and private Cloudflare R2 storage/playback.
- Pause/resume, stop-to-preview, cancel-before-upload and explicit send.
- 15 MiB voice-note limit and playback speed options (0.75×, 1×, 1.25×, 1.5×, 2×).
- Administrator-only image, video and PDF chat attachments; ordinary members may send voice notes.
- Administrator media selection is staged in the composer with a removable preview; selecting a file does not upload it. The message caption and attachment are saved together after the administrator presses Send.
- Admin chat now shows reaction totals and a compact emoji reaction picker. Development adds a protected admin-only RLS exception for reacting to visible messages; a transaction test passed and rolled back with zero leftover test rows.
- The member and administrator chat composers follow the same message-first pattern: attachment controls precede the text field, while voice-note and send controls remain at the far edge. Admin room settings and moderation queues are separate secondary panels.
- Admin voice notes have explicit pause/resume, stop-to-preview, cancel, send and discard controls; stopping a recording does not auto-publish it.
- The trailing composer control switches between microphone (empty field) and Send (when text or an attachment draft is present), so the row keeps one primary action at a time.
- Both member and administrator rooms include recent-message search across sender, text and attachment name; live updates preserve the reader's scroll position unless they were already at the latest message.

### Group calling
- Admin-started group audio and video calls, member join/leave, speaking requests and approvals.
- The room-call actions are now integrated into the selected group header in the member chat and alongside the selected room in the administrator's group-management view; the oversized standalone call card has been removed.
- Audio/video call icons are displayed in the DCDS purple/white palette with a subtle gold accent. Member call-start controls remain disabled; members can join an administrator-started call. The live status and join action stay at the top of the selected room.
- The active meeting stage and speaker controls appear above the message history. The voice-note microphone remains separate beside the message composer.
- Admin approve-all, approve-selected, revoke-selected, mute-all and end-call controls.
- Members remain microphone-muted until approved and must manually unmute. Audio/video start disabled.
- Local microphone/camera status indicators, browser notifications for a call in another room, and per-member recent/missed-call history.
- Call worker and UI are deliberately development-only; production call UI remains disabled.

### Database security
- Reply parent must be visible, belong to the same room, and not be blocked.
- Edit/delete procedures enforce ownership, message age and current access; attached media cannot be edited/deleted by those actions.
- Public RPCs are SECURITY INVOKER wrappers. Privileged implementations live in the private schema.
- Group-call history reads, participant registration, token issuance and speaking requests require active membership in the exact room, not age-cohort access alone.
- Anonymous execution is denied for message edit/delete and call participant/speaking-request RPCs.
- Community chat identity badges are resolved through public.dcds_community_admin_badge_roles(uuid[]), which returns only the protected role label for dcds_admins identities. Development tested the function as the authenticated role: the current superintendent account resolves to super_admin. Privilege checks confirm execution for authenticated and deny it to anon and PUBLIC; the function does not grant moderation or admin privileges.

## Checks completed

- JavaScript syntax checks passed for the inline community page code, the community calling module and the Cloudflare call Worker.
- Authenticated-role SQL transaction test passed for reply creation, text editing and soft deletion.
- That test ran inside a transaction and was rolled back; a follow-up query confirmed zero test messages remain.
- Privilege query confirmed all four public community RPC wrappers are not executable by `anon`, are executable by `authenticated`, and are not SECURITY DEFINER.
- Supabase security lint no longer reports anonymous execution of the two community call SECURITY DEFINER functions.
- Cloudflare development Worker health was verified against the live RealtimeKit API: `ready: true`, `realtimekit_api: authenticated`, `environment: development`. The probe uses a read-only one-item meetings-list request and creates no meeting.
- Cloudflare confirms the Worker has `REALTIMEKIT_API_TOKEN_SECRET` as a `secret_text` binding; the earlier duplicate plain-text token variable has been removed.
- The development Pages origin was used in a real browser test of the Worker `/health` endpoint after tightening the CORS allowlist. The fetch returned HTTP 200 with `ready: true`, `realtimekit_api: authenticated`, and `environment: development`.
- The DCDS Community Admin page had a layout bug: the visible-call-stage CSS rule `display:flex` overrode the HTML `hidden` attribute, so the idle RealtimeKit meeting surface rendered as a dark screen with a spinner before any call started. A page-level `[hidden] { display:none !important; }` rule now covers the canonical and direct Development admin pages. Browser DOM verification confirms the call stage and hidden call-control groups have zero layout size and `display:none` before a call is started.
- A headless browser smoke test loaded the Development direct admin route with HTTP 200, no JavaScript errors and no failed requests; authentication was not available in that isolated browser session, so the authenticated mobile render still requires the administrator's retest.
- Development call-worker CORS now allows the DCDS Development Pages project and its unique deployment subdomains, without broadening the rule to unrelated Pages projects.
- Development preflight found six active cohort rooms, one authorised admin, zero active community-access records, zero active room memberships, and zero call records before interactive testing. One age-review request is pending; it must be processed using the normal independent review workflow.
- No production project, production Worker, branch merge or live rollout was changed.

## Messenger UX reference audit

Design review used documented patterns from WhatsApp Groups, Telegram Groups, Microsoft Teams Chat, Apple Human Interface Guidelines and the MUI Chat Composer. DCDS adopts a message-first room layout, visible sender identity, quoted replies, pinned-message actions, grouped reactions, attachment previews in the composer, a predictable send action and distinct voice-note controls. DCDS does not adopt public/open group discovery, external member tags, online presence, read receipts or member-to-member direct messages because those do not fit the current safeguarding model.
## Latest messenger UX changes

The Development branch now puts the actual room conversation first in the administrator chat workspace. Messages render as left/right bubbles with date dividers, sender profile photos, protected administrator identities, reply context, reactions, attachment cards, message pins and moderation actions. The administrator composer stages media for a removable preview and uploads only after Send; a caption can be sent with the file. The member and administrator composers share the same compact layout, with attach/camera at the leading edge and a single trailing action that switches from microphone to Send when there is a draft.

Both member and administrator rooms now have recent-message search (sender, text and attachment filename) and preserve scroll position while live updates arrive. Search is scoped to the currently selected room and searches the latest 100 loaded messages.

Both administrator identity badges use DCDS purple and gold. DCDS ADMIN uses purple with gold trim; SUPERINTENDENT ADMIN uses a deeper purple shield with brighter gold detail.

The last verified composer UI deployment completed successfully. The latest search/scroll UX commits are awaiting their Pages deployment result. No authenticated mobile screenshot or live send/receive test was completed in this turn; those still require the administrator's Development session and a second approved member account.

## Required before a release can be considered

1. Configure the private Worker secret `REALTIMEKIT_API_TOKEN_SECRET` on `dcds-dev-community-calls`. Never commit it to GitHub, Wrangler vars, Supabase or browser code. Use the Cloudflare Worker secret interface or run `npx wrangler secret put REALTIMEKIT_API_TOKEN_SECRET --config wrangler.jsonc` from `workers/community-calls`.
2. Confirm the Worker health endpoint reports `ready: true` and `realtimekit_api: authenticated`. The endpoint performs a read-only RealtimeKit meetings-list request with one-item pagination to verify token authentication and app access; it does not create a meeting.
3. Create/approve a non-admin development test account and active membership in the same age cohort as the test administrator. There are currently no development call records or participant records, and no active community member memberships to run a genuine two-account call test.
4. Verify recent call history reflects only the signed-in member's own participation and labels calls they did not join as missed. Run the two-account call tests in `workers/community-calls/README.md`: audio/video join, initial mute/camera-off state, speaking request, approve/revoke, late join, temporary mute, require-approval, leave/end, reconnection and age-cohort boundary checks.
5. Test voice recording and media playback on current Android browsers and an additional desktop browser, including microphone permission denial, pause/resume, cancel, preview, upload failure, playback speed and app/page navigation.
6. Test browser alert opt-in and message/call alerts. These are browser notifications while the page/PWA is running; they are not push notifications and are not guaranteed after the browser/app is fully closed.
7. Complete the launch gates in `docs/dcds-student-community-safety-and-moderation.md`: age/guardian review, teen moderation, cross-cohort denial, storage privacy, reports/blocks, admin live-session rules, deletion/retention, moderation staffing, incident response and legal/privacy review.
8. Review existing same-named/duplicate development migration files and confirm the exact ordered migration set before any production database plan.
9. Run final real-device tests and review Supabase security/performance/health findings. Existing project-wide warnings outside this feature set still need owner review.

## Deliberately not included

- Student-to-student direct messages or one-to-one calls.
- Call recording, livestreaming or screen sharing.
- Online presence, typing indicators or read receipts.

These exclusions preserve the current DCDS community safeguarding and privacy model, especially for teen rooms.

**Do not merge this branch or enable production calling while any required gate above is open.**
