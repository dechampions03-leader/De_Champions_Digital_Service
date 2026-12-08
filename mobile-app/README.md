# DCDS Capacitor mobile app

This folder adds a separate Capacitor 8 packaging layer for De Champions Digital Services. The existing root website remains the source of truth and is not moved or rewritten.

## Identity

- App name: De Champions Digital Services
- Proposed application ID: `com.dechampions.dcds`
- Capacitor web directory: `www` (generated during builds; not committed)

Confirm the application ID is available in Google Play Console and App Store Connect before the first public release. Store identifiers should be treated as permanent.

## Requirements

- Node.js 22 or newer
- npm
- Android builds: Android Studio 2025.2.1 or newer and Android SDK Platform 24 or newer
- iOS builds: macOS with Xcode 26 or newer and Xcode Command Line Tools

Capacitor 8 platform requirements are described in the official [environment setup guide](https://capacitorjs.com/docs/getting-started/environment-setup).

## Prepare and validate the web bundle

From this directory:

```bash
npm ci
npm run build
```

The build script copies an explicit allowlist of public DCDS pages, including the privacy notice and account-deletion pages, the current PWA manifest, public AI knowledge-base JSON, and existing assets into `www/`.

It does not copy Supabase migrations, Edge Function source, secrets, or repository administration files. It also prevents the website service worker from registering inside the local Capacitor WebView; the production website files remain unchanged.

## Native app opening experience

The supplied DCDS opening sequence was already implemented on the homepage: a white screen with the DCDS icon, an animated two-line brand name, the **CREATE • LEARN • INNOVATE • EARN** tagline, and the footer brand line, followed by the homepage.

The native build reuses that single source-of-truth launch screen. The generated mobile bundle extends the existing launch bootstrap so it recognises Capacitor's native platform as well as an installed standalone PWA. This avoids a second overlay or duplicate brand sequence. The native OS launch screen first shows the large DCDS icon on white; the existing animated introduction then runs and fades into the homepage.

Only the generated `mobile-app/www/index.html` receives the native-platform activation condition. The repository's root website is not modified by the mobile packaging script, and ordinary browser visitors are not forced through the app-opening sequence or an install/skip prompt.

## Official app branding

The script prefers the existing 512px DCDS app icon copied into `www/assets/dcds-splash-icon-v4-512.png`; the three `branding/dcds-logo.webp.base64.part-*` files are a fallback source. Build and sync the web bundle first, then generate native assets after `npx cap add android` or `npx cap add ios`:

```bash
python -m pip install Pillow==11.3.0
python scripts/apply-branding.py android
# or
python scripts/apply-branding.py ios
```

The script preserves the logo artwork and produces launcher/app icon sizes, Android adaptive icon resources, a white AndroidX launch theme with `SplashScreen.installSplashScreen()` wired before Capacitor's WebView, and correctly scaled portrait iOS launch assets. The iOS launch storyboard uses aspect-fit so the artwork is not cropped. It modifies only generated native project folders.

## Native build automation

The workflow `.github/workflows/dcds-native-mobile-builds.yml` creates and commits `mobile-app/package-lock.json` to the PR source branch on its first run when the file is missing. Both native jobs then check out that updated branch and use `npm ci` against the committed lockfile. This pins the exact npm dependency tree across subsequent workflow runs and both platforms.

The workflow runs on changes to the mobile app or workflow, and can also be started manually. It queues runs rather than cancelling an active iOS build. After generating each native project, it applies the current 512px DCDS app icon to platform icons and the native white launch screen using the pinned Pillow image tool.

Successful runs publish short-lived artifacts:

- Android: debug APK and generated Android project source archive.
- iOS: unsigned iOS Simulator app and generated iOS project source archive.
- Dependency lockfile: the exact npm resolution used by both native builds.

The Android APK is for testing, not Play Store release. The iOS artifact is a Simulator build and cannot be installed on a physical iPhone. Neither artifact is a signed store release.

## Local native project generation

After the web bundle passes validation:

```bash
npm run platform:add:android
npm run platform:add:ios
npm run sync
```

Open the projects:

```bash
npm run android:open
npm run ios:open
```

Do not commit signing keys, passwords, provisioning credentials, local SDK paths, or build output.

## Native Android group-call audio routing

The Android build installs the local `CallAudioRouter` Capacitor plugin and includes the DCDS student/admin community call pages in the packaged web bundle. During a native Android call, the DCDS Speaker control can select the built-in phone loudspeaker and restore the previous communication route when the user turns Speaker off or leaves/ends the call.

The browser-based Pages preview cannot access Android's communication-device routing API. In a normal browser or iPhone PWA, the Speaker control can boost the incoming call stream in software, but the final audio route remains controlled by the phone/browser. Native Android can also select the built-in loudspeaker through this plugin. A native iOS speaker-routing plugin is not currently included.

The shared call UI applies a compressed software gain boost of up to 250%. In the native Android app, the call-audio plugin assigns the physical volume keys to Android's `STREAM_VOICE_CALL` while a call is active, then restores the previous volume-control stream and audio route when the call ends or the native activity is destroyed. In the browser/PWA preview, the website cannot select Android's hardware volume stream; the keys adjust whichever stream Android currently considers active. Android documents that the active stream is adjusted by default and that native apps can select a stream using `setVolumeControlStream()`. The Android plugin handles speaker routing with Android's communication-device API on Android 12+ and the legacy speakerphone switch on earlier supported versions.

The Android workflow compiles a debug APK and packages the generated native project for testing. It is not a signed release build.

## Windows / Microsoft Store

Windows is a separate distribution track; Capacitor's native targets here are Android and iOS. Use the HTTPS production PWA URL with [PWABuilder](https://www.pwabuilder.com/) to run readiness checks and generate the Windows Store package, then submit it through [Microsoft Partner Center](https://partner.microsoft.com/dashboard).

Follow Microsoft's [official PWA publishing guide](https://learn.microsoft.com/en-us/microsoft-edge/progressive-web-apps/how-to/microsoft-store). The production website PWA is the source for this route; do not use the native Capacitor `www/` directory as the Windows PWA source.

## Release boundary

This pipeline does not create signed Android App Bundles or iOS device archives. It does not enable Google Play Billing, Apple In-App Purchase/StoreKit, push notifications, or deep links. Physical-device testing, store billing, privacy review, account-deletion deployment/testing, signing, and store submission remain separate release gates. Track them in [STORE-RELEASE-CHECKLIST.md](./STORE-RELEASE-CHECKLIST.md).

The existing website and Flutterwave web checkout are not modified by this mobile packaging layer.
