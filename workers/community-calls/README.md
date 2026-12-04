# DCDS Community Calls (Development)

This Worker connects audio-only and video group calls to the existing DCDS Community Lounge. It authenticates the Supabase user and verifies DCDS admin status, active room access, current community-rules acceptance, and the room's adult/youth cohort before issuing a short-lived RealtimeKit participant token.

## Development-only deployment

The Worker is named `dcds-dev-community-calls`. Its browser endpoint is configured in `assets/dcds-community-calls.js`.

The RealtimeKit API credential must be stored as a Cloudflare Worker secret. Never place it in the page, repository, Wrangler `vars`, Supabase, or browser storage.

From this directory, run:

```sh
npx wrangler secret put REALTIMEKIT_API_TOKEN --config wrangler.jsonc
```

Provide a Cloudflare API token scoped to the DCDS account with the **Realtime** permission when prompted. Do not paste the token into GitHub or chat.

The Worker deliberately reports `ready: false` and disables call actions until that secret exists. This prevents a partially configured call service from appearing available.

## Speaking and camera rules

- The Web SDK initializes every participant with `audio: false` and `video: false`.
- In a video call, members may turn on their camera manually, but their microphone is blocked by the member preset until the DCDS admin approves them.
- In an audio-only call, video is disabled for every participant.
- Member speaking requests are stored in the DCDS call participant record and appear in the admin's approval list.
- Admin approval changes the participant's server-side preset from microphone blocked to microphone allowed. It does not switch the microphone on.
- Each participant must press the microphone control themselves. No approval action remotely unmutes a member.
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
