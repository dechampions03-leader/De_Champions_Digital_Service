# DCDS Community Calls (Development)

This Worker brokers RealtimeKit meetings for the existing DCDS Community Lounge. It checks the signed-in Supabase user, DCDS administrator status, active Community Lounge room access, current community-rules acceptance, and the room's adult/youth cohort before issuing a short-lived participant token.

## Development-only deployment

The Worker is named `dcds-dev-community-calls`. Its public browser URL is configured in `assets/dcds-community-calls.js`.

The RealtimeKit API credential must be stored as a Cloudflare Worker secret and must never be placed in the page, repository, Wrangler `vars`, Supabase or browser storage.

From this directory, run:

```sh
npx wrangler secret put REALTIMEKIT_API_TOKEN --config wrangler.jsonc
```

When prompted, provide a Cloudflare API token scoped to the DCDS account with the **Realtime** permission. Do not paste that token into GitHub or a chat.

The Worker intentionally reports `ready: false` and disables call actions until this secret exists. That prevents the UI from appearing ready while the server-side RealtimeKit credential is absent.

## Safety defaults

- Every participant enters with audio and video disabled in the client SDK.
- Member presets cannot publish audio/video until speaking permission is approved.
- Admin approvals grant permission; they do not unmute a participant.
- A participant must manually enable their own microphone, and video remains off until the participant enables it.
- Admin can approve all, approve selected participants, revoke permissions, mute all, and end the call.
- Calls are associated with their DCDS room and cohort, and recording/livestreaming are disabled by default.
- The Worker uses the caller's Supabase JWT and RLS policies; it does not use a service-role key.

## Verification still required

Complete a two-account development test (one admin and one non-admin member in the same age cohort) before launching calls to students. Check microphone OFF on initial join, denied unapproved mic, admin approval of one member, approval-all, revoke and mute, voice-only camera exclusion, audio/video playback, reconnect after permission changes, and call end.

The RealtimeKit stage API is documented for Webinar managed-stage use cases. The separate Audio Room preset uses audio-only meeting billing; verify the request/approval path in that mode during the two-account test before enabling production calls.
