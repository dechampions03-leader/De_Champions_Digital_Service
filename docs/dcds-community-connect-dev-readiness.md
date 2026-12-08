# DCDS Community Connect — Development Readiness

**Snapshot:** 8 December 2026  
**Working branch:** `feature/community-call-controls-auto-mic-20261208` (PR #347)  
**Environment:** Existing Production Community Connect routes and homepage shortcut are live from merged PR #297; Production Supabase, private media Worker and separate RealtimeKit calls Worker are already provisioned.  
**Release status:** This change is an incremental UI/UX update to the existing access-gated adult pilot, not a new community launch. Production currently has 32 active rooms, 28 active room-membership rows across five users (one administrator and four non-admin members), five active community-access records and six verified adult age requests. All active memberships are in the `adult_18_plus` cohort; there are no active teen memberships. Production contains 21 ended adult audio-call records; nine have at least two distinct participants (maximum three), with 30 speaker-approved participant records and two explicit speaker-request records. These are database activity counts, not proof that every audio/video, reconnect or device-control test has passed. PR #347 changes no database schema, RLS policy, Worker secret, member approval, or cohort assignment. It preserves existing access gates and does not open teen access or a broader public rollout.

## Production rollout — 5 December 2026

The following additive Production changes have been made while preserving existing DCDS functionality and records:

- Applied 19 unique Community Connect migrations to the Production Supabase project. Two byte-identical duplicate source migrations were skipped and then removed from this feature branch; the corresponding SQL was applied once per logical change.
- Verified the five new Production tables for group-call sessions, call participants, private message attachments, message pins and message reactions. RLS is enabled on all five and each has explicit policies for the `authenticated` role.
- Published the rooms, messages, call, participant, attachment, pin and reaction tables to Supabase Realtime.
- Verified that the public edit/delete/send-media/call RPC wrappers use SECURITY INVOKER and are not executable by `anon`. The public administrator-badge RPC was hardened to a SECURITY INVOKER wrapper over a private helper; the helper is not executable by `anon`.
- Updated the existing Production `dcds-public-media` Worker in place to support the private group-chat media key, room/media headers, upload permission check, content-signature validation and R2 metadata. The existing Worker bindings and existing Showcase, prompt-library, admin-upload and private-media routes were retained. Cloudflare confirmed a successful 100% Worker deployment to version `22f0c524-85f3-4634-a777-2b27db4e1d84`.
- Created a separate `dcds-community-calls` Worker with Production Supabase bindings and production-only CORS origins. On 5 December 2026, the `REALTIMEKIT_API_TOKEN_SECRET` was added as a Cloudflare `secret_text` binding in the Production environment, and Cloudflare confirmed the secret-bearing version `794ecabd-1703-4c09-9618-1af4a49980df` is deployed to 100% of traffic. The secret value is not exposed in this repository. The account-level `workers.dev` subdomain is `dechampions03`; the Worker route is enabled and preview URLs have been disabled. The first attempts used an incorrect base hostname and returned `DNS_PROBE_FINISHED_NXDOMAIN`; the Worker-specific `/health` URL then resolved and returned `ready: true`, `realtimekit_api: authenticated`, `environment: production` in the administrator's Android browser. The Development call Worker was not repointed or overwritten.
- Production row counts after the 5 December schema rollout were 32 rooms, 1 existing message, 16 membership rows, 1 access row and 11 moderation actions. On 8 December, a read-only Production recheck found 32 active rooms, 28 active membership rows across five users (one admin, four non-admin adults), five active access rows, six verified adult age requests, 21 ended adult audio calls and 35 call-participant records. Nine of those calls had two or more distinct participants; 30 participant records show speaker approval and two show an explicit speaker request.

- The seven GitHub Actions checks associated with PR #297 completed successfully on 5 December 2026: DCDS signup OTP/referral, privacy/account deletion, GitHub Pages AI sync, Community UI, international payout lifecycle, Phase 1 validation and read-only Production schema export. These automated checks do not replace the manual Production health, authenticated two-account and safeguarding tests below.
- Production now has four distinct active non-admin members, all in the adult cohort, alongside one administrator. The current restricted pilot therefore supports real administrator/member testing. No teen memberships are active.
- PR #297 was merged on 5 December 2026. The student/admin Community Connect routes and homepage shortcut are already on the live GitHub Pages site. The shortcut opens `student-community.html?tab=chat`; the route continues to require sign-in, independently reviewed age/access approval, active room membership and community-rules acceptance.
- PR #347 is an incremental update to those existing pages: the four-control call bar, menu-contained reactions/camera/Raise Hand, explicit hand-raise auto-mic after confirmed `ON_STAGE`, direct-approval-muted behavior, participant muted badges, up-to-250% browser software boost, native Android call-volume routing, and responsive Community & Safety page refinements.
- The new wallpaper adds subtle DCDS seals plus open-book, graduation-cap, learning-screen, pencil, marketing-megaphone and growth-chart motifs to both chat and call backgrounds.

The rollout did not delete existing community rows, disable the existing LMS, payments, affiliate, Deyriva or other platform features, replace the Production Supabase project, or change the Development call Worker. The Production media Worker was updated in place with its previous bindings and routes retained.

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
- Members start microphone-muted. A member who explicitly taps Raise hand consents to automatic microphone activation after an administrator approves the request and RealtimeKit confirms `ON_STAGE`; direct approvals without a hand raise remain muted. Device/browser microphone permission is still required. Audio/video start disabled by default.
- The live-call toolbar is a four-control row (Menu, Speaker, Microphone, Leave/End); reactions, camera and Raise Hand are inside Menu. Participant avatars show a muted-microphone badge.
- Local microphone/camera status indicators, browser notifications for a call in another room, and per-member recent/missed-call history.
- Call worker and UI are deliberately development-only; production call UI remains disabled.

### Database security
- Reply parent must be visible, belong to the same room, and not be blocked.
- Edit/delete procedures enforce ownership, message age and current access; attached media cannot be edited/deleted by those actions.
- Public RPCs are SECURITY INVOKER wrappers. Privileged implementations live in the private schema.
- Group-call history reads, participant registration, token issuance and speaking requests require active membership in the exact room, not age-cohort access alone.
- Anonymous execution is denied for message edit/delete and call participant/speaking-request RPCs.
- Community chat identity badges are resolved through public.dcds_community_admin_badge_roles(uuid[]), which returns only the protected role label for dcds_admins identities. The public function is a SECURITY INVOKER wrapper; its private helper is executable by authenticated users only and not by anon. It does not grant moderation or administrator privileges.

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
- Production Supabase schema migrations and the existing Production media Worker were updated on 5 December 2026 as described above. The separate Production calls Worker now has its private RealtimeKit secret configured, and the Production `/health` endpoint was successfully verified as `ready: true` and `realtimekit_api: authenticated`. The new community UI and homepage shortcut have not been merged to `main`, and production call controls remain gated pending two-account tests. No existing Production user rows were removed.

## Messenger UX reference audit

Design review used documented patterns from WhatsApp Groups, Telegram Groups, Microsoft Teams Chat, Apple Human Interface Guidelines and the MUI Chat Composer. DCDS adopts a message-first room layout, visible sender identity, quoted replies, pinned-message actions, grouped reactions, attachment previews in the composer, a predictable send action and distinct voice-note controls. DCDS does not adopt public/open group discovery, external member tags, online presence, read receipts or member-to-member direct messages because those do not fit the current safeguarding model.
## Latest messenger UX changes

The Development branch now puts the actual room conversation first in the administrator chat workspace. Messages render as left/right bubbles with date dividers, sender profile photos, protected administrator identities, reply context, reactions, attachment cards, message pins and moderation actions. The administrator composer stages media for a removable preview and uploads only after Send; a caption can be sent with the file. The member and administrator composers share the same compact layout, with attach/camera at the leading edge and a single trailing action that switches from microphone to Send when there is a draft.

Both member and administrator rooms now have recent-message search (sender, text and attachment filename) and preserve scroll position while live updates arrive. Search is scoped to the currently selected room and searches the latest 100 loaded messages.

Both administrator identity badges use DCDS purple and gold. DCDS ADMIN uses purple with gold trim; SUPERINTENDENT ADMIN uses a deeper purple shield with brighter gold detail.

The latest Development preview containing the updated group header, longer conversation panel and in-room recent-message search deployed successfully. No authenticated Android student screenshot or real member-to-admin send/receive test has yet been completed. Those checks still require an administrator session and a second approved member account.

## Remaining gates before a broader public or teen rollout

1. **COMPLETE — 5 December 2026.** The private `REALTIMEKIT_API_TOKEN_SECRET` is configured as a Cloudflare **Secret** binding on the separate `dcds-community-calls` Production Worker. Do not commit it to GitHub, place it in plain-text Worker variables, Supabase or browser code, or paste it into ChatGPT. The Worker-level `workers.dev` route is enabled, preview URLs are disabled, and its Production `/health` endpoint has returned `ready: true` and `realtimekit_api: authenticated`.
2. **COMPLETE — 5 December 2026.** The Production call Worker `/health` endpoint returned `ready: true`, `realtimekit_api: authenticated` and `environment: production` in the administrator's Android browser. The endpoint uses a read-only one-item RealtimeKit meetings-list request; it does not create a meeting.
3. **COMPLETE for the current adult pilot — 8 December 2026.** Production has four active non-admin members, all in the adult cohort, with five active community-access records. No teen membership is active. Do not create a fake student or bypass age/guardian review to increase this count.
4. Production records show nine ended adult audio calls with at least two distinct participants and approved-speaker activity. After PR #347 is deployed, complete a focused current-client device smoke test for audio join, microphone/camera initially off, explicit Raise Hand consent, admin approve/revoke, automatic microphone activation only after confirmed `ON_STAGE`, direct approval remaining muted, physical Android volume keys, speaker boost, leave/end and reconnect. Video, teen-cohort and cross-cohort tests remain outstanding; do not expand teen access until those tests and the safeguarding gates pass.
5. Test Production group messages, reactions, replies, pins, moderation, per-room search and live updates using one administrator and one approved non-admin account. Confirm the selected room's message history and membership permissions remain scoped to the correct cohort.
6. Test voice recording, private R2 upload/playback and administrator image/video/PDF attachments on Android and desktop browsers, including microphone denial, pause/resume, stop/preview, cancel, discard, explicit send, upload failure, playback speed and navigation away/back. Verify member image/video/PDF upload remains blocked where policy requires admin-only media.
7. Test the Production call/media Worker origins and private file authorization from the live GitHub Pages origin. The Cloudflare deployment API confirmed the Worker version and settings; an authenticated real-browser upload/read test is still outstanding.
8. Complete the launch gates in `docs/dcds-student-community-safety-and-moderation.md`: age/guardian review, teen moderation, cross-cohort denial, storage privacy, reports/blocks, admin live-session rules, deletion/retention, moderation staffing, incident response and legal/privacy review.
9. A read-only Production Supabase issue scan on 8 December 2026 reported no critical findings but did report warning-level findings, including anonymous-sign-in/RLS policy warnings, leaked-password protection being disabled, and existing security/performance advisor findings. Review the community-table warnings specifically and prove that anonymous sessions cannot read or write community data before any broader public/teen rollout.
10. Merge PR #347 as a constrained update to the existing adult pilot only after all required GitHub checks pass. Verify the Production Pages deployment and confirm that the call/chat age, access, room-membership and cohort restrictions are unchanged. Keep the broader public and teen rollout blocked until every remaining gate in this document and `docs/dcds-student-community-safety-and-moderation.md` is completed.

## Deliberately not included

- Student-to-student direct messages or one-to-one calls.
- Call recording, livestreaming or screen sharing.
- Online presence, typing indicators or read receipts.

These exclusions preserve the current DCDS community safeguarding and privacy model, especially for teen rooms.

**This PR may update the existing restricted adult pilot only; do not widen access, enable teen membership or describe the broader community as publicly launched while any safeguarding gate remains open.**
