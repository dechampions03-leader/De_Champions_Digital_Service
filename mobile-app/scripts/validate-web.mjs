import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const mobileDirectory = path.resolve(scriptDirectory, "..");
const repositoryRoot = path.resolve(mobileDirectory, "..");
const outputDirectory = path.join(mobileDirectory, "www");

const requiredPages = [
  "index.html",
  "app-shell.html",
  "student-dashboard.html",
  "student-community.html",
  "admin-community.html",
  "student-career-centre.html",
  "admin-career-centre.html",
  "creator-studio.html",
  "admin-creator-commerce.html",
  "student-skill-passport.html",
  "student-learning-hub.html",
  "airtime-data.html",
  "affiliate-dashboard.html",
  "founder.html",
  "admin-career-centre.html",
  "student-career-centre.html",
  "reality-lab.html",
  "admin-reality-lab.html",
  "admin-deyriva-learning-twin.html",
  "deyriva-learning-twin.html",
  "verify-certificate.html",
  "student-management.html",
  "admin-account-deletions.html",
  "privacy-policy.html",
  "delete-account.html",
  "admin-notifications.html",
  "admin-assessments.html",
  "assessments.html",
  "learn.html",
  "general-course.html",
  "ai-learning-assistant.html",
  "payment-return.html",
  "offline.html"
];

const requiredAssets = [
  "dcds-celebration-calendar.css",
  "dcds-celebration-calendar.js",
  "ai-config/captcha-public-config.js"
];
for (const asset of requiredAssets) {
  await access(path.join(outputDirectory, asset));
}

const config = JSON.parse(
  await readFile(path.join(mobileDirectory, "capacitor.config.json"), "utf8")
);
const packageJson = JSON.parse(
  await readFile(path.join(mobileDirectory, "package.json"), "utf8")
);

assert.match(config.appId, /^[a-zA-Z][a-zA-Z0-9]*(\.[a-zA-Z][a-zA-Z0-9]*)+$/, "Capacitor appId must be a valid reverse-domain identifier");
assert.equal(config.appName, "De Champions Digital Services", "Unexpected DCDS app name");
assert.equal(config.webDir, "www", "Capacitor webDir must point to the generated www directory");
assert.ok(packageJson.dependencies["@capacitor/core"], "Capacitor core dependency is missing");
assert.ok(packageJson.dependencies["@capacitor/android"], "Android platform dependency is missing");
assert.ok(packageJson.dependencies["@capacitor/ios"], "iOS platform dependency is missing");
assert.ok(Number.parseInt(process.versions.node.split(".")[0], 10) >= 22, "Capacitor 8 requires Node.js 22 or later");

for (const page of requiredPages) {
  await access(path.join(outputDirectory, page));
  const html = await readFile(path.join(outputDirectory, page), "utf8");
  assert.match(html, /<head[\s>]/i, `${page} must contain a head element`);
  assert.match(html, /<body[\s>]/i, `${page} must contain a body element`);

  if (html.includes('navigator.serviceWorker.register("./sw.js")')) {
    assert.ok(
      html.includes('location.hostname !== "localhost"'),
      `${page} must not register the website service worker inside the native WebView`
    );
  }
}

const mobileShell = await readFile(path.join(outputDirectory, "app-shell.html"), "utf8");
assert.match(mobileShell, /id="dcdsAppFrame"/, "Native app shell must contain its persistent DCDS route frame");
assert.ok(
  mobileShell.includes('frame.src=decodeRoute().href'),
  "Native app shell must open the selected DCDS page inside its persistent frame"
);
assert.ok(
  mobileShell.includes('new URL("index.html",base)'),
  "Native app shell must fall back to the DCDS homepage when no valid route is provided"
);

const mobileHome = await readFile(path.join(outputDirectory, "index.html"), "utf8");
assert.ok(
  mobileHome.includes('window.__DCDS_NATIVE_APP__ = true;'),
  "Native homepage must identify the Capacitor app before startup routing runs"
);
assert.ok(
  mobileHome.indexOf('id="dcds-native-app-marker"') < mobileHome.indexOf('id="dcds-persistent-shell-guard"'),
  "Native app marker must run before the website persistent-shell redirect"
);
assert.ok(
  mobileHome.includes('if(window.top!==window.self||window.__DCDS_NATIVE_APP__===true)return;'),
  "Native app must bypass the website iframe shell and render directly in the Capacitor WebView"
);
assert.ok(mobileHome.includes("dcds-celebration-calendar.css"), "Native homepage must load the DCDS celebration styles");
assert.ok(mobileHome.includes("dcds-celebration-calendar.js"), "Native homepage must load the DCDS live celebration calendar");
assert.ok(mobileHome.includes("ai-config/captcha-public-config.js"), "Native homepage must load the public CAPTCHA configuration");
const captchaConfigSource = await readFile(path.join(outputDirectory, "ai-config", "captcha-public-config.js"), "utf8");
assert.ok(captchaConfigSource.includes('provider: "turnstile"'), "Native authentication must retain Turnstile protection");
assert.ok(captchaConfigSource.includes("authProtectionEnabled: true"), "Native authentication CAPTCHA must remain enabled");
assert.ok(captchaConfigSource.includes("siteKey:"), "Native authentication must have its public Turnstile site key");
const mobilePolishStyles = await readFile(path.join(outputDirectory, "assets", "dcds-public-mobile-polish.css"), "utf8");
assert.ok(mobilePolishStyles.includes("#dcds-fixed-bottom-nav"), "Native homepage must include the refined compact mobile navigation styles");

assert.match(mobileHome, /id="dcds-launch-screen"/, "Native homepage must reuse the existing DCDS launch screen");
assert.match(mobileHome, /id="dcds-launch-bootstrap"/, "DCDS launch bootstrap must be present");
assert.ok(
  mobileHome.includes("window.__DCDS_NATIVE_APP__ === true") && mobileHome.includes("window.Capacitor?.isNativePlatform?.() === true"),
  "Capacitor native launches must activate the existing DCDS brand intro"
);
assert.match(mobileHome, /DE CHAMPIONS/);
assert.match(mobileHome, /DIGITAL SERVICES/);
assert.match(mobileHome, /CREATE/);
assert.match(mobileHome, /INNOVATE/);
assert.match(mobileHome, /minimumVisibleMs=10000/, "Existing DCDS launch timing should be preserved");
assert.ok(
  mobileHome.includes("dcdsLaunchShownInAppSessionV1"),
  "Native launch intro must be limited to the first homepage load in an app session"
);
assert.ok(
  mobileHome.includes('classList.add("dcds-app-loading", "dcds-launch-active")'),
  "The sound control must be hidden while the native launch intro is active"
);
assert.ok(
  mobileHome.includes('classList.remove("dcds-app-loading","dcds-launch-active")'),
  "The launch-only state must be cleared when the intro finishes"
);
const signatureSoundStyles = await readFile(
  path.join(outputDirectory, "assets", "dcds-signature-sound.css"),
  "utf8"
);
assert.ok(
  signatureSoundStyles.includes("html.dcds-app-loading #dcds-signature-sound-control"),
  "The speaker control must stay hidden during the native launch intro"
);
assert.doesNotMatch(mobileHome, /dcds-native-launch-screen/, "Do not create a duplicate native splash overlay");
assert.doesNotMatch(
  mobileHome,
  /dcds-install-invitation|beforeinstallprompt|Install DCDS|Maybe later/i,
  "The native bundle must not reintroduce the removed install invitation"
);
const studentDashboard = await readFile(path.join(outputDirectory, "student-dashboard.html"), "utf8");
assert.doesNotMatch(
  studentDashboard,
  /dcds-install-invitation|beforeinstallprompt|Install DCDS|Maybe later/i,
  "The student dashboard must not reintroduce the removed install invitation"
);


const studentCommunity = await readFile(path.join(outputDirectory, "student-community.html"), "utf8");
const adminCommunity = await readFile(path.join(outputDirectory, "admin-community.html"), "utf8");
for (const [name, html] of [["student-community.html", studentCommunity], ["admin-community.html", adminCommunity]]) {
  assert.ok(html.includes('const IS_DCDS_PRODUCTION = !DCDS_DEV_PREVIEW_HOST;'),
    name + " must match the homepage's production/development Supabase environment selection");
  assert.ok(html.includes("withDcdsCommunityTimeout"),
    name + " must bound the secure authentication check instead of leaving the startup status indefinitely");
  assert.ok(html.includes("dcds-community-calls.js"),
    name + " must load the DCDS community call controller");
  assert.ok(html.includes('id="dcdsCallSpeakerToggle"'),
    name + " must include the DCDS speaker control");
  assert.ok(html.includes('id="dcdsCallElapsed"'),
    name + " must display the server-anchored call timer");
  assert.ok(html.includes('id="dcdsCallQuickReactions"') &&
    ["speak","question","love","laugh","agree"].every(code => html.includes('data-call-reaction="' + code + '"')),
    name + " must include all five DCDS live call quick reactions");
  assert.ok(html.includes(".dcds-call-quick-reaction>span{font-size:25px") &&
    html.includes("min-height:54px"),
    name + " must keep the call reaction emojis prominent and touch-friendly on mobile");
  assert.ok(html.includes(".dcds-call-participant-visual{position:relative;overflow:visible!important;isolation:isolate}") &&
    html.includes("right:-10px") && html.includes("width:46px") &&
    html.includes("background:radial-gradient(circle at 32% 25%"),
    name + " must render the reaction badge outside the avatar clip with high contrast");
  assert.ok(html.includes('id="dcdsCallPanelStatus"') && html.includes('id="dcdsCallRetry"'),
    name + " must expose call readiness feedback and a retry control on mobile");
  assert.ok(html.includes('id="dcds-community-call-status-retry-20261205"'),
    name + " must keep call setup feedback visible on narrow screens");
  assert.ok(html.includes('id="dcdsCallVolumeBoost"'),
    name + " must include the incoming-call software volume control");
  assert.ok(html.includes('id="dcdsEndCall"') && html.includes('aria-label="End call"'),
    name + " must preserve the accessible red End call control");
  assert.ok(html.includes('.dcds-call-controls>#dcdsLeaveCall[hidden],') &&
    html.includes('.dcds-call-controls>#dcdsEndCall[hidden]{display:none!important}'),
    name + " must keep hidden Leave/End controls out of the fixed mobile toolbar");
  const controlsStart = html.indexOf('<div class="dcds-call-controls">');
  const menuStart = html.indexOf('id="dcdsCallHostTools"', controlsStart);
  const speakerStart = html.indexOf('id="dcdsCallSpeakerToggle"', controlsStart);
  const micStart = html.indexOf('id="dcdsCallMicToggle"', controlsStart);
  assert.ok(controlsStart >= 0 && menuStart > controlsStart && menuStart < speakerStart && speakerStart < micStart,
    name + " must keep the four-button bar ordered Menu, Speaker, Microphone, Leave/End");
  const menuEnd = html.indexOf('</details>', menuStart);
  const callMenu = html.slice(menuStart, menuEnd);
  assert.ok(callMenu.includes('id="dcdsCallQuickReactions"') &&
    callMenu.includes('id="dcdsCallCameraToggle"') && callMenu.includes('id="dcdsRequestSpeak"'),
    name + " must place reactions, camera and raise-hand actions inside the call menu");
  assert.ok(html.includes('id="dcds-call-whatsapp-controlbar-20261208"'),
    name + " must apply the compact WhatsApp-inspired call toolbar");
  assert.ok(html.includes('id="dcdsCallVolumeBoost" type="range" min="100" max="250"'),
    name + " must allow the software speaker booster to reach 250%");
  assert.ok(html.includes('id="dcds-community-signature-wallpaper-20261205"') &&
    html.includes('./assets/dcds-community-brand-wallpaper-v3.svg'),
    name + " must include the DCDS learning and communication wallpaper");
}
const communityWallpaper = await readFile(
  path.join(outputDirectory, "assets", "dcds-community-brand-wallpaper-v3.svg"),
  "utf8"
);
assert.ok(communityWallpaper.includes("<svg") &&
  communityWallpaper.includes("DCDS") &&
  communityWallpaper.includes('id="dcds-seal"') &&
  communityWallpaper.includes("CREATE • LEARN") &&
  communityWallpaper.includes("#bd9d5c"),
  "The repeating community wallpaper must use DCDS brand seals, monograms, tagline and purple/gold details");
for (const motif of ["dcds-open-book", "dcds-cap", "dcds-megaphone", "dcds-growth-chart", "dcds-learning-screen", "dcds-pencil"]) {
  assert.ok(communityWallpaper.includes('id="' + motif + '"'),
    "The DCDS wallpaper must include its learning and digital-marketing illustration: " + motif);
}
assert.ok(communityWallpaper.includes("digital marketing") &&
  communityWallpaper.includes("graduation caps") &&
  communityWallpaper.includes("marketing megaphones"),
  "The DCDS community wallpaper must describe learning and marketing artwork for maintenance clarity");
for (const [name, html] of [["student-community.html", studentCommunity], ["admin-community.html", adminCommunity]]) {
  assert.ok(html.includes(".dcds-call-stage{") &&
    html.includes("linear-gradient(145deg,rgba(33,21,45,.86),rgba(23,17,31,.90))") &&
    html.includes("var(--dcds-community-wallpaper)"),
    name + " must apply the DCDS branded wallpaper to compact call stages");
  assert.ok(html.includes("linear-gradient(rgba(250,247,253,.80),rgba(250,247,253,.80))"),
    name + " must retain a readable light chat wallpaper with visible DCDS identity");
}
const adminStyleOpenCount = (adminCommunity.match(/<style\b/gi) || []).length;
const adminStyleCloseCount = (adminCommunity.match(/<\/style>/gi) || []).length;
assert.ok(adminStyleOpenCount === adminStyleCloseCount &&
  adminCommunity.includes('<style id="dcds-community-safety-title-override-20261208">') &&
  !adminCommunity.includes('</style>\n/* Explicitly reflow'),
  "Community Safety responsive CSS must remain inside balanced style tags and never render as page text");
assert.ok(adminCommunity.includes('id="dcdsCommunityTitle"') &&
  adminCommunity.includes('class="dcds-community-title-mobile-break"') &&
  adminCommunity.includes("#dcdsCommunityTitle") &&
  adminCommunity.includes("@media(max-width:800px)") &&
  adminCommunity.includes("display:block"),
  "The Community & Safety Centre hero heading must use an explicit safe two-line mobile layout");
assert.ok(adminCommunity.includes(".hero p{") &&
  adminCommunity.includes("max-width:100%") &&
  adminCommunity.includes("white-space:normal!important"),
  "The Community & Safety Centre hero description must stay within the card width");
assert.ok(adminCommunity.includes("padding-bottom:calc(88px + env(safe-area-inset-bottom,0px))") &&
  adminCommunity.includes("min-height:68px") &&
  adminCommunity.includes("overflow-x:auto") &&
  adminCommunity.includes(".tabs button{flex:0 0 auto;min-width:max-content}"),
  "Community Safety metrics and tab controls must remain compact and reachable above mobile safe-area insets");
assert.ok(adminCommunity.includes('<style id="dcds-community-safety-sample-match-20261208">') &&
  adminCommunity.includes("main.wrap > .hero{") &&
  adminCommunity.includes("padding:20px!important") &&
  adminCommunity.includes("font-size:13px!important") &&
  adminCommunity.includes("line-height:1.7!important") &&
  adminCommunity.includes("margin-left:auto!important") &&
  adminCommunity.includes("margin-right:auto!important"),
  "Community Safety hero must match the working Student Community sample's inset card, internal padding and readable body copy");
const communityCallWorker = await readFile(path.join(repositoryRoot, "workers", "community-calls", "worker.js"), "utf8");
const startCallWorker = communityCallWorker.slice(
  communityCallWorker.indexOf("async function startCall"),
  communityCallWorker.indexOf("async function joinCall")
);
const endCallWorker = communityCallWorker.slice(
  communityCallWorker.indexOf("async function endCall"),
  communityCallWorker.indexOf("export default")
);
assert.ok(startCallWorker.includes("const startedAt = new Date().toISOString();") &&
  startCallWorker.includes("started_at: startedAt"),
  "The server must timestamp a call at the start request boundary.");
assert.ok(endCallWorker.includes("const endedAt = new Date().toISOString();") &&
  endCallWorker.indexOf("const endedAt") < endCallWorker.indexOf("await sbRequest"),
  "The server must capture the end time before database/provider latency.");
const callController = await readFile(path.join(outputDirectory, "assets", "dcds-community-calls.js"), "utf8");
assert.ok(callController.includes('($call("dcdsCallPanelStatus")||$call("dcdsCallStatus"))'),
  "Call startup messages must resolve the real Community panel status element");
assert.ok(callController.includes('bind("dcdsCallRetry", retryCallSetup)'),
  "The visible call setup retry control must be wired to its retry handler");
assert.ok(callController.includes("rememberEndedCall") &&
  callController.includes('select("id,room_id,call_type,status,started_at,ended_at")'),
  "The call timer must use persisted start and end timestamps");
assert.ok(callController.includes('const display=[hours,minutes,remaining].map(pad).join(":")'),
  "The call timer must display zero-padded HH:MM:SS continuously");
assert.ok(callController.includes("dcds_community_call_reactions") &&
  callController.includes('onConflict:"call_id,user_id"') &&
  callController.includes('subscribe()'),
  "Live call quick reactions must be persisted and synchronised through Supabase Realtime");
assert.ok(
  callController.includes('capacitor.registerPlugin("CallAudioRouter")'),
  "The DCDS call controller must register the native Android speaker router"
);
const androidCallAudioRouter = await readFile(
  path.join(mobileDirectory, "native-plugins", "android", "CallAudioRouterPlugin.java"),
  "utf8"
);
assert.ok(androidCallAudioRouter.includes("setVolumeControlStream(AudioManager.STREAM_VOICE_CALL)") &&
  androidCallAudioRouter.includes("originalVolumeControlStream") &&
  androidCallAudioRouter.includes("activity.setVolumeControlStream(originalVolumeControlStream)"),
  "The native Android call UI must route hardware volume keys to call audio and restore the previous stream afterwards");
for (const requiredAudioFeature of [
  "createMediaElementSource",
  "createDynamicsCompressor",
  "meetingElement.preloadedAudioElem=callOutputAudioElement",
  "applyCallOutputGain",
  "setTargetAtTime"
]) {
  assert.ok(callController.includes(requiredAudioFeature),
    "The DCDS call audio pipeline is missing " + requiredAudioFeature);
}
assert.ok(callController.includes('setHidden("dcdsLeaveCall", !joined || isAdmin())') &&
  callController.includes('setHidden("dcdsLeaveCall", !!callInfo.is_admin)') &&
  callController.includes('setHidden("dcdsEndCall", !joined || !isAdmin())'),
  "Administrators must see End Call instead of an extra Leave button, while members keep Leave");
const stageJoinStart = callController.indexOf("async function joinAcceptedCallStage");
const stageGrantStart = callController.indexOf("async function grantAlreadyApprovedStageRequests", stageJoinStart);
const stageJoinBlock = callController.slice(stageJoinStart, stageGrantStart);
assert.ok(stageJoinBlock.includes("waitForApprovedLocalStage") &&
  stageJoinBlock.indexOf('if(status!=="ACCEPTED_TO_JOIN_STAGE")') < stageJoinBlock.indexOf("await currentMeeting.stage.join()"),
  "The client must wait for confirmed RealtimeKit approval before joining a speaker stage");
assert.ok(callController.includes('stage.on("stageStatusUpdate",onStatus)') &&
  callController.includes('stage.on("stageRequestApproved",()=>onStatus("ACCEPTED_TO_JOIN_STAGE"))'),
  "Stage approval must reconcile both status updates and approval events");
const autoMicStart = callController.indexOf("async function enableMicrophoneAfterApprovedRequest");
const autoMicEnd = callController.indexOf("async function requestToSpeak", autoMicStart);
const autoMicBlock = callController.slice(autoMicStart, autoMicEnd);
assert.ok(autoMicBlock.includes("hasSpeakerAutoUnmutePending") &&
  autoMicBlock.includes('"ON_STAGE"') && autoMicBlock.includes("self.enableAudio()"),
  "Auto-unmute must require the member's pending hand raise and confirmed ON_STAGE state");
assert.ok(callController.includes("dcds-call-muted-mic-badge") &&
  callController.includes("tile.mutedBadge.hidden=micOn"),
  "Participant tiles must show a microphone-muted badge while mic is off");
assert.ok(callController.includes("const CALL_OUTPUT_GAIN_MAX = 2.5") &&
  callController.includes("Math.max(2.5,lastCallOutputBoostGain)"),
  "The software speaker control must support the 250% boosted output ceiling");

const nativeRouterSource = await readFile(
  path.join(mobileDirectory, "native-plugins", "android", "CallAudioRouterPlugin.java"),
  "utf8"
);
for (const requiredMethod of ["getState", "setSpeakerphone", "reset"]) {
  assert.ok(nativeRouterSource.includes("void " + requiredMethod + "("), "Android call audio plugin is missing " + requiredMethod);
}

const manifest = JSON.parse(
  await readFile(path.join(outputDirectory, "manifest-v4.webmanifest"), "utf8")
);
assert.equal(manifest.name, "De Champions Digital Services");
assert.equal(manifest.display, "standalone");
assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2, "PWA manifest must declare app icons");

function getPngDimensions(buffer, filename) {
  const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(buffer.subarray(0, 8).equals(pngSignature), `${filename} is not a PNG image`);
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

for (const expectedSize of [192, 512]) {
  const icon = manifest.icons.find(item => item.sizes === `${expectedSize}x${expectedSize}`);
  assert.ok(icon, `Manifest is missing its ${expectedSize}px icon`);
  const iconPath = path.resolve(outputDirectory, icon.src.replace(/^\.\//, ""));
  const dimensions = getPngDimensions(await readFile(iconPath), icon.src);
  assert.deepEqual(dimensions, { width: expectedSize, height: expectedSize }, `${icon.src} has unexpected dimensions`);
}

await access(path.join(outputDirectory, "dcds-ai-knowledge-base.json"));
await access(path.join(outputDirectory, "assets", "dcds-splash-icon-v4-192.png"));
await access(path.join(outputDirectory, "assets", "dcds-splash-icon-v4-512.png"));

const htmlFiles = await Promise.all(
  requiredPages.map(page => readFile(path.join(outputDirectory, page), "utf8"))
);
const combinedHtml = htmlFiles.join("\n");
const remoteSupabaseCdnReferences = (combinedHtml.match(/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js/g) || []).length;

console.log(`PASS: ${requiredPages.length} DCDS pages are present and structurally valid.`);
console.log("PASS: Capacitor identity, app configuration, Node engine and platform dependencies are present.");
console.log("PASS: Existing PWA manifest and 192px/512px icons are valid.");
console.log("PASS: Native bundle excludes service-worker registration on localhost.");
console.log(`INFO: ${remoteSupabaseCdnReferences} page(s) reference the Supabase CDN; native account/payment flows require internet access and device testing.`);
console.log("NOTE: This validates the web bundle only. It does not compile or sign Android/iOS binaries.");
