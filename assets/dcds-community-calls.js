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
let callStatusClearTimer = null;
function callMessage(message, error, state) {
  const stage = $call("dcdsCallStage");
  const node = stage && !stage.hidden ? $call("dcdsCallStatus") : $call("dcdsCallPanelStatus");
  if (!node) return;
  if (callStatusClearTimer) clearTimeout(callStatusClearTimer);
  node.textContent = message || "";
  node.dataset.state = error ? "error" : (state || "info");
  node.hidden = !message;
  node.setAttribute("aria-live", error ? "assertive" : "polite");
  if (message && !error) {
    callStatusClearTimer = setTimeout(() => {
      if (node.textContent === message) { node.textContent = ""; node.hidden = true; }
    }, 3600);
  }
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
    const onAudio = () => {
      if (self.audioEnabled) startLocalSpeakingDetector();
      else { stopLocalSpeakingDetector(); applySpeakingGlow(); }
    };
    self.on("audioUpdate", onAudio);
    selfMediaHandlers = { self, onAudio };
  }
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
function formatCallDuration(totalSeconds) {
  const total = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = value => String(value).padStart(2, "0");
  return hours
    ? pad(hours) + ":" + pad(minutes) + ":" + pad(seconds)
    : pad(minutes) + ":" + pad(seconds);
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
        meta.textContent += " · " + formatCallDuration(duration);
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
    setHidden("dcdsCommunityCallPanel", true);
    setHidden("dcdsCallStage", true);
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
  if (meeting)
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
  const stageTitle = $call("dcdsCallStageTitle");
  if (stageTitle) stageTitle.textContent = callName + " · " + room.title;
  const joinLabel = $call("dcdsJoinCallLabel");
  if (joinLabel) joinLabel.textContent = "Join " + callName.toLowerCase();
  const joinButton = $call("dcdsJoinCall");
  if (joinButton) joinButton.title = "Join the live group " + callName.toLowerCase();
  const started = latest.started_at ? new Date(latest.started_at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}) : "";
  const joined = !!meeting;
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
  setHidden("dcdsRequestSpeak", !joined || isAdmin() || latest.speaking_mode === "all" || !!(localCallAccess && localCallAccess.speaker_approved) || requestPending);
  setHidden("dcdsAdminCallTools", !joined || !isAdmin());
  setHidden("dcdsAdminCallTools", !joined || !isAdmin());
  setHidden("dcdsAdminCallControls", !joined || !isAdmin());
  setHidden("dcdsManualSpeakerBox", !joined || !isAdmin());
  setHidden("dcdsRequestSpeak", !joined || isAdmin() || latest.speaking_mode === "all" ||
    !!(localCallAccess && localCallAccess.speaker_approved) || requestPending);
  if (joined) void renderSpeakerChoices();
}
async function refreshCallPanel() {
  if (refreshing) return;
  refreshing = true;
  try { await updatePanel(); }
  catch (error) { callMessage(error.message || "Call status could not be loaded.", true); }
  finally { refreshing = false; }
}
function remoteParticipants() {
  if (!meeting || !meeting.participants) return [];
  const joined = meeting.participants.joined && typeof meeting.participants.joined.toArray === "function"
    ? meeting.participants.joined.toArray()
    : typeof meeting.participants.toArray === "function" ? meeting.participants.toArray() : [];
  const selfIds = new Set([meeting.self && meeting.self.id, meeting.self && meeting.self.userId,
    meeting.self && meeting.self.customParticipantId].filter(Boolean).map(String));
  return joined.filter(person => {
    const ids = [person && person.id, person && person.userId, person && person.customParticipantId]
      .filter(Boolean).map(String);
    return ids.length && !ids.some(id => selfIds.has(id));
  });
}
let joinedParticipantHandler = null;
let leftParticipantHandler = null;
let participantAudioUpdateHandler = null;
let localRoomLeftHandler = null;
let remoteSpeakingAudioContext = null;
let remoteSpeakingEntries = new Map();
let remoteSpeakingScanTimer = null;
let localSpeakingAudioContext = null;
let localSpeakingAnalyser = null;
let localSpeakingSource = null;
let localSpeakingFrame = 0;
let localSpeakingActive = false;
let callSpeakingObserver = null;
function lockCallViewport(locked) {
  document.documentElement.classList.toggle("dcds-call-room-open", !!locked);
  document.body.classList.toggle("dcds-call-room-open", !!locked);
}
function deepFindAll(root, selector, found) {
  const output = found || new Set();
  if (!root) return output;
  try {
    if (root.matches && root.matches(selector)) output.add(root);
    if (root.querySelectorAll) {
      root.querySelectorAll(selector).forEach(node => output.add(node));
      root.querySelectorAll("*").forEach(node => {
        if (node.shadowRoot) deepFindAll(node.shadowRoot, selector, output);
      });
    }
  } catch (_) {}
  return output;
}
function participantIdentityValues(person) {
  return [person && person.id, person && person.peerId, person && person.userId,
    person && person.customParticipantId].filter(Boolean).map(String);
}
function getAudioMediaTrack(candidate) {
  if (!candidate) return null;
  if (candidate.kind === "audio" && typeof candidate.clone === "function") return candidate;
  if (candidate.mediaStreamTrack && candidate.mediaStreamTrack.kind === "audio") return candidate.mediaStreamTrack;
  if (candidate.track && candidate.track.kind === "audio") return candidate.track;
  if (typeof candidate.getAudioTracks === "function") {
    const tracks = candidate.getAudioTracks();
    return tracks && tracks.length ? tracks[0] : null;
  }
  if (candidate.stream && typeof candidate.stream.getAudioTracks === "function") {
    const tracks = candidate.stream.getAudioTracks();
    return tracks && tracks.length ? tracks[0] : null;
  }
  return null;
}
function removeRemoteSpeakingDetector(participantId) {
  const entry = remoteSpeakingEntries.get(String(participantId));
  if (!entry) return;
  try { entry.source.disconnect(); } catch (_) {}
  try { entry.analyser.disconnect(); } catch (_) {}
  remoteSpeakingEntries.delete(String(participantId));
}
function attachRemoteSpeakingDetector(participant, audioUpdate) {
  if (!participant || !participant.id) return;
  const id = String(participant.id);
  const audioEnabled = audioUpdate && typeof audioUpdate.audioEnabled === "boolean"
    ? audioUpdate.audioEnabled
    : participant.audioEnabled;
  const audioTrack = audioUpdate && audioUpdate.audioTrack || participant.audioTrack;
  const track = audioEnabled === false ? null : getAudioMediaTrack(audioTrack);
  if (!track || track.readyState === "ended") {
    removeRemoteSpeakingDetector(id);
    applySpeakingGlow();
    return;
  }
  const existing = remoteSpeakingEntries.get(id);
  if (existing && existing.track === track) return;
  removeRemoteSpeakingDetector(id);
  if (!window.MediaStream || !(window.AudioContext || window.webkitAudioContext)) return;
  try {
    if (!remoteSpeakingAudioContext || remoteSpeakingAudioContext.state === "closed") {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      remoteSpeakingAudioContext = new AudioContextClass();
    }
    const analyser = remoteSpeakingAudioContext.createAnalyser();
    analyser.fftSize = 512;
    const source = remoteSpeakingAudioContext.createMediaStreamSource(new MediaStream([track]));
    source.connect(analyser);
    remoteSpeakingEntries.set(id, {
      participant,
      track,
      source,
      analyser,
      samples: new Float32Array(analyser.fftSize),
      activeFrames: 0,
      speaking: false
    });
    remoteSpeakingAudioContext.resume().catch(error => {
      console.info("DCDS remote speaking detector could not resume:", error);
    });
  } catch (error) {
    removeRemoteSpeakingDetector(id);
    console.info("DCDS remote speaking detector unavailable for participant:", id, error);
  }
}
function scanRemoteSpeakingLevels() {
  let changed = false;
  for (const [id, entry] of remoteSpeakingEntries) {
    if (!entry.track || entry.track.readyState === "ended" || entry.participant.audioEnabled === false) {
      removeRemoteSpeakingDetector(id);
      changed = true;
      continue;
    }
    try {
      entry.analyser.getFloatTimeDomainData(entry.samples);
      let energy = 0;
      for (let i = 0; i < entry.samples.length; i++) energy += entry.samples[i] * entry.samples[i];
      const rms = Math.sqrt(energy / entry.samples.length);
      const wasSpeaking = entry.speaking;
      entry.activeFrames = rms > 0.035
        ? Math.min(5, entry.activeFrames + 1)
        : Math.max(0, entry.activeFrames - 1);
      entry.speaking = entry.activeFrames >= 2;
      if (entry.speaking !== wasSpeaking) changed = true;
    } catch (_) {
      removeRemoteSpeakingDetector(id);
      changed = true;
    }
  }
  if (changed) applySpeakingGlow();
}
function applySpeakingGlow() {
  if (!meetingElement || !meeting) return;
  const activeIds = new Set();
  if (localSpeakingActive && meeting.self) {
    participantIdentityValues(meeting.self).forEach(id => activeIds.add(id));
  }
  for (const entry of remoteSpeakingEntries.values()) {
    if (entry.speaking) participantIdentityValues(entry.participant).forEach(id => activeIds.add(id));
  }
  const nativeMeetingRoot = meetingElement.shadowRoot || meetingElement;
  const tiles = new Set([
    ...deepFindAll(nativeMeetingRoot, "rtk-participant-tile"),
    ...deepFindAll(nativeMeetingRoot, "rtk-audio-tile")
  ]);
  tiles.forEach(tile => {
    const participant = tile.participant || tile.peer || null;
    const speaking = participantIdentityValues(participant).some(id => activeIds.has(id));
    deepFindAll(tile.shadowRoot || tile, "rtk-avatar").forEach(avatar => {
      avatar.classList.toggle("dcds-active-speaker-avatar", speaking);
      avatar.style.borderRadius = "50%";
      avatar.style.boxShadow = speaking ? "0 0 0 4px #70e0ac, 0 0 18px 7px #70e0acb8" : "";
      avatar.style.animation = speaking ? "dcds-avatar-speaking-glow 1.15s ease-in-out infinite" : "";
    });
  });
}
function stopLocalSpeakingDetector() {
  if (localSpeakingFrame) cancelAnimationFrame(localSpeakingFrame);
  localSpeakingFrame = 0;
  localSpeakingActive = false;
  localSpeakingAnalyser = null;
  localSpeakingSource = null;
  if (localSpeakingAudioContext) {
    const audioContext = localSpeakingAudioContext;
    localSpeakingAudioContext = null;
    audioContext.close().catch(() => {});
  }
}
function startLocalSpeakingDetector() {
  stopLocalSpeakingDetector();
  const candidate = meeting && meeting.self && meeting.self.audioTrack;
  const track = candidate && candidate.kind === "audio" ? candidate :
    candidate && candidate.mediaStreamTrack && candidate.mediaStreamTrack.kind === "audio" ? candidate.mediaStreamTrack :
    candidate && candidate.track && candidate.track.kind === "audio" ? candidate.track : null;
  if (!track || !window.MediaStream || !(window.AudioContext || window.webkitAudioContext)) return;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    localSpeakingAudioContext = new AudioContextClass();
    localSpeakingAnalyser = localSpeakingAudioContext.createAnalyser();
    localSpeakingAnalyser.fftSize = 512;
    localSpeakingSource = localSpeakingAudioContext.createMediaStreamSource(new MediaStream([track]));
    localSpeakingSource.connect(localSpeakingAnalyser);
    const samples = new Float32Array(localSpeakingAnalyser.fftSize);
    let activeFrames = 0;
    const draw = () => {
      if (!localSpeakingAnalyser || !meeting) return;
      localSpeakingAnalyser.getFloatTimeDomainData(samples);
      let energy = 0;
      for (let i = 0; i < samples.length; i++) energy += samples[i] * samples[i];
      const rms = Math.sqrt(energy / samples.length);
      activeFrames = rms > 0.045 ? Math.min(5, activeFrames + 1) : Math.max(0, activeFrames - 1);
      localSpeakingActive = activeFrames >= 2;
      const now = performance.now();
      if (!draw.lastPaintAt || now - draw.lastPaintAt >= 120) {
        draw.lastPaintAt = now;
        applySpeakingGlow();
      }
      localSpeakingFrame = requestAnimationFrame(draw);
    };
    localSpeakingAudioContext.resume().catch(() => {});
    draw();
  } catch (error) {
    console.info("DCDS local speaking glow unavailable:", error);
    stopLocalSpeakingDetector();
  }
}
function clearActiveSpeakerGlow() {
  const joined = meeting && meeting.participants && meeting.participants.joined;
  if (callSpeakingObserver) { callSpeakingObserver.disconnect(); callSpeakingObserver = null; }
  if (joined) {
    if (joinedParticipantHandler) {
      try { joined.off("participantJoined", joinedParticipantHandler); } catch (_) {}
    }
    if (leftParticipantHandler) {
      try { joined.off("participantLeft", leftParticipantHandler); } catch (_) {}
    }
    if (participantAudioUpdateHandler) {
      try { joined.off("audioUpdate", participantAudioUpdateHandler); } catch (_) {}
    }
  }
  if (localRoomLeftHandler && meeting && meeting.self) {
    try { meeting.self.off("roomLeft", localRoomLeftHandler); } catch (_) {}
  }
  joinedParticipantHandler = null;
  leftParticipantHandler = null;
  participantAudioUpdateHandler = null;
  localRoomLeftHandler = null;
  stopLocalSpeakingDetector();
  if (remoteSpeakingScanTimer) clearInterval(remoteSpeakingScanTimer);
  remoteSpeakingScanTimer = null;
  for (const id of [...remoteSpeakingEntries.keys()]) removeRemoteSpeakingDetector(id);
  if (remoteSpeakingAudioContext) {
    const audioContext = remoteSpeakingAudioContext;
    remoteSpeakingAudioContext = null;
    audioContext.close().catch(() => {});
  }
}
function attachActiveSpeakerGlow() {
  clearActiveSpeakerGlow();
  if (!meeting || !meetingElement) return;
  const joined = meeting.participants && meeting.participants.joined;
  if (joined) {
    joinedParticipantHandler = participant => {
      attachRemoteSpeakingDetector(participant);
      applySpeakingGlow();
    };
    leftParticipantHandler = participant => {
      if (participant && participant.id) removeRemoteSpeakingDetector(participant.id);
      applySpeakingGlow();
    };
    participantAudioUpdateHandler = (participant, audioUpdate) => {
      attachRemoteSpeakingDetector(participant, audioUpdate);
      applySpeakingGlow();
    };
    try { joined.on("participantJoined", joinedParticipantHandler); } catch (_) {}
    try { joined.on("participantLeft", leftParticipantHandler); } catch (_) {}
    try { joined.on("audioUpdate", participantAudioUpdateHandler); } catch (_) {}
    const participants = typeof joined.toArray === "function" ? joined.toArray() : [];
    participants.forEach(attachRemoteSpeakingDetector);
  }
  localRoomLeftHandler = () => { void handleNativeRoomLeft(); };
  try { meeting.self.on("roomLeft", localRoomLeftHandler); } catch (_) {}
  if (meeting.self && meeting.self.audioEnabled) startLocalSpeakingDetector();
  if (window.MutationObserver) {
    const observationRoot = meetingElement.shadowRoot || meetingElement;
    callSpeakingObserver = new MutationObserver(() => applySpeakingGlow());
    callSpeakingObserver.observe(observationRoot, { childList: true, subtree: true });
  }
  if (remoteSpeakingScanTimer) clearInterval(remoteSpeakingScanTimer);
  remoteSpeakingScanTimer = setInterval(scanRemoteSpeakingLevels, 100);
}
async function renderSpeakerChoices() {
  const root = $call("dcdsCallSpeakerChoices");
  const context = ctx();
  if (!root || !meeting || !isAdmin() || !activeCall || !context) return;
  root.replaceChildren();
  const people = remoteParticipants();
  const statusResult = await context.db.from("dcds_community_call_participants")
    .select("user_id,speaker_approved,speaker_requested_at").eq("call_id", activeCall.id);
  const statusByUser = new Map((!statusResult.error && statusResult.data || []).map(item => [String(item.user_id), item]));
  if (!people.length) {
    const empty = document.createElement("p");
    empty.className = "small";
    empty.textContent = "Other group members will appear here when they join.";
    root.append(empty);
    return;
  }
  for (const person of people) {
    const userId = String(person.customParticipantId || person.userId || person.id || "");
    const label = document.createElement("label");
    label.className = "dcds-call-speaker-choice";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.value = userId;
    box.dataset.speakerId = userId;
    const name = document.createElement("span");
    const status = statusByUser.get(userId);
    const statusText = status && status.speaker_approved ? "Approved to speak" :
      status && status.speaker_requested_at ? "Requested to speak" :
      person.stageStatus === "REQUESTED_TO_JOIN_STAGE" ? "Requested to speak" : "Waiting for approval";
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
    clearActiveSpeakerGlow();
    try { await meeting.leave(); } catch (_) {}
    meeting = null;
  }
  meetingElement = $call("dcdsRealtimeKitMeeting");
  if (!meetingElement) throw new Error("The full-screen DCDS call room is not available.");
  if (callInfo && callInfo.call) activeCall = callInfo.call;
  localCallAccess = callInfo && !callInfo.is_admin ? {
    speaker_approved: !!callInfo.speaker_approved,
    speaker_requested_at: callInfo.speaker_requested_at || null
  } : null;
  meeting = await RealtimeKitClient.init({ authToken, defaults: { audio: false, video: false } });
  attachLocalMediaListeners();
  setHidden("dcdsCallStage", false);
  lockCallViewport(true);
  setHidden("dcdsJoinCall", true);
  setHidden("dcdsAdminCallTools", !callInfo.is_admin);
  setHidden("dcdsAdminCallControls", !callInfo.is_admin);
  setHidden("dcdsManualSpeakerBox", !callInfo.is_admin);
  callMessage("Connecting to the group call…");

  try {
    await meeting.join();
  } catch (error) {
    clearLocalMediaListeners();
    clearActiveSpeakerGlow();
    try { await meeting.leave(); } catch (_) {}
    meeting = null;
    if (meetingElement) meetingElement.meeting = null;
    setHidden("dcdsCallStage", true);
    lockCallViewport(false);
    setHidden("dcdsJoinCall", false);
    setHidden("dcdsRequestSpeak", true);
    setHidden("dcdsAdminCallTools", true);
    throw new Error("The group call could not connect: " +
      (error && error.message ? error.message : "RealtimeKit did not complete the room join."));
  }

  // RealtimeKit owns its native full-screen participants, live clock, speaker/device menu and control bar.
  meetingElement.meeting = meeting;
  setHidden("dcdsRequestSpeak", !callInfo.is_admin &&
    !(activeCall && activeCall.speaking_mode === "all") &&
    !(localCallAccess && localCallAccess.speaker_approved));
  setHidden("dcdsAdminCallTools", !callInfo.is_admin);
  setHidden("dcdsAdminCallControls", !callInfo.is_admin);
  setHidden("dcdsManualSpeakerBox", !callInfo.is_admin);
  attachActiveSpeakerGlow();
  callMessage("Connected to the group call.");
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
    await initMeeting(result.auth_token, { ...result, call: result.call, is_admin: true, call_type: type });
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
function finishLeavingCall(message) {
  if (speakerRefreshTimer) clearInterval(speakerRefreshTimer);
  speakerRefreshTimer = null;
  clearLocalMediaListeners();
  clearActiveSpeakerGlow();
  meeting = null;
  localCallAccess = null;
  if (meetingElement) { try { meetingElement.meeting = null; } catch (_) {} }
  setHidden("dcdsCallStage", true);
  lockCallViewport(false);
  setHidden("dcdsJoinCall", false);
  setHidden("dcdsRequestSpeak", true);
  setHidden("dcdsAdminCallTools", true);
  setHidden("dcdsAdminCallControls", true);
  setHidden("dcdsManualSpeakerBox", true);
  callMessage(message || "You left the group call.");
  void refreshCallPanel();
}
async function handleNativeRoomLeft() {
  if (meeting) finishLeavingCall("You left the group call.");
}
async function leaveCall() {
  if (!meeting) return;
  const current = meeting;
  try { await current.leave(); } catch (_) {}
  finishLeavingCall("You left the call. The room may still be live for other members.");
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
    callUiReady = !!(RealtimeKitClient && typeof RealtimeKitClient.init === "function" &&
      window.customElements && customElements.get("rtk-meeting"));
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
  if (speakerRefreshTimer) clearInterval(speakerRefreshTimer);
  if (meeting) {
    clearLocalMediaListeners();
    clearActiveSpeakerGlow();
    if (meetingElement) meetingElement.meeting = null;
    void meeting.leave();
  }
});
