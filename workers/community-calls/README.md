# DCDS Community Calls (Development)

This Worker connects audio-only and video group calls to the existing DCDS Community Lounge. It authenticates the Supabase user and verifies DCDS admin status, active room access, active membership in the exact room, current community-rules acceptance, and the room's adult/youth cohort before issuing a short-lived RealtimeKit participant token.

## Development-only deployment

The Worker is named `dcds-dev-community-calls`. Its browser endpoint is configured in `assets/dcds-community-calls.js`.

The RealtimeKit API credential must be stored as a Cloudflare Worker secret. Never place it in the page, repository, Wrangler `vars`, Supabase, or browser storage.

From this directory, run:

```sh
npx wrangler secret put REALTIMEKIT_API_TOKEN_SECRET --config wrangler.jsonc
```

Provide a Cloudflare API token scoped to the DCDS account with the **Realtime** permission when prompted. Do not paste the token into GitHub or chat.

The public `/health` endpoint performs a read-only RealtimeKit meetings-list request (`page_no=1`, `per_page=1`) using the configured secret. It reports `ready: true` and `realtimekit_api: authenticated` only when Cloudflare accepts the token and the configured RealtimeKit app is accessible. It does not create a meeting or expose meeting data. Call actions remain unavailable when the secret or app configuration is missing.

The Worker CORS allowlist accepts the production GitHub Pages origin and the DCDS Development Pages project hostname, including its single-label unique-deployment hostnames. The development Pages origin was browser-tested after deployment: the `/health` fetch returned HTTP 200 from the page origin.

## Speaking and camera rules

- The Web SDK initializes every participant with `audio: false` and `video: false`.
- In a video call, members may turn on their camera manually, but their microphone is blocked by the member preset until the DCDS admin approves them.
- In an audio-only call, video is disabled for every participant.
- Member speaking requests are stored in the DCDS call participant record and appear in the admin's approval list.
- A member's explicit Raise hand action is opt-in consent to activate their microphone after the administrator approves them and RealtimeKit confirms `ON_STAGE`. DCDS then joins the member to the stage and automatically enables their microphone, provided the browser/device microphone permission is available (or the member confirms its permission prompt).
- Approval without a pending Raise hand does not automatically unmute anyone. Directly approved members remain muted until they choose to turn on their own microphone; an administrator cannot bypass the device's microphone permission.
- Every participant can mute themselves again at any time.
- Admin can approve all members, approve selected members, revoke approval (which mutes those members), temporarily mute connected members, require admin approval again, and end the call.
- Admins retain their administrator call permissions; member-management actions exclude DCDS admin identities.
- Calls remain tied to the existing Community Lounge room and age cohort. Recording, livestreaming, screen sharing, and duplicate call chat are disabled in these presets.
- The call Worker uses the caller's Supabase JWT and RLS. It does not use a Supabase service-role key.

## Verification still required

Complete a two-account development test (one DCDS admin and one non-admin member in the same cohort) before exposing calls to students. Verify:
1. Admin and member join with microphone OFF; video call camera is also OFF.
2. Member cannot unmute before approval, but can turn on their camera in a video call.
3. Member can submit a speaking request; the admin sees it in the approval list.
4. Admin can approve one member, approve all, revoke selected permission, and return everyone to approval-only mode.
5. Approval never turns on a microphone. Only the member's own mic control does.
6. A member joining after "approve everyone" is correctly marked as approved but still joins muted.
7. Audio-only calls have no video, and audio/video devices work on Android browsers.
8. Temporary mute does not revoke speaking permission; require-approval does revoke it and mutes members.
9. Adult/youth cohort boundaries, reconnects, leave, and call end all behave correctly.

No production Worker, Production Supabase project, or live user rollout is changed by this development work.


## DCDS group messenger layout and composer (Development)

The room chat follows familiar mobile-messenger interaction patterns without removing DCDS's age-separated rooms or safeguarding boundaries:

- The selected group and its audio/video call controls share one compact room header. The call stage appears in that room only while a call is active; room history and the message composer remain in the same conversation.
- The conversation stream is the primary surface: chronological message bubbles, day dividers, author identities, reply context, pinned labels, status and moderation affordances.
- The composer is a single bottom-anchored row. Paperclip and camera actions sit before the text field; the microphone and send controls sit at the far edge. Admin room settings and moderation queues are collapsed separately so they do not replace the conversation.
- Admin attachment selection (JPEG/PNG/WebP, MP4/WebM, PDF) is staged in the composer with a removable preview. Selecting a file does not upload it; tapping Send uploads it to private Cloudflare R2 and writes the media message. A typed caption is included with that same message.
- Voice notes stay distinct from calls and attachments: record, pause/resume, stop for preview, cancel/discard, then explicitly send. The existing server-side 15 MiB cap remains.
- Member message and profile badges use the protected administrator lookup RPC. It returns only the verified role label (admin or super_admin) for accounts in the protected dcds_admins table. It does not grant access or moderation permissions; the function is executable by authenticated users, not anon or PUBLIC.
- Both administrator identity badges use the DCDS purple-and-gold palette. The regular DCDS ADMIN badge is purple with gold trim; the SUPERINTENDENT ADMIN badge uses a deeper purple shield with a brighter gold edge and text. Member-created profile text cannot set these protected roles.
## Messenger UX reference audit

The DCDS group conversation has been compared against current patterns documented by WhatsApp Groups, Telegram Groups, Microsoft Teams Chat, Apple text-field guidance and the MUI Chat Composer:

- **WhatsApp Groups:** member labels, group catch-up, voice messages/video messages, reactions and clear group identity. DCDS adopts visible member identity and direct voice/media actions while keeping cohort privacy and DCDS review rules.
- **imo:** the group chat keeps voice, photos, videos and files together, with the call action in the group header and group controls close to the conversation. DCDS follows that compact switch between messaging and calling, while only authorised administrators can start calls.
- **Telegram Groups:** replies/mentions, pinned messages, group permissions, moderation controls and topic separation. DCDS already has same-room replies, pins, admin-only posting and a moderation queue; topics and richer search remain future work.
- **Microsoft Teams:** quoted replies, a toolbar attached to the compose area, keyboard/screen-reader support, and previews for supported attachments. DCDS keeps the attachment controls beside the text input and stages files with a removable preview before Send.
- **Discord:** a single chat bar holds the message field, attachment action and emoji/reaction tools; attachments can be sent together with a text caption. DCDS follows the one-composer approach without adding public servers or open member DMs.
- **Apple and MUI composer guidance:** explicit purpose hints, a clear message field, a compact toolbar and a send action in a predictable composer region. DCDS uses the same stable bottom composer on both member and admin views.

Reference pages:
- WhatsApp Groups: https://www.whatsapp.com/groups
- Telegram Group Chats: https://telegram.org/tour/groups
- imo Group Chats: https://imo.im/groups
- imo Messaging: https://imo.im/messaging?lang=en
- Discord Mobile and Chat Bar: https://support.discord.com/hc/en-us/articles/360046618751-Getting-Started-on-Mobile
- Telegram FAQ: https://telegram.org/faq
- Microsoft Teams message and attachment guidance: https://support.microsoft.com/en-us/teams/chat/send-a-file-picture-or-link-in-microsoft-teams
- Apple Human Interface Guidelines — Text Fields: https://developer.apple.com/design/human-interface-guidelines/text-fields
- MUI X Chat Composer: https://mui.com/x/react-chat/material/composer/

These are interaction references, not a plan to copy another platform's branding or permission model. DCDS deliberately keeps age-separated rooms, no member-to-member direct messages, no member-created private rooms, no read receipts or online presence, and no public open-group discovery.
## Message search and reading position

- Each room has a local search field for the most recent 100 loaded messages. It searches sender name, message text and attachment filename without querying other rooms.
- A new message or realtime refresh no longer forces the reader to the bottom when they are reviewing older messages. The view auto-scrolls only when the user was already near the latest message.
- Search is scoped to the selected age-separated room and clears when the user switches rooms. DCDS does not add cross-cohort search or expose hidden messages to ordinary members.
## In-room calling layout (Development)

- Audio and video call actions are embedded in the selected group-room header, beside the room name, rather than presented as a standalone calling card.
- The call stage appears above that room's message history when a member joins. A live-call status and join action remain in the room header for members who have not joined.
- Members see the audio/video call icons but cannot initiate a call; only an authorised DCDS administrator can start one. Members can join an active call.
- Voice notes remain a separate microphone action in the message composer. It is not conflated with the phone or video-call actions.
- DCDS call buttons use the platform purple/white treatment with a restrained gold accent.

## Community Connect interaction additions (Development)

The group-chat interface also supports:
- Same-room replies to visible messages. Replies cannot target hidden/removed messages or members connected by a block.
- Reaction totals and member/admin reaction actions are shown in each message; the Development RLS policy permits DCDS admins to react to visible messages even in admin-only rooms, while preserving ordinary member access and block checks.
- Author-only editing and soft deletion of text messages for 15 minutes after sending. Voice notes and file attachments are not edited/deleted through these actions so their private R2 objects cannot be orphaned.
- Voice recording pause/resume, stop-to-preview, cancel, and explicit send. The browser keeps the recording local until Send is chosen. The voice-note file limit is 15 MiB.
- Voice-note playback controls with 0.75×, 1×, 1.25×, 1.5× and 2× playback speed.
- Per-room unread message badges and an opt-in browser notification permission for group messages and calls.
- Recent group-call history showing the current member's own participation state and missed calls; the database policy does not expose another member's attendance.

Browser notifications require the page/PWA to be running and the user to grant permission. They are not a server push service and are not guaranteed when the browser/app has been fully closed.

## Additional interaction checks

Before release, verify:
10. Replies display the parent snippet and cannot target another room, hidden/removed message, or a blocked member.
11. A member can edit and soft-delete only their own text-only message within the 15-minute window; attempts after that window and any attachment edit/delete are rejected server-side.
12. Voice recording pauses, resumes, previews, cancels without upload, and sends only after explicit confirmation.
13. The voice-note upload uses private R2 and playback speed can be changed while playing.
14. Browser alert permission is requested only after an explicit user tap; message and call alerts are delivered only while the browser/PWA can receive them.
15. The microphone/camera indicators track local RealtimeKit media state after the member toggles them.
16. Recent call history lists calls for the current room, identifies the signed-in member's own joined/missed status, and does not disclose other members' attendance.


## Production call service preparation

The production call service is isolated as `dcds-community-calls` and uses the Production Supabase project, production-only CORS origins, the same configured RealtimeKit app and the DCDS call presets. Its source is `production-worker.js`; its non-secret configuration is in `production-wrangler.jsonc`. The Development Worker and its settings are not changed.

The private `REALTIMEKIT_API_TOKEN_SECRET` is intentionally omitted from source control and from the initial Worker upload. Add it to the Cloudflare Worker as a **Secret** binding with that exact name using the Cloudflare dashboard. Do not commit it, expose it in a variable, or paste it into source files or chat. Until the secret is present and the production `/health` endpoint returns `ready: true` and `realtimekit_api: authenticated`, production calling must remain unavailable to students.

Before enabling the production call buttons, complete the administrator/member two-account checks from the list above against Production test accounts, including mute defaults, approval/revocation, cohort separation, joining, reconnect, leave and end-call behavior. No call recording or livestreaming is enabled.
