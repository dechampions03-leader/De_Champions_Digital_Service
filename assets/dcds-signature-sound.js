/* DCDS Signature Sound Experience — production release candidate
 * One ambient audio controller shared across DCDS pages.
 * Default: muted. No autoplay unless the visitor previously enabled sound.
 * Cross-page navigation restores the last playback position for the same tab.
 */
(function () {
  'use strict';

  if (!document.body || document.getElementById('dcds-signature-sound-control')) return;

  var AUDIO_URL = 'https://pub-effcb85dcb2441739851bd36e448136e.r2.dev/DE%20CHAMPIONS%20MEDITATION%20.mp3';
  var ENABLED_KEY = 'dcdsSignatureSoundEnabledV1';
  var POSITION_KEY = 'dcdsSignatureSoundPositionV1';
  var enabled = false;
  var unavailable = false;
  var lastSavedSecond = -1;
  var restorePosition = 0;

  function getStorage(name) {
    try { return window[name]; } catch (_) { return null; }
  }

  var localStore = getStorage('localStorage');
  var sessionStore = getStorage('sessionStorage');

  function readStorage(storage, key, fallback) {
    try {
      if (!storage) return fallback;
      var value = storage.getItem(key);
      return value === null ? fallback : value;
    } catch (_) {
      return fallback;
    }
  }

  function writeStorage(storage, key, value) {
    try {
      if (storage) storage.setItem(key, String(value));
    } catch (_) {}
  }

  enabled = readStorage(localStore, ENABLED_KEY, '0') === '1';
  var storedPosition = Number(readStorage(sessionStore, POSITION_KEY, '0'));
  restorePosition = Number.isFinite(storedPosition) && storedPosition > 0 ? storedPosition : 0;

  var audio = document.createElement('audio');
  audio.id = 'dcds-signature-sound-audio';
  audio.preload = 'none';
  audio.loop = true;
  audio.volume = 1;
  audio.muted = true;
  audio.hidden = true;
  audio.playsInline = true;
  audio.setAttribute('aria-hidden', 'true');
  audio.setAttribute('tabindex', '-1');
  var audioLoaded = false;

  var button = document.createElement('button');
  button.id = 'dcds-signature-sound-control';
  button.type = 'button';
  button.className = 'dcds-signature-sound-control';
  button.setAttribute('aria-pressed', 'false');
  button.setAttribute('aria-label', 'Enable DCDS signature sound');
  button.title = 'Enable DCDS signature sound';

  var status = document.createElement('span');
  status.className = 'dcds-signature-sound-sr-only';
  status.setAttribute('aria-live', 'polite');
  status.textContent = 'DCDS signature sound is muted.';

  function speakerIcon(isMuted) {
    if (isMuted) {
      return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M11 5 6 9H3v6h3l5 4V5Z"></path><path d="m16 9 5 6m0-6-5 6"></path></svg>';
    }
    return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M11 5 6 9H3v6h3l5 4V5Z"></path><path d="M15.5 8.5a5 5 0 0 1 0 7"></path><path d="M18.5 5.5a9 9 0 0 1 0 13"></path></svg>';
  }

  function updateControl() {
    if (unavailable) {
      button.disabled = true;
      button.dataset.state = 'unavailable';
      button.setAttribute('aria-pressed', 'false');
      button.setAttribute('aria-label', 'DCDS signature sound is unavailable');
      button.title = 'The DCDS signature sound file is not available yet.';
      status.textContent = 'DCDS signature sound is unavailable.';
      button.innerHTML = speakerIcon(true);
      button.appendChild(status);
      return;
    }

    button.disabled = false;
    var playing = enabled && !audio.paused && !audio.muted;
    var state = playing ? 'playing' : (enabled ? 'resume' : 'muted');
    var label = playing
      ? 'Mute DCDS signature sound'
      : (enabled ? 'Resume DCDS signature sound' : 'Enable DCDS signature sound');

    button.dataset.state = state;
    button.setAttribute('aria-pressed', playing ? 'true' : 'false');
    button.setAttribute('aria-label', label);
    button.title = label;
    status.textContent = playing
      ? 'DCDS signature sound is playing.'
      : (enabled ? 'DCDS signature sound is paused. Tap to resume.' : 'DCDS signature sound is muted.');
    button.innerHTML = speakerIcon(!playing);
    button.appendChild(status);
  }

  function savePosition() {
    if (Number.isFinite(audio.currentTime) && audio.currentTime >= 0) {
      writeStorage(sessionStore, POSITION_KEY, Math.floor(audio.currentTime));
    }
  }

  function attemptPlayback() {
    if (unavailable || !enabled) return;
    if (!audioLoaded) {
      audioLoaded = true;
      // Assigning src starts the media fetch. Do not call load() here:
      // load() can reset the pending play request on mobile browsers.
      audio.src = new URL(AUDIO_URL, document.baseURI).href;
    }
    audio.muted = false;
    audio.volume = 1;

    try {
      var promise = audio.play();
      if (promise && typeof promise.then === 'function') {
        promise.then(function () {
          // The "playing" event is the authoritative UI state; this also
          // avoids showing an active speaker while the stream is buffering.
          updateControl();
        }).catch(function (error) {
          console.warn('DCDS signature audio could not start:', error);
          updateControl();
        });
      } else {
        updateControl();
      }
    } catch (error) {
      console.warn('DCDS signature audio could not start:', error);
      updateControl();
    }
  }

  audio.addEventListener('loadedmetadata', function () {
    if (restorePosition > 0 && Number.isFinite(audio.duration) && audio.duration > 0) {
      audio.currentTime = Math.min(restorePosition, Math.max(0, audio.duration - 1));
    }
    if (enabled && audio.paused) attemptPlayback();
  });

  audio.addEventListener('timeupdate', function () {
    var second = Math.floor(audio.currentTime);
    if (second >= 0 && second - lastSavedSecond >= 5) {
      lastSavedSecond = second;
      savePosition();
    }
  });

  audio.addEventListener('playing', updateControl);
  audio.addEventListener('play', updateControl);
  audio.addEventListener('pause', function () {
    savePosition();
    updateControl();
  });

  audio.addEventListener('error', function () {
    unavailable = true;
    enabled = false;
    writeStorage(localStore, ENABLED_KEY, '0');
    updateControl();
  });

  button.addEventListener('click', function () {
    if (unavailable) return;

    if (enabled && !audio.paused && !audio.muted) {
      enabled = false;
      audio.pause();
      audio.muted = true;
      writeStorage(localStore, ENABLED_KEY, '0');
      savePosition();
      updateControl();
      return;
    }

    enabled = true;
    audio.muted = false;
    writeStorage(localStore, ENABLED_KEY, '1');
    attemptPlayback();
    updateControl();
  });

  window.addEventListener('pagehide', savePosition);
  window.addEventListener('beforeunload', savePosition);

  document.body.appendChild(button);
  document.body.appendChild(audio);
  updateControl();

  // A visitor's saved preference may resume automatically where browser policy permits.
  if (enabled) attemptPlayback();
})();