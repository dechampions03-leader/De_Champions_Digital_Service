let defineCustomElements = null;
let uiKitLoadError = null;
let RealtimeKitClient = null;

function loadScriptOnce(id, src, timeoutMs) {
  const existing = document.getElementById(id);
  if (existing && existing.dataset.loaded === "1") return Promise.resolve();
  if (existing && existing.dataset.loading === "1") {
    return new Promise((resolve, reject) => {
      const started = Date.now();
      const poll = () => {
        if (existing.dataset.loaded === "1") return resolve();
        if (existing.dataset.failed === "1") return reject(new Error("The RealtimeKit client script failed to load."));
        if (Date.now() - started >= timeoutMs) return reject(new Error("The RealtimeKit client script timed out."));
        setTimeout(poll, 150);
      };
      poll();
    });
  }
  const script = existing || document.createElement("script");
  script.id = id;
  script.src = src;
  script.async = true;
  script.dataset.loading = "1";
  const loaded = new Promise((resolve, reject) => {
    script.addEventListener("load", () => {
      script.dataset.loaded = "1";
      script.dataset.loading = "0";
      resolve();
    }, { once: true });
    script.addEventListener("error", () => {
      script.dataset.failed = "1";
      script.dataset.loading = "0";
      reject(new Error("The RealtimeKit client script could not be downloaded."));
    }, { once: true });
  });
  if (!existing) document.head.appendChild(script);
  return Promise.race([
    loaded,
    new Promise((_, reject) => setTimeout(() => reject(new Error("The RealtimeKit client script timed out.")), timeoutMs))
  ]);
}

async function loadRealtimeKitSdk() {
  await loadScriptOnce(
    "dcds-realtimekit-client-sdk",
    "https://cdn.jsdelivr.net/npm/@cloudflare/realtimekit@2.2.0/dist/browser.js",
    12000
  );
  RealtimeKitClient = window.RealtimeKitClient || null;
  if (!RealtimeKitClient || typeof RealtimeKitClient.init !== "function") {
    throw new Error("RealtimeKit client SDK loaded, but its browser API was not found.");
  }
  const uiKitModule = await Promise.race([
    import("https://cdn.jsdelivr.net/npm/@cloudflare/realtimekit-ui@2.2.0/loader/index.es2017.js"),
    new Promise((_, reject) => setTimeout(() => reject(new Error("RealtimeKit UI Kit download timed out.")), 12000))
  ]);
  defineCustomElements = uiKitModule.defineCustomElements || null;
  if (typeof defineCustomElements !== "function") {
    throw new Error("RealtimeKit UI Kit did not expose defineCustomElements.");
  }
}

const COMMUNITY_CALLS_API = "https://dcds-dev-community-calls.dechampions03.workers.dev";
const $call = (id) => document.getElementById(id);
const ctx = () => window.dcdsCommunityCallContext || null;

let activeCall = null;
let activeRoomId = null;
let localCallAccess = null;
let meeting = null;
let meetingElement = null;
let callChannel = null;
let participantChannel = null;
let participantCallId = null;
let callApiReady = false;
let callUiReady = false;
let refreshing = false;
let speakerRefreshTimer = null;
let selfMediaHandlers = null;
let lastAnnouncedCallId = null;
let callElapsedTimer = null;
let callElapsedCallId = null;

function formatElapsedCallTime(totalSeconds) {
  const total = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = value => String(value).padStart(2, "0");
  return hours
    ? pad(hours) + ":" + pad(minutes) + ":" + pad(seconds)
    : pad(minutes) + ":" + pad(seconds);
}
function positionCallElapsedClock(floating) {
  const node = $call("dcdsCallElapsedClock");
  if (!node || !document.body) return;
  if (floating) {
    // Move the DCDS clock to the document root while inside the RealtimeKit
    // view so it can sit over the provider's native clock without clipping.
    if (node.parentNode !== document.body) document.body.appendChild(node);
    node.classList.add("is-floating");
  } else {
    node.classList.remove("is-floating");
    const panel = $call("dcdsCommunityCallPanel");
    const history = panel && panel.querySelector(".dcds-call-history-details");
    if (panel && history && node.parentNode !== panel) panel.insertBefore(node, history);
  }
}
function stopCallElapsedClock() {
  if (callElapsedTimer) clearInterval(callElapsedTimer);
  callElapsedTimer = null;
  callElapsedCallId = null;
  const node = $call("dcdsCallElapsedClock");
  if (node) {
    node.hidden = true;
    node.textContent = "00:00";
    node.removeAttribute("aria-label");
  }
}
function updateCallElapsedClock(call) {
  const node = $call("dcdsCallElapsedClock");
  if (!node || !call || !call.started_at) return;
  const startedAt = Date.parse(call.started_at);
  if (!Number.isFinite(startedAt)) return;
  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const value = formatElapsedCallTime(elapsedSeconds);
  node.hidden = false;
  node.textContent = value;
  node.setAttribute("aria-label", "DCDS call duration " + value);
}
function syncCallElapsedClock(call) {
  if (!call || !call.id || !call.started_at) {
    stopCallElapsedClock();
    return;
  }
  if (callElapsedCallId !== call.id) {
    if (callElapsedTimer) clearInterval(callElapsedTimer);
    callElapsedTimer = null;
    callElapsedCallId = call.id;
  }
  updateCallElapsedClock(call);
  if (!callElapsedTimer) {
    callElapsedTimer = setInterval(() => updateCallElapsedClock(activeCall), 1000);
  }
}

function callMessage(message, error, state) {
  const node = $call("dcdsCallStatus");
  if (!node) return;
  node.hidden = false;
  node.textContent = message || "";
  node.dataset.state = error ? "error" : (state || "info");
  node.setAttribute("aria-live", error ? "assertive" : "polite");
}
function callOutputMessage(message, error) {
  const notice = $call("dcdsCallOutputNotice");
  if (notice) {
    notice.hidden = false;
    notice.textContent = message || "";
    notice.dataset.state = error ? "error" : "info";
  }
  callMessage(message, error);
}
function setHidden(id, hidden) {
  const node = $call(id);
  if (node) node.hidden = !!hidden;
}
function setDisabled(id, disabled) {
  const node = $call(id);
  if (!node) return;
  node.disabled = !!disabled;
  if (disabled) node.setAttribute("aria-busy", "true");
  else node.removeAttribute("aria-busy");
}
function updateLocalMediaIndicators() {
  const self = meeting && meeting.self ? meeting.self : null;
  const micEnabled = !!(self && self.audioEnabled === true);
  const cameraEnabled = !!(self && self.videoEnabled === true);
  const micNode = $call("dcdsCallMicState");
  const cameraNode = $call("dcdsCallCameraState");
  if (micNode) {
    micNode.dataset.state = micEnabled ? "on" : "off";
    micNode.textContent = micEnabled ? "🎙 MICROPHONE ON" : "🎙 MICROPHONE OFF";
  }
  if (cameraNode) {
    cameraNode.dataset.state = cameraEnabled ? "on" : "off";
    cameraNode.textContent = cameraEnabled ? "▣ CAMERA ON" : "▣ CAMERA OFF";
  }
}
function clearLocalMediaListeners() {
  if (selfMediaHandlers && selfMediaHandlers.self && typeof selfMediaHandlers.self.off === "function") {
    selfMediaHandlers.self.off("audioUpdate", selfMediaHandlers.onAudio);
    selfMediaHandlers.self.off("videoUpdate", selfMediaHandlers.onVideo);
  }
  selfMediaHandlers = null;
}
function attachLocalMediaListeners() {
  const self = meeting && meeting.self ? meeting.self : null;
  clearLocalMediaListeners();
  if (self && typeof self.on === "function") {
    const onAudio = () => updateLocalMediaIndicators();
    const onVideo = () => updateLocalMediaIndicators();
    self.on("audioUpdate", onAudio);
    self.on("videoUpdate", onVideo);
    selfMediaHandlers = { self, onAudio, onVideo };
  }
  updateLocalMediaIndicators();
}
async function callApi(path, payload) {
  const context = ctx();
  if (!context || context.isProduction) throw new Error("Calls are available only in the DCDS development preview at this stage.");
  const session = await context.db.auth.getSession();
  if (session.error) throw session.error;
  const token = session.data && session.data.session && session.data.session.access_token;
  if (!token) throw new Error("Your DCDS sign-in session has expired. Sign in again.");
  const response = await fetch(COMMUNITY_CALLS_API + path, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(payload || {}),
    cache: "no-store"
  });
  let result = {};
  try { result = await response.json(); } catch (_) {}
  if (!response.ok) throw new Error(result.error || "The call service could not complete that action.");
  return result;
}
function currentRoom() {
  const context = ctx();
  return context && context.currentRoom ? context.currentRoom : null;
}
function isAdmin() {
  const context = ctx();
  return !!(context && context.isAdmin);
}
async function loadActiveCall(room) {
  const context = ctx();
  const result = await context.db.from("dcds_community_calls")
    .select("id,room_id,cohort,call_type,status,speaking_mode,started_at,created_by")
    .eq("room_id", room.id)
    .eq("status", "active")
    .order("started_at", { ascending: false })
    .limit(1);
  if (result.error) throw result.error;
  return result.data && result.data.length ? result.data[0] : null;
}
async function loadCallHistory(context, room) {
  const root = $call("dcdsCallHistoryList");
  if (!root || !context || !room || !context.userId) return;
  const result = await context.db.from("dcds_community_calls")
    .select("id,call_type,status,created_by,started_at,ended_at")
    .eq("room_id", room.id)
    .order("started_at", { ascending: false })
    .limit(10);
  if (result.error) {
    root.replaceChildren();
    const notice = document.createElement("div");
    notice.className = "small";
    notice.textContent = "Recent call history is temporarily unavailable.";
    root.appendChild(notice);
    return;
  }
  const calls = result.data || [];
  root.replaceChildren();
  if (!calls.length) {
    const notice = document.createElement("div");
    notice.className = "small";
    notice.textContent = "No calls have taken place in this group yet.";
    root.appendChild(notice);
    return;
  }
  const ids = calls.map(call => call.id);
  const participation = await context.db.from("dcds_community_call_participants")
    .select("call_id")
    .eq("user_id", context.userId)
    .in("call_id", ids);
  if (participation.error) {
    const notice = document.createElement("div");
    notice.className = "small";
    notice.textContent = "Call history loaded, but your participation status could not be checked.";
    root.appendChild(notice);
    return;
  }
  const joinedIds = new Set((participation.data || []).map(row => row.call_id));
  calls.forEach(call => {
    const card = document.createElement("article");
    card.className = "session";
    const heading = document.createElement("h3");
    heading.textContent = call.call_type === "video" ? "Video call" : "Audio call";
    const date = call.started_at ? new Date(call.started_at) : null;
    const meta = document.createElement("div");
    meta.className = "meta";
    meta.textContent = date && !Number.isNaN(date.getTime())
      ? date.toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
      : "Call time unavailable";
    const joined = joinedIds.has(call.id);
    const label = call.status === "active"
      ? "Live now"
      : joined
        ? (call.created_by === context.userId ? "You started this call" : "You joined")
        : call.created_by === context.userId
          ? "Started by you"
          : "Missed call";
    const status = document.createElement("div");
    status.className = "dcds-call-history-status " +
      (call.status === "active" ? "live" : joined ? "joined" : "missed");
    status.textContent = label;
    if (call.ended_at && call.started_at) {
      const duration = Math.max(0, Math.floor((new Date(call.ended_at).getTime() - new Date(call.started_at).getTime()) / 1000));
      if (Number.isFinite(duration)) {
        meta.textContent += " · " + formatElapsedCallTime(duration);
      }
    }
    card.append(heading, meta, status);
    root.appendChild(card);
  });
}
async function updatePanel() {
  const context = ctx();
  if (!context) return;
  if (context.isProduction || !context.currentRoom) {
    positionCallElapsedClock(false);
    stopCallElapsedClock();
    setHidden("dcdsCommunityCallPanel", true);
    setHidden("dcdsCallStage", true);
    setHidden("dcdsCallOutputSwitch", true);
    return;
  }
  const room = context.currentRoom;
  setHidden("dcdsCommunityCallPanel", false);
  await loadCallHistory(context, room);
  if (activeRoomId !== room.id) {
    activeRoomId = room.id;
    if (callChannel) {
      try { await context.db.removeChannel(callChannel); } catch (_) {}
      callChannel = null;
    }
    callChannel = context.db.channel("dcds-community-calls-" + room.id)
      .on("postgres_changes", {
        event: "*", schema: "public", table: "dcds_community_calls", filter: "room_id=eq." + room.id
      }, () => { void refreshCallPanel(); })
      .subscribe();
  }
  // Keep the call icons visible in the room header for every member.
  // Non-admin members see them disabled until a DCDS administrator starts a call.
  setHidden("dcdsCallStartControls", false);
  if (!callApiReady) {
    setHidden("dcdsCallActiveControls", true);
    callMessage("The call service could not verify its RealtimeKit connection. Refresh this page or contact DCDS support.", true);
    ["dcdsStartAudioCall","dcdsStartVideoCall","dcdsJoinCall","dcdsRequestSpeak","dcdsApproveAll","dcdsRequireApproval","dcdsMuteAll","dcdsEndCall","dcdsLeaveCall","dcdsApproveSelected","dcdsRevokeSelected"].forEach(id=>setDisabled(id,true));
    return;
  }
  const latest = await loadActiveCall(room);
  activeCall = latest;
  syncCallElapsedClock(latest);
  if (meeting) updateLocalMediaIndicators();
  if (latest && latest.id !== participantCallId) {
    if (participantChannel) {
      try { await context.db.removeChannel(participantChannel); } catch (_) {}
      participantChannel = null;
    }
    participantCallId = latest.id;
    participantChannel = context.db.channel("dcds-community-call-participants-" + latest.id)
      .on("postgres_changes", {
        event: "*", schema: "public", table: "dcds_community_call_participants", filter: "call_id=eq." + latest.id
      }, () => { void refreshCallPanel(); })
      .subscribe();
  } else if (!latest && participantChannel) {
    try { await context.db.removeChannel(participantChannel); } catch (_) {}
    participantChannel = null;
    participantCallId = null;
  }
  if (latest && meeting && !isAdmin() && context.userId) {
    const own = await context.db.from("dcds_community_call_participants")
      .select("speaker_approved,speaker_requested_at")
      .eq("call_id", latest.id).eq("user_id", context.userId).maybeSingle();
    if (!own.error && own.data) localCallAccess = {
      speaker_approved: !!own.data.speaker_approved,
      speaker_requested_at: own.data.speaker_requested_at
    };
  }
  setHidden("dcdsCallStartControls", !!latest);
  setHidden("dcdsCallActiveControls", !latest);
  if (!latest) {
    lastAnnouncedCallId = null;
    positionCallElapsedClock(false);
    setHidden("dcdsCallOutputSwitch", true);
    setHidden("dcdsCallOutputNotice", true);
    setDisabled("dcdsStartAudioCall", !isAdmin() || !callUiReady);
    setDisabled("dcdsStartVideoCall", !isAdmin() || !callUiReady);
    const joinLabel = $call("dcdsJoinCallLabel");
    if (joinLabel) joinLabel.textContent = "Join live call";
    callMessage(!callUiReady
      ? "Preparing the group-call controls. The audio and video buttons will activate when the meeting interface is ready."
      : isAdmin()
        ? "No call is live. Start an audio or video call for this group."
        : "No call is live. DCDS administrators can start one for this group.");
    return;
  }
  const callName = latest.call_type === "audio" ? "Audio call" : "Video call";
  const joinLabel = $call("dcdsJoinCallLabel");
  if (joinLabel) joinLabel.textContent = "Join " + callName.toLowerCase();
  const joinButton = $call("dcdsJoinCall");
  if (joinButton) joinButton.title = "Join the live group " + callName.toLowerCase();
  const started = latest.started_at ? new Date(latest.started_at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}) : "";
  const joined = !!meeting;
  positionCallElapsedClock(joined);
  const newlyObserved = latest.id !== lastAnnouncedCallId;
  if (newlyObserved) lastAnnouncedCallId = latest.id;
  if (newlyObserved && !joined && document.hidden && "Notification" in window && Notification.permission === "granted") {
    try {
      const notice = new Notification("DCDS group call", { body: "A " + callName.toLowerCase() + " is live in " + room.title + "." });
      notice.onclick = () => window.focus();
    } catch (_) {}
  }
  const requestPending = !!(localCallAccess && localCallAccess.speaker_requested_at && !localCallAccess.speaker_approved);
  callMessage("LIVE · " + callName + (started ? " · started " + started : "") + (latest.speaking_mode === "all" ? " · members may speak" : " · admin approval required") + (joined ? " · you are connected" : callUiReady ? " · tap Join to enter" : " · preparing the call interface"), false, "live");
  setHidden("dcdsJoinCall", joined);
  setDisabled("dcdsJoinCall", !callUiReady);
  setHidden("dcdsLeaveCall", !joined);
  setHidden("dcdsCallOutputSwitch", !joined);
  setHidden("dcdsRequestSpeak", !joined || isAdmin() || latest.speaking_mode === "all" || !!(localCallAccess && localCallAccess.speaker_approved) || requestPending);
  setHidden("dcdsAdminCallControls", !joined || !isAdmin());
  setHidden("dcdsManualSpeakerBox", !joined || !isAdmin());
  if (joined) renderSpeakerChoices();
}
async function refreshCallPanel() {
  if (refreshing) return;
  refreshing = true;
  try { await updatePanel(); }
  catch (error) { callMessage(error.message || "Call status could not be loaded.", true); }
  finally { refreshing = false; }
}
function remoteParticipants() {
  if (!meeting || !meeting.participants || typeof meeting.participants.toArray !== "function") return [];
  const selfId = meeting.self && meeting.self.userId;
  return meeting.participants.toArray().filter(person => person && person.userId && person.userId !== selfId);
}
async function switchSpeakerOutput() {
  const self = meeting && meeting.self ? meeting.self : null;
  if (!self || typeof self.setDevice !== "function" || typeof self.getSpeakerDevices !== "function") {
    callOutputMessage("Audio output controls are not available until you are connected to the call.", true);
    return;
  }

  // Ask the browser to expose an alternate output while this click still has
  // user activation. On browsers without this API, rotate through SDK devices.
  let outputPicker = null;
  if (navigator.mediaDevices && typeof navigator.mediaDevices.selectAudioOutput === "function") {
    try {
      outputPicker = navigator.mediaDevices.selectAudioOutput();
    } catch (error) {
      console.info("DCDS browser audio-output picker unavailable:", error);
    }
  }

  try {
    if (outputPicker) {
      try {
        const selected = await outputPicker;
        if (selected && selected.deviceId) {
          await self.setDevice(selected);
          callOutputMessage("Audio output changed to " + (selected.label || "the selected device") + ".");
          return;
        }
      } catch (pickerError) {
        // Dismissed/unsupported pickers fall through to the devices already
        // exposed by RealtimeKit. The user is not told that a switch occurred.
        if (pickerError && pickerError.name !== "AbortError" && pickerError.name !== "NotAllowedError") {
          console.info("DCDS audio-output picker did not complete:", pickerError);
        }
      }
    }

    const outputs = await self.getSpeakerDevices();
    const devices = Array.isArray(outputs) ? outputs : [];
    if (devices.length > 1) {
      let currentDevices = null;
      try { currentDevices = await self.getCurrentDevices(); } catch (_) {}
      const currentSpeaker = currentDevices && (currentDevices.speaker || currentDevices.audioOutput);
      const currentId = currentSpeaker && (currentSpeaker.deviceId || currentSpeaker.id);
      const currentIndex = devices.findIndex(device => device && device.deviceId === currentId);
      const next = devices[(currentIndex + 1 + devices.length) % devices.length];
      if (!next) throw new Error("No alternate audio output is available.");
      await self.setDevice(next);
      callOutputMessage("Audio output changed to " + (next.label || "the next available device") + ".");
      return;
    }

    callOutputMessage(
      "Only one audio output is available to this browser. Use your Android audio-output controls to switch the phone speaker/headset, or connect a Bluetooth headset. A webpage cannot force the phone's earpiece/loudspeaker route when Android exposes only one output.",
      false
    );
  } catch (error) {
    callOutputMessage("Audio output could not be changed: " + (error && error.message ? error.message : "Please check your phone's audio settings."), true);
  }
}

async function renderSpeakerChoices() {
  const root = $call("dcdsCallSpeakerChoices");
  const context = ctx();
  if (!root || !meeting || !isAdmin() || !activeCall || !context) return;
  root.replaceChildren();
  const people = remoteParticipants();
  const statusResult = await context.db.from("dcds_community_call_participants")
    .select("user_id,speaker_approved,speaker_requested_at").eq("call_id", activeCall.id);
  const statusByUser = new Map((!statusResult.error && statusResult.data || []).map(item => [item.user_id, item]));
  if (!people.length) {
    const empty = document.createElement("p");
    empty.className = "small";
    empty.textContent = "Other group members will appear here when they join.";
    root.append(empty);
    return;
  }
  for (const person of people) {
    const label = document.createElement("label");
    label.className = "dcds-call-speaker-choice";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.value = person.userId;
    box.dataset.speakerId = person.userId;
    const name = document.createElement("span");
    const status = statusByUser.get(person.userId);
    const statusText = status?.speaker_approved ? "Approved to speak" : status?.speaker_requested_at ? "Requested to speak" : person.stageStatus === "REQUESTED_TO_JOIN_STAGE" ? "Requested to speak" : "Waiting for approval";
    name.textContent = String(person.name || person.displayName || "Group member") + " · " + statusText;
    label.append(box, name);
    root.append(label);
  }
}
function selectedSpeakerIds() {
  const root = $call("dcdsCallSpeakerChoices");
  if (!root) return [];
  return Array.from(root.querySelectorAll("input[type=checkbox]:checked")).map(input => input.value);
}
async function initMeeting(authToken, callInfo) {
  if (!window.customElements || !customElements.get("rtk-meeting")) {
    await customElements.whenDefined("rtk-meeting");
  }
  if (meeting) {
    clearLocalMediaListeners();
    try { await meeting.leave(); } catch (_) {}
    meeting = null;
  }
  meetingElement = $call("dcdsRealtimeKitMeeting");
  if (!meetingElement) throw new Error("The call screen is not available on this page.");

  // Initialising the client creates the local meeting object; join() is the
  // explicit step that connects this participant to the RealtimeKit room.
  meeting = await RealtimeKitClient.init({
    authToken,
    defaults: { audio: false, video: false }
  });
  attachLocalMediaListeners();
  setHidden("dcdsCallStage", false);
  setHidden("dcdsLeaveCall", true);
  const stage = $call("dcdsCallStage");
  if (stage) window.requestAnimationFrame(() => stage.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  callMessage("Connecting to the group call…");

  try {
    await meeting.join();
  } catch (error) {
    clearLocalMediaListeners();
    try { await meeting.leave(); } catch (_) {}
    meeting = null;
    if (meetingElement) meetingElement.meeting = null;
    setHidden("dcdsCallStage", true);
    setHidden("dcdsJoinCall", false);
    setHidden("dcdsLeaveCall", true);
    setHidden("dcdsRequestSpeak", true);
    setHidden("dcdsAdminCallControls", true);
    setHidden("dcdsManualSpeakerBox", true);
    const detail = error && error.message ? error.message : "RealtimeKit did not complete the room join.";
    throw new Error("The group call could not connect: " + detail);
  }

  // Attach the UI after the core client has confirmed the room join.
  meetingElement.meeting = meeting;
  setHidden("dcdsLeaveCall", false);
  setHidden("dcdsJoinCall", true);
  setHidden("dcdsRequestSpeak", !callInfo.is_admin);
  setHidden("dcdsAdminCallControls", !callInfo.is_admin);
  setHidden("dcdsManualSpeakerBox", !callInfo.is_admin);
  callMessage("Connected. Your microphone and camera are off. Turn them on yourself only when you are ready and permitted.");
  if (speakerRefreshTimer) clearInterval(speakerRefreshTimer);
  speakerRefreshTimer = setInterval(renderSpeakerChoices, 2500);
  await refreshCallPanel();
}
async function startCall(type) {
  const room = currentRoom();
  if (!room) return;
  if (!callApiReady || !callUiReady) {
    callMessage("The call service or meeting interface is not ready yet. Please wait for the ready message before starting a call.", true);
    return;
  }
  setDisabled(type === "audio" ? "dcdsStartAudioCall" : "dcdsStartVideoCall", true);
  callMessage("Starting the " + type + " call…");
  try {
    const result = await callApi("/calls/start", { room_id: room.id, call_type: type });
    await initMeeting(result.auth_token, { is_admin: true, call_type: type });
    await refreshCallPanel();
  } catch (error) {
    callMessage(error.message, true);
  } finally {
    setDisabled(type === "audio" ? "dcdsStartAudioCall" : "dcdsStartVideoCall", false);
  }
}
async function joinCall() {
  const room = currentRoom();
  if (!room) {
    callMessage("Choose a group before joining a call.", true);
    return;
  }
  if (!activeCall) {
    callMessage("There is no live call in this group right now. The audio and video start buttons appear when no call is active.", true);
    await refreshCallPanel();
    return;
  }
  if (!callApiReady || !callUiReady) {
    callMessage(!callApiReady
      ? "The secure DCDS call service is not ready yet. Refresh the page or contact DCDS support if this continues."
      : "The meeting controls are still loading. The Join button will activate as soon as they are ready.", true);
    return;
  }
  setDisabled("dcdsJoinCall", true);
  callMessage("Joining the group call…");
  try {
    const result = await callApi("/calls/join", { room_id: room.id, call_id: activeCall.id });
    await initMeeting(result.auth_token, result);
    await refreshCallPanel();
  } catch (error) {
    callMessage(error.message, true);
  } finally {
    setDisabled("dcdsJoinCall", false);
  }
}
async function requestToSpeak() {
  if (!meeting || !activeCall) return;
  setDisabled("dcdsRequestSpeak", true);
  try {
    await callApi("/calls/request-speaking", { call_id: activeCall.id });
    await refreshCallPanel();
    callMessage("Your request has been sent to the administrator. Your microphone stays OFF until approval and you manually unmute.");
  } catch (error) {
    callMessage(error.message || "Your speaking request could not be sent.", true);
  } finally { setDisabled("dcdsRequestSpeak", false); }
}
async function approveAll() {
  if (!activeCall) return;
  const ids = remoteParticipants().map(person => person.userId);
  setDisabled("dcdsApproveAll", true);
  try {
    await callApi("/calls/speaking-mode", { call_id: activeCall.id, mode: "all" });
    callMessage("Everyone is approved to speak. Every microphone stays OFF until its owner manually unmutes.");
    await refreshCallPanel();
  } catch (error) {
    callMessage(error.message || "Speaking permissions could not be updated.", true);
  } finally { setDisabled("dcdsApproveAll", false); }
}
async function requireApproval() {
  if (!activeCall) return;
  const ids = remoteParticipants().map(person => person.userId);
  setDisabled("dcdsRequireApproval", true);
  try {
    await callApi("/calls/speaking-mode", { call_id: activeCall.id, mode: "approval" });
    callMessage("All members are back under admin approval. Their microphones must be muted and they must request permission again.");
    await refreshCallPanel();
  } catch (error) {
    callMessage(error.message || "Speaking permissions could not be changed.", true);
  } finally { setDisabled("dcdsRequireApproval", false); }
}
async function updateSelectedSpeakers(approved) {
  if (!meeting || !activeCall) return;
  const ids = selectedSpeakerIds();
  if (!ids.length) { callMessage("Select at least one participant first.", true); return; }
  const buttonId = approved ? "dcdsApproveSelected" : "dcdsRevokeSelected";
  setDisabled(buttonId, true);
  try {
    await callApi("/calls/approvals", { call_id: activeCall.id, user_ids: ids, approved });
    callMessage(approved ? "Selected members are approved to speak. Their microphones remain OFF until they unmute." : "Speaking permission has been revoked for the selected members, and they have been muted.");
    await renderSpeakerChoices();
  } catch (error) {
    callMessage(error.message || "Selected speaker permissions could not be updated.", true);
  } finally { setDisabled(buttonId, false); }
}
async function muteEveryone() {
  if (!meeting || !activeCall) return;
  setDisabled("dcdsMuteAll", true);
  try {
    await callApi("/calls/mute-all", { call_id: activeCall.id });
    callMessage("All connected members have been muted. Members who already have speaking permission may manually unmute again.");
    await refreshCallPanel();
  } catch (error) {
    callMessage(error.message || "The group could not be muted.", true);
  } finally { setDisabled("dcdsMuteAll", false); }
}
async function leaveCall() {
  if (!meeting) return;
  setDisabled("dcdsLeaveCall", true);
  clearLocalMediaListeners();
  try { await meeting.leave(); } catch (_) {}
  meeting = null;
  localCallAccess = null;
  positionCallElapsedClock(false);
  if (speakerRefreshTimer) clearInterval(speakerRefreshTimer);
  speakerRefreshTimer = null;
  if (meetingElement) meetingElement.meeting = null;
  setHidden("dcdsCallStage", true);
  setHidden("dcdsJoinCall", false);
  setHidden("dcdsLeaveCall", true);
  setHidden("dcdsCallOutputSwitch", true);
  setHidden("dcdsCallOutputNotice", true);
  setHidden("dcdsRequestSpeak", true);
  setHidden("dcdsAdminCallControls", true);
  setHidden("dcdsManualSpeakerBox", true);
  callMessage("You left the call. The group call may still be active.");
  await refreshCallPanel();
}
async function endCall() {
  if (!activeCall) return;
  setDisabled("dcdsEndCall", true);
  try {
    await callApi("/calls/end", { call_id: activeCall.id });
    await leaveCall();
    activeCall = null;
    callMessage("The administrator ended the group call.");
    await refreshCallPanel();
  } catch (error) {
    callMessage(error.message || "The group call could not be ended.", true);
  } finally { setDisabled("dcdsEndCall", false); }
}
function bind(id, handler) {
  const button = $call(id);
  if (button) button.addEventListener("click", () => { void handler(); });
}
async function init() {
  const context = ctx();
  if (!context || context.isProduction) return;
  const panel = $call("dcdsCommunityCallPanel");
  if (!panel) return;

  // Publish the refresh hook and bind controls before loading third-party UI.
  // This lets the admin page render room/call status even if the meeting UI CDN is slow.
  window.dcdsCommunityCallRefresh = refreshCallPanel;
  bind("dcdsStartAudioCall", () => startCall("audio"));
  bind("dcdsStartVideoCall", () => startCall("video"));
  bind("dcdsJoinCall", joinCall);
  bind("dcdsRequestSpeak", requestToSpeak);
  bind("dcdsApproveAll", approveAll);
  bind("dcdsRequireApproval", requireApproval);
  bind("dcdsApproveSelected", () => updateSelectedSpeakers(true));
  bind("dcdsRevokeSelected", () => updateSelectedSpeakers(false));
  bind("dcdsMuteAll", muteEveryone);
  bind("dcdsLeaveCall", leaveCall);
  bind("dcdsCallOutputSwitch", switchSpeakerOutput);
  bind("dcdsEndCall", endCall);

  try {
    const health = await fetch(COMMUNITY_CALLS_API + "/health", { cache: "no-store" });
    const healthData = await health.json();
    callApiReady = health.ok && healthData.ready === true &&
      healthData.realtimekit_api === "authenticated";
  } catch (error) {
    callApiReady = false;
    console.warn("DCDS Community Calls health check failed:", error);
  }

  // Render room and service status before contacting the third-party SDK CDN.
  await refreshCallPanel();

  try {
    await loadRealtimeKitSdk();
    await Promise.race([
      defineCustomElements(),
      new Promise((_, reject) => setTimeout(() => reject(new Error("RealtimeKit meeting UI initialisation timed out.")), 12000))
    ]);
    if (!window.customElements || !customElements.get("rtk-meeting")) {
      await Promise.race([
        customElements.whenDefined("rtk-meeting"),
        new Promise((_, reject) => setTimeout(() => reject(new Error("RealtimeKit meeting component was not registered.")), 8000))
      ]);
    }
    callUiReady = !!(RealtimeKitClient && typeof RealtimeKitClient.init === "function");
  } catch (error) {
    callUiReady = false;
    uiKitLoadError = error;
    console.warn("DCDS RealtimeKit meeting UI failed to initialise:", error);
  }

  await refreshCallPanel();
  if (!callApiReady) {
    callMessage("The room loaded, but the call service did not confirm RealtimeKit authentication. Refresh or contact DCDS support.", true);
  } else if (!callUiReady) {
    callMessage("The call service is connected, but the meeting interface could not finish loading. Refresh this page or try a stable connection.", true);
  }
}
window.dcdsCommunityCallRefresh = refreshCallPanel;
void init();
window.addEventListener("pagehide", () => {
  stopCallElapsedClock();
  if (speakerRefreshTimer) clearInterval(speakerRefreshTimer);
  if (meeting) { clearLocalMediaListeners(); void meeting.leave(); }
});
