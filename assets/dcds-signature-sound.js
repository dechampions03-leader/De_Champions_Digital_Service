/* DCDS Signature Sound Experience — continuous cross-page resume.
 * Default: muted. A saved opt-in resumes automatically where browser policy allows.
 * Full document navigation still replaces the HTMLAudioElement; this controller
 * preloads early and restores the exact saved position before resuming playback.
 */
(function () {
  'use strict';

  if (!document.body || document.getElementById('dcds-signature-sound-control')) return;
  // The persistent top-level DCDS shell owns the one shared player. Pages inside
  // its iframe must not create a second player that would pause on navigation.
  if (window.top !== window.self) return;

  var AUDIO_URL = 'https://pub-effcb85dcb2441739851bd36e448136e.r2.dev/DCDS-OFFICIAL-ANTHEM.mp3/DCDS%20ANTHEM/DREAMS%20BEGIN%20AT%20DCDS%20(1).mp3';
  var AUDIO_ORIGIN = 'https://pub-effcb85dcb2441739851bd36e448136e.r2.dev';
  var ENABLED_KEY = 'dcdsSignatureSoundEnabledV1';
  var POSITION_KEY = 'dcdsOfficialAnthemPositionV1';
  var enabled = false;
  var unavailable = false;
  var lastSavedSecond = -1;
  var restorePosition = 0;
  var audioLoaded = false;
  var audioMetadataReady = false;
  var restoreApplied = false;
  var playRequested = false;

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

  // Start the connection early. The media itself is preloaded only when the
  // visitor has explicitly enabled the soundtrack.
  try {
    if (document.head && !document.querySelector('link[data-dcds-audio-preconnect]')) {
      var preconnect = document.createElement('link');
      preconnect.rel = 'preconnect';
      preconnect.href = AUDIO_ORIGIN;
      preconnect.crossOrigin = 'anonymous';
      preconnect.setAttribute('data-dcds-audio-preconnect', '');
      document.head.appendChild(preconnect);
    }
  } catch (_) {}

  var audio = document.createElement('audio');
  audio.id = 'dcds-signature-sound-audio';
  audio.preload = enabled ? 'auto' : 'none';
  audio.loop = true;
  audio.volume = 1;
  audio.muted = true;
  audio.hidden = true;
  audio.playsInline = true;
  audio.setAttribute('aria-hidden', 'true');
  audio.setAttribute('tabindex', '-1');

  var button = document.createElement('button');
  button.id = 'dcds-signature-sound-control';
  button.type = 'button';
  button.className = 'dcds-signature-sound-control';
  button.setAttribute('aria-pressed', 'false');
  button.setAttribute('aria-label', 'Enable DCDS official anthem');
  button.title = 'Enable DCDS official anthem';

  var status = document.createElement('span');
  status.className = 'dcds-signature-sound-sr-only';
  status.setAttribute('aria-live', 'polite');
  status.textContent = 'DCDS official anthem is muted.';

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
      button.setAttribute('aria-label', 'DCDS official anthem is unavailable');
      button.title = 'The DCDS official anthem file is not available yet.';
      status.textContent = 'DCDS official anthem is unavailable.';
      button.innerHTML = speakerIcon(true);
      button.appendChild(status);
      return;
    }

    button.disabled = false;
    var playing = enabled && !audio.paused && !audio.muted;
    var state = playing ? 'playing' : (enabled ? 'resume' : 'muted');
    var label = playing
      ? 'Mute DCDS official anthem'
      : (enabled ? 'Resume DCDS official anthem' : 'Enable DCDS official anthem');

    button.dataset.state = state;
    button.setAttribute('aria-pressed', playing ? 'true' : 'false');
    button.setAttribute('aria-label', label);
    button.title = label;
    status.textContent = playing
      ? 'DCDS official anthem is playing.'
      : (enabled ? 'DCDS official anthem is preparing or paused. Tap to resume.' : 'DCDS official anthem is muted.');
    button.innerHTML = speakerIcon(!playing);
    button.appendChild(status);
  }

  function savePosition() {
    if (Number.isFinite(audio.currentTime) && audio.currentTime >= 0) {
      // Keep milliseconds so a page transition does not jump back by several seconds.
      writeStorage(sessionStore, POSITION_KEY, audio.currentTime.toFixed(3));
    }
  }

  function playWhenPositionIsRestored() {
    if (unavailable || !enabled || !playRequested || !audioMetadataReady) return;

    if (!restoreApplied) {
      restoreApplied = true;
      var target = restorePosition;
      restorePosition = 0;

      if (target > 0 && Number.isFinite(audio.duration) && audio.duration > 0) {
        target = Math.min(target, Math.max(0, audio.duration - 0.5));
        if (Math.abs(audio.currentTime - target) > 0.75) {
          try {
            audio.currentTime = target;
            if (audio.seeking) {
              updateControl();
              return;
            }
          } catch (error) {
            console.warn('DCDS signature audio could not restore its last position:', error);
          }
        }
      }
    }

    if (audio.seeking) return;
    playRequested = false;
    audio.muted = false;
    audio.volume = 1;

    try {
      var promise = audio.play();
      if (promise && typeof promise.then === 'function') {
        promise.then(updateControl).catch(function (error) {
          console.warn('DCDS signature audio could not resume:', error);
          updateControl();
        });
      } else {
        updateControl();
      }
    } catch (error) {
      console.warn('DCDS signature audio could not resume:', error);
      updateControl();
    }
  }

  function prepareAudio() {
    if (audioLoaded) return;
    audioLoaded = true;
    audio.preload = 'auto';
    // Setting src starts loading as soon as this page is ready; do not call
    // load(), which can cancel a pending play request on mobile browsers.
    audio.src = new URL(AUDIO_URL, document.baseURI).href;
  }

  function attemptPlayback() {
    if (unavailable || !enabled) return;
    playRequested = true;
    prepareAudio();
    audio.muted = false;
    audio.volume = 1;

    if (audio.readyState >= 1) {
      audioMetadataReady = true;
      playWhenPositionIsRestored();
    } else {
      updateControl();
    }
  }

  audio.addEventListener('loadedmetadata', function () {
    audioMetadataReady = true;
    playWhenPositionIsRestored();
  });

  // Wait for the seek to finish before starting playback. This prevents a
  // brief restart from the beginning before the saved position is restored.
  audio.addEventListener('seeked', function () {
    playWhenPositionIsRestored();
  });

  audio.addEventListener('timeupdate', function () {
    var second = Math.floor(audio.currentTime);
    if (second >= 0 && second !== lastSavedSecond) {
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
    playRequested = false;
    writeStorage(localStore, ENABLED_KEY, '0');
    updateControl();
  });

  button.addEventListener('click', function () {
    if (unavailable) return;

    if (enabled && !audio.paused && !audio.muted) {
      enabled = false;
      playRequested = false;
      audio.pause();
      audio.muted = true;
      audio.preload = 'metadata';
      writeStorage(localStore, ENABLED_KEY, '0');
      savePosition();
      updateControl();
      return;
    }

    enabled = true;
    writeStorage(localStore, ENABLED_KEY, '1');
    attemptPlayback();
    updateControl();
  });

  window.addEventListener('pagehide', savePosition);
  window.addEventListener('beforeunload', savePosition);



  // Invisible clear-space tracker. The speaker stays anchored in one fixed
  // viewport position; after scrolling stops, it fades out only when visible
  // text or a control sits beneath it, and fades back in when space is clear.
  function installCollisionAwareVisibility() {
    var frame = document.getElementById('dcdsAppFrame');
    var observedDoc = null;
    var pageObserver = null;
    var shellObserver = null;
    var scanTimer = null;
    var lastHidden = null;
    var selector = 'button,a[href],input,select,textarea,[role="button"],[role="tab"],[role="menuitem"]';
    var mediaSelector = 'img,video,iframe,object,embed';

    function pageContext() {
      try {
        if (frame && frame.contentDocument && frame.contentWindow &&
            frame.contentWindow.location.origin === window.location.origin) {
          return {doc:frame.contentDocument,win:frame.contentWindow,rect:frame.getBoundingClientRect()};
        }
      } catch (_) {}
      return {
        doc:document,
        win:window,
        rect:{left:0,top:0,width:window.innerWidth,height:window.innerHeight}
      };
    }

    function mappedRect(rect,page,scaleX,scaleY) {
      var left=(page.rect.left||0)+rect.left*scaleX;
      var top=(page.rect.top||0)+rect.top*scaleY;
      return {left:left,top:top,right:left+rect.width*scaleX,bottom:top+rect.height*scaleY};
    }

    function overlapsSpeaker(rect,speakerRect,minimumArea) {
      var width=Math.max(0,Math.min(rect.right,speakerRect.right)-Math.max(rect.left,speakerRect.left));
      var height=Math.max(0,Math.min(rect.bottom,speakerRect.bottom)-Math.max(rect.top,speakerRect.top));
      return width>=4 && height>=4 && width*height>=minimumArea;
    }

    function hasVisibleContentBehindSpeaker(page,speakerRect) {
      var doc=page.doc,win=page.win;
      var scaleX=page.rect.width/Math.max(1,win.innerWidth||doc.documentElement.clientWidth);
      var scaleY=page.rect.height/Math.max(1,win.innerHeight||doc.documentElement.clientHeight);
      var left=Math.max(0,(speakerRect.left-page.rect.left)/scaleX);
      var right=Math.min(win.innerWidth,(speakerRect.right-page.rect.left)/scaleX);
      var top=Math.max(0,(speakerRect.top-page.rect.top)/scaleY);
      var bottom=Math.min(win.innerHeight,(speakerRect.bottom-page.rect.top)/scaleY);
      if(right<=left||bottom<=top)return false;

      function isVisuallyPresent(element) {
        if(!element||!element.isConnected||element.closest('[hidden]'))return false;
        for(var current=element;current&&current.nodeType===1;current=current.parentElement){
          try{
            var style=win.getComputedStyle(current);
            if(style.display==='none'||style.visibility==='hidden'||Number(style.opacity)===0)return false;
          }catch(_){return false;}
        }
        return true;
      }

      function textAtPoint(x,y) {
        try{
          var range=typeof doc.caretRangeFromPoint==='function'
            ? doc.caretRangeFromPoint(x,y)
            : null;
          if(range&&range.startContainer&&range.startContainer.nodeType===3){
            var value=range.startContainer.nodeValue||'';
            var offset=range.startOffset||0;
            var char=value.charAt(offset)||value.charAt(offset-1);
            return !!(char&&char.trim()&&isVisuallyPresent(range.startContainer.parentElement));
          }
        }catch(_){}
        try{
          if(typeof doc.caretPositionFromPoint==='function'){
            var position=doc.caretPositionFromPoint(x,y);
            if(position&&position.offsetNode&&position.offsetNode.nodeType===3){
              var text=position.offsetNode.nodeValue||'';
              var index=position.offset||0;
              var glyph=text.charAt(index)||text.charAt(index-1);
              return !!(glyph&&glyph.trim()&&isVisuallyPresent(position.offsetNode.parentElement));
            }
          }
        }catch(_){}
        return false;
      }

      // Sample the actual pixels underneath the speaker, not the bounding boxes
      // of large containers. Only native controls, media, or real text glyphs
      // count as a collision. SVG/canvas grid lines and decorative rules do not.
      var fractions=[0.16,0.33,0.5,0.67,0.84];
      for(var row=0;row<fractions.length;row++){
        for(var col=0;col<fractions.length;col++){
          var x=left+(right-left)*fractions[col];
          var y=top+(bottom-top)*fractions[row];
          var stack=[];
          try{
            stack=typeof doc.elementsFromPoint==='function'?doc.elementsFromPoint(x,y):[];
          }catch(_){}

          for(var i=0;i<stack.length;i++){
            var element=stack[i];
            if(!element||element.nodeType!==1||element===button||
              element.closest('#dcds-signature-sound-control'))continue;
            if(!isVisuallyPresent(element))continue;

            // Do not count an entire nav wrapper; only its real interactive
            // descendants are meaningful obstacles for the floating speaker.
            var control=null,media=null;
            try{
              control=element.closest(selector);
              media=element.closest('img,video,iframe,object,embed');
            }catch(_){}
            if(control&&control!==button&&isVisuallyPresent(control))return true;
            if(media&&isVisuallyPresent(media))return true;
          }

          if(textAtPoint(x,y))return true;
        }
      }
      return false;
    }

    function applyVisibility(hidden) {
      // Do not hide a keyboard-focused control out from under its user.
      if(hidden && document.activeElement===button)hidden=false;
      if(lastHidden===hidden)return;
      lastHidden=hidden;
      button.classList.toggle('dcds-collision-hidden',hidden);
      button.setAttribute('aria-hidden',hidden?'true':'false');
      button.tabIndex=hidden?-1:0;
    }

    function scan() {
      scanTimer=null;
      if(!button||!button.isConnected)return;
      var page=pageContext();
      var buttonRect=button.getBoundingClientRect();
      if(buttonRect.width<1||buttonRect.height<1)return;
      var speakerRect={
        left:buttonRect.left+2,
        top:buttonRect.top+2,
        right:buttonRect.right-2,
        bottom:buttonRect.bottom-2
      };
      applyVisibility(hasVisibleContentBehindSpeaker(page,speakerRect));
    }

    // Scroll/DOM changes are debounced. The button does not follow the page:
    // it stays still during the gesture and fades only after the layout settles.
    function scheduleScan(delay) {
      if(scanTimer!==null)window.clearTimeout(scanTimer);
      scanTimer=window.setTimeout(scan,typeof delay==='number'?delay:150);
    }

    function observePage() {
      var page=pageContext();
      if(page.doc===observedDoc){scheduleScan(150);return;}
      if(pageObserver){pageObserver.disconnect();pageObserver=null;}
      if(observedDoc)observedDoc.removeEventListener('scroll',onPageScroll,true);
      observedDoc=page.doc;
      try{
        observedDoc.addEventListener('scroll',onPageScroll,true);
        if(window.MutationObserver&&observedDoc.documentElement){
          pageObserver=new MutationObserver(function(){scheduleScan(140);});
          pageObserver.observe(observedDoc.documentElement,{
            childList:true,
            subtree:true,
            characterData:true,
            attributes:true,
            attributeFilter:['class','style','hidden','aria-hidden']
          });
        }
      }catch(_){}
      scheduleScan(120);
    }

    function onPageScroll() {
      scheduleScan(180);
    }

    window.addEventListener('resize',function(){scheduleScan(100);},{passive:true});
    window.addEventListener('orientationchange',function(){scheduleScan(140);},{passive:true});
    document.addEventListener('scroll',onPageScroll,true);
    if(window.visualViewport){
      window.visualViewport.addEventListener('resize',function(){scheduleScan(100);},{passive:true});
      window.visualViewport.addEventListener('scroll',onPageScroll,{passive:true});
    }
    if(frame)frame.addEventListener('load',observePage);
    if(window.MutationObserver){
      shellObserver=new MutationObserver(function(){scheduleScan(140);});
      shellObserver.observe(document.documentElement,{attributes:true,attributeFilter:['class']});
    }
    observePage();
    window.setTimeout(observePage,250);
  }

  document.body.appendChild(button);
  installCollisionAwareVisibility();
  document.body.appendChild(audio);
  updateControl();

  // If sound was enabled on the previous DCDS page, prepare it immediately
  // rather than waiting for the destination dashboard's data to finish loading.
  if (enabled) attemptPlayback();
})();