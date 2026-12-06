# DCDS Community sound and background push setup

## What is included

- Original DCDS call, sent-message, received-message and connected-call audio cues.
- Member and administrator sound preferences, stored on each device.
- Foreground incoming-call panel with Answer and Dismiss controls.
- PWA service-worker support for background message and incoming-call notifications, including Answer/Dismiss actions.
- A private push-subscription table and authenticated `dcds-community-push` Edge Function.
- The Edge Function sends only to active members of the message/call's own room. Messages held for teen moderation are not sent as push notifications.

## DCDS Development deployment

The subscription table migration and Edge Function have been applied to the **DCDS-Development** Supabase project. Production has not been changed.

The Edge Function is deployed with JWT verification enabled. It intentionally reports background push as disabled until VAPID keys are configured.

## Configure Web Push keys

Generate one VAPID key pair and keep it private. For example, using the pinned Web Push package:

```bash
npx --yes web-push@3.6.7 generate-vapid-keys
```

In the Supabase Dashboard, open the **DCDS-Development** project, then **Project Settings → Edge Functions → Secrets** and add:

- `DCDS_WEBPUSH_PUBLIC_KEY` — public VAPID key from the generated pair.
- `DCDS_WEBPUSH_PRIVATE_KEY` — private VAPID key from the generated pair. Never commit this value or put it in browser code.
- `DCDS_WEBPUSH_SUBJECT` — a VAPID contact such as `mailto:dechampions82@gmail.com`.
- `DCDS_APP_BASE_URL` — optional; defaults to `https://dechampions03-leader.github.io/De_Champions_Digital_Service/`.

The Edge Function reads these secrets on each invocation, so adding them does not require a code change. For DCDS-Development, set `DCDS_APP_BASE_URL` to `https://dcds-dev-auth-preview.pages.dev/` so call and message alerts return members to the lab preview rather than the production app. Do not reuse a production VAPID private key in an untrusted development environment.

## Enable on a member device

1. Open the DCDS Community page over HTTPS.
2. Open the Community identity/settings panel.
3. In Community sounds, choose the message/call tones and vibration.
4. In Notifications, tap **Enable message & call alerts** and allow notifications.
5. Keep the PWA installed on Android for the most reliable app-like launch and return behavior. The browser must support Push API and notification permission must remain allowed.

A successful subscription is saved to the private table. The client does not have direct table access; it registers through the authenticated Edge Function.

## Important platform behaviour

The custom DCDS melody plays while the DCDS page is active and audio playback is permitted. When the PWA is backgrounded or closed, Web Push wakes the service worker and presents an operating-system notification with call actions. The operating system/browser controls the notification's alert sound; web notifications cannot request an arbitrary custom looping ringtone.

A true WhatsApp-style full-screen Android incoming-call UI with a dedicated custom ringtone channel requires a native Android call-notification integration (and its Android permissions/channel configuration). It is a separate native release gate and is not claimed as complete by the PWA work.

## Verification checklist

- [ ] Add the three VAPID secrets to DCDS-Development.
- [ ] On Android, allow notifications and tap Enable message & call alerts.
- [ ] Confirm the subscription is saved for the signed-in user.
- [ ] With DCDS in the background, send a group message from another member and confirm a notification appears.
- [ ] Start a group call as an administrator and confirm other active room members receive an incoming-call notification.
- [ ] Test Answer and Dismiss actions; ensure ended calls cannot be joined.
- [ ] Confirm teen messages with pending moderation status do not trigger push notifications.
- [ ] Repeat the setup independently for production only after the feature is reviewed and merged.
