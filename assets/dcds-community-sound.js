/* DCDS Community Sound Identity
 * DCDS Soft Glass Chime message identity, with the established call signature and hang-up cue.
 * Sounds respect the saved in-app controls and browser/device policies.
 */
(function () {
  "use strict";
  if (window.DCDSCommunitySound) return;

  const STORAGE_KEY = "dcdsCommunitySoundSettingsV1";
  const DEFAULTS = Object.freeze({ enabled: true, outgoing: true, incoming: true, calls: true, vibrate: true });
  let settings = readSettings();
  let audioContext = null;
  let ringtoneTimer = 0;
  let ringtoneCallId = "";
  let activeOverlay = null;
  let activeOverlayCallId = "";

  function readSettings() {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      return { ...DEFAULTS, ...(value && typeof value === "object" ? value : {}) };
    } catch (_) { return { ...DEFAULTS }; }
  }
  function saveSettings() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch (_) {}
    syncSettingControls();
  }
  function audio() {
    if (audioContext) return audioContext;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    try { audioContext = new AudioCtor(); } catch (_) { return null; }
    return audioContext;
  }
  function unlockAudio() {
    const ctx = audio();
    if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
  }
  function vibrate(pattern) {
    if (settings.enabled && settings.vibrate && typeof navigator.vibrate === "function") {
      try { navigator.vibrate(pattern); } catch (_) {}
    }
  }
  function note(frequency, start, duration, volume, wave, detune) {
    const ctx = audio();
    if (!ctx || ctx.state !== "running") return;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const peak = Math.max(0.0001, Number(volume) || 0.04);
    const attack = Math.min(0.045, duration * 0.16);
    const release = Math.min(0.38, duration * 0.48);
    oscillator.type = wave || "sine";
    oscillator.frequency.setValueAtTime(frequency, start);
    if (detune) oscillator.detune.setValueAtTime(detune, start);
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(3600, start);
    filter.Q.setValueAtTime(0.45, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + attack);
    gain.gain.setValueAtTime(peak * 0.68, start + Math.max(attack + 0.01, duration - release));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.025);
    oscillator.onended = () => { try { oscillator.disconnect(); filter.disconnect(); gain.disconnect(); } catch (_) {} };
  }
  function chime(frequency, start, duration, volume) {
    note(frequency, start, duration, volume, "sine");
    note(frequency * 2.002, start + 0.004, duration * 0.54, volume * 0.18, "sine");
    note(frequency * 3.01, start + 0.006, duration * 0.27, volume * 0.055, "sine");
  }
  // Short, bell-like partials with a quick attack and natural decay. These are
  // intentionally quieter and less melodic than the previous playful message tones.
  function glassTone(frequency, start, duration, volume) {
    const ctx = audio();
    if (!ctx || ctx.state !== "running") return;
    const partials = [
      { ratio: 1, level: 1, decay: 1 },
      { ratio: 2.76, level: 0.20, decay: 0.68 },
      { ratio: 4.08, level: 0.055, decay: 0.42 }
    ];
    partials.forEach((partial) => {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      const end = start + duration * partial.decay;
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(frequency * partial.ratio, start);
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(5200, start);
      filter.Q.setValueAtTime(0.35, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume * partial.level), start + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      oscillator.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start(start);
      oscillator.stop(end + 0.025);
      oscillator.onended = () => {
        try { oscillator.disconnect(); filter.disconnect(); gain.disconnect(); } catch (_) {}
      };
    });
  }

  function playPhrase(kind) {
    const ctx = audio();
    if (!ctx) return;
    if (ctx.state === "suspended") { ctx.resume().catch(() => {}); return; }
    const now = ctx.currentTime + 0.025;
    if (kind === "sent") {
      // A single, quiet glass tick: a discreet acknowledgement, not a melody.
      glassTone(987.77, now, 0.14, 0.025);
      return;
    }
    if (kind === "received") {
      // A warm two-note glass chime, under 400 ms from first note to decay.
      glassTone(783.99, now, 0.23, 0.038);
      glassTone(1046.50, now + 0.105, 0.24, 0.030);
      return;
    }
    if (kind === "group") {
      // A slightly lower signature so busy group activity is distinguishable.
      glassTone(698.46, now, 0.22, 0.036);
      glassTone(932.33, now + 0.105, 0.25, 0.030);
      return;
    }
    if (kind === "connected") {
      chime(659.25, now, 0.3, 0.06);
      chime(987.77, now + 0.11, 0.36, 0.055);
      return;
    }
    if (kind === "ended") {
      chime(659.25, now, 0.22, 0.055);
      chime(493.88, now + 0.13, 0.28, 0.05);
      note(392.00, now + 0.27, 0.34, 0.024, "sine");
    }
  }
  function playCallPhrase() {
    const ctx = audio();
    if (!ctx || ctx.state !== "running") return;
    const now = ctx.currentTime + 0.025;
    const chords = [
      [392.00, 493.88, 587.33],
      [440.00, 554.37, 659.25],
      [493.88, 587.33, 739.99],
      [440.00, 554.37, 659.25]
    ];
    chords.forEach((chord, index) => {
      const at = now + index * 0.43;
      note(chord[0] / 2, at, 1.38, 0.025, "sine");
      note(chord[0], at, 0.82, 0.034, "triangle");
      note(chord[1], at + 0.012, 0.78, 0.027, "sine");
      note(chord[2], at + 0.035, 0.68, 0.047, "sine");
    });
    [784, 880, 987.77, 880].forEach((frequency, index) => chime(frequency, now + index * 0.43 + 0.035, 0.66, 0.045));
    vibrate([220, 90, 220]);
  }
  function play(kind) {
    if (!settings.enabled) return false;
    if (kind === "sent" && !settings.outgoing) return false;
    if ((kind === "received" || kind === "group") && !settings.incoming) return false;
    if ((kind === "call" || kind === "ended") && !settings.calls) return false;
    if (kind === "call") {
      playCallPhrase();
      return true;
    }
    playPhrase(kind);
    if (kind === "received") vibrate([55]);
    else if (kind === "group") vibrate([65, 35, 45]);
    return true;
  }
  function startRingtone(callId) {
    const id = String(callId || "dcds-call");
    if (!settings.enabled || !settings.calls) return;
    if (ringtoneCallId === id && ringtoneTimer) return;
    stopRingtone();
    ringtoneCallId = id;
    unlockAudio();
    playCallPhrase();
    ringtoneTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") playCallPhrase();
    }, 3900);
  }
  function stopRingtone(callId) {
    if (callId && ringtoneCallId && String(callId) !== ringtoneCallId) return;
    if (ringtoneTimer) window.clearInterval(ringtoneTimer);
    ringtoneTimer = 0;
    ringtoneCallId = "";
    try { if (navigator.vibrate) navigator.vibrate(0); } catch (_) {}
  }
  function ensureSettingsStyle() {
    if (document.getElementById("dcds-community-sound-style")) return;
    const style = document.createElement("style");
    style.id = "dcds-community-sound-style";
    style.textContent =
      ".dcds-sound-settings{display:grid;gap:10px;margin-top:10px}" +
      ".dcds-sound-setting{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 10px;border:1px solid #e8def0;border-radius:11px;background:#fff;color:#43205f;font:700 11px 'DM Sans',sans-serif}" +
      ".dcds-sound-setting span{min-width:0;line-height:1.4}" +
      ".dcds-sound-setting input{width:19px;height:19px;flex:0 0 19px;accent-color:#6e28a8}" +
      ".dcds-sound-tests{display:flex;gap:7px;flex-wrap:wrap}" +
      ".dcds-sound-tests button{border:1px solid #e3d4ef;border-radius:999px;padding:8px 11px;background:#f7f0fc;color:#542078;font:800 10px 'DM Sans',sans-serif;cursor:pointer}" +
      ".dcds-incoming-call-card{position:fixed;left:50%;bottom:calc(14px + env(safe-area-inset-bottom));z-index:2147483646;transform:translateX(-50%);width:min(470px,calc(100vw - 24px));padding:17px;border:1px solid #e9d18d;border-radius:21px;background:radial-gradient(circle at 100% 0,#5a2884 0,transparent 48%),linear-gradient(145deg,#241039,#170c25);color:#fff;box-shadow:0 18px 55px rgba(16,5,29,.4);font-family:'DM Sans',sans-serif;animation:dcdsCallPop .28s cubic-bezier(.2,.8,.2,1)}" +
      ".dcds-incoming-call-card[hidden]{display:none!important}" +
      ".dcds-incoming-call-top{display:flex;align-items:center;gap:12px}" +
      ".dcds-incoming-call-mark{display:grid;place-items:center;width:48px;height:48px;flex:0 0 48px;border:1px solid #e8cf8c;border-radius:15px;background:linear-gradient(145deg,#8c42d0,#4c1678);font:800 25px 'Playfair Display',serif}" +
      ".dcds-incoming-call-copy{min-width:0;flex:1}" +
      ".dcds-incoming-call-kicker{display:block;color:#f2d98e;font-size:9px;font-weight:900;letter-spacing:.15em}" +
      ".dcds-incoming-call-title{display:block;margin-top:3px;font-size:15px;font-weight:850;overflow-wrap:anywhere}" +
      ".dcds-incoming-call-subtitle{display:block;margin-top:3px;color:#e2d6ee;font-size:11px;line-height:1.4}" +
      ".dcds-incoming-call-actions{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:16px}" +
      ".dcds-incoming-call-actions button{min-height:46px;border:0;border-radius:13px;color:#fff;font:850 12px 'DM Sans',sans-serif;cursor:pointer}" +
      ".dcds-incoming-answer{background:linear-gradient(135deg,#27a85c,#167c42);box-shadow:0 5px 14px #0d70384a}" +
      ".dcds-incoming-decline{background:linear-gradient(135deg,#d94d58,#a92437);box-shadow:0 5px 14px #8c1f3440}" +
      ".dcds-incoming-call-note{min-height:15px;margin:9px 2px 0;color:#ddcfee;font-size:10px;text-align:center}" +
      "@keyframes dcdsCallPop{from{opacity:0;transform:translate(-50%,14px) scale(.98)}to{opacity:1;transform:translate(-50%,0) scale(1)}}" +
      "@media(prefers-reduced-motion:reduce){.dcds-incoming-call-card{animation:none}}";
    document.head.appendChild(style);
  }
  function showIncomingCall(options) {
    const value = options && typeof options === "object" ? options : {};
    const callId = String(value.callId || "");
    if (!callId || !settings.enabled || !settings.calls) return;
    if (activeOverlayCallId === callId && activeOverlay) return;
    hideIncomingCall();
    ensureSettingsStyle();
    const card = document.createElement("section");
    card.className = "dcds-incoming-call-card";
    card.setAttribute("role", "alertdialog");
    card.setAttribute("aria-label", "Incoming DCDS group call");
    card.innerHTML = [
      '<div class="dcds-incoming-call-top">',
      '<span class="dcds-incoming-call-mark" aria-hidden="true">D</span>',
      '<span class="dcds-incoming-call-copy">',
      '<span class="dcds-incoming-call-kicker">DCDS · INCOMING GROUP CALL</span>',
      '<strong class="dcds-incoming-call-title"></strong>',
      '<span class="dcds-incoming-call-subtitle"></span>',
      '</span></div>',
      '<div class="dcds-incoming-call-actions">',
      '<button type="button" class="dcds-incoming-answer">Answer call</button>',
      '<button type="button" class="dcds-incoming-decline">Dismiss</button>',
      '</div>',
      '<p class="dcds-incoming-call-note" aria-live="polite">Your microphone and camera remain off until you choose to enable them.</p>'
    ].join("");
    card.querySelector(".dcds-incoming-call-title").textContent =
      value.callType === "video" ? "Incoming video call" : "Incoming voice call";
    card.querySelector(".dcds-incoming-call-subtitle").textContent = String(value.roomTitle || "Your DCDS group");
    const answer = card.querySelector(".dcds-incoming-answer");
    const dismiss = card.querySelector(".dcds-incoming-decline");
    answer.addEventListener("click", async () => {
      answer.disabled = true;
      dismiss.disabled = true;
      const noteEl = card.querySelector(".dcds-incoming-call-note");
      noteEl.textContent = "Opening your DCDS call…";
      stopRingtone(callId);
      try {
        if (typeof value.onAnswer === "function") await value.onAnswer();
        hideIncomingCall(callId);
      } catch (error) {
        answer.disabled = false;
        dismiss.disabled = false;
        noteEl.textContent = String(error && error.message || "The call could not be opened. Tap Answer to try again.");
        startRingtone(callId);
      }
    });
    dismiss.addEventListener("click", () => hideIncomingCall(callId));
    document.body.appendChild(card);
    activeOverlay = card;
    activeOverlayCallId = callId;
    startRingtone(callId);
  }
  function hideIncomingCall(callId) {
    if (callId && activeOverlayCallId && String(callId) !== activeOverlayCallId) {
      stopRingtone(callId);
      return;
    }
    stopRingtone(activeOverlayCallId || undefined);
    if (activeOverlay && activeOverlay.isConnected) activeOverlay.remove();
    activeOverlay = null;
    activeOverlayCallId = "";
  }
  function syncSettingControls() {
    document.querySelectorAll("[data-dcds-sound-pref]").forEach((input) => {
      const key = input.getAttribute("data-dcds-sound-pref");
      if (Object.prototype.hasOwnProperty.call(settings, key)) input.checked = !!settings[key];
    });
  }
  function bindSettings() {
    ensureSettingsStyle();
    syncSettingControls();
    document.querySelectorAll("[data-dcds-sound-pref]").forEach((input) => {
      if (input.dataset.dcdsSoundBound === "1") return;
      input.dataset.dcdsSoundBound = "1";
      input.addEventListener("change", () => {
        const key = input.getAttribute("data-dcds-sound-pref");
        if (!Object.prototype.hasOwnProperty.call(DEFAULTS, key)) return;
        settings[key] = !!input.checked;
        saveSettings();
        if (!settings.enabled || !settings.calls) stopRingtone();
      });
    });
    document.querySelectorAll("[data-dcds-sound-test]").forEach((button) => {
      if (button.dataset.dcdsSoundBound === "1") return;
      button.dataset.dcdsSoundBound = "1";
      button.addEventListener("click", () => {
        unlockAudio();
        const kind = button.getAttribute("data-dcds-sound-test");
        if (kind === "ring") {
          startRingtone("dcds-preview");
          window.setTimeout(() => stopRingtone("dcds-preview"), 5200);
        } else play(kind || "received");
      });
    });
    if (!document.documentElement.dataset.dcdsSoundUnlockBound) {
      document.documentElement.dataset.dcdsSoundUnlockBound = "1";
      document.addEventListener("pointerdown", unlockAudio, { capture: true, passive: true });
      document.addEventListener("keydown", unlockAudio, { capture: true });
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") unlockAudio();
      });
    }
  }

  window.DCDSCommunitySound = Object.freeze({
    play, startRingtone, stopRingtone, showIncomingCall, hideIncomingCall,
    bindSettings, getSettings: () => ({ ...settings })
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindSettings, { once: true });
  else bindSettings();
})();