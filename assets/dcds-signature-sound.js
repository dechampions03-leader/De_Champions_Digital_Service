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

  var callScreenOriginalStyle = null;
  window.addEventListener('message', function (event) {
    var data = event && event.data;
    if (!data || data.type !== 'dcds-call-screen-visibility') return;
    if (data.hidden) {
      if (callScreenOriginalStyle === null) callScreenOriginalStyle = button.getAttribute('style');
      button.style.setProperty('display', 'none', 'important');
      button.setAttribute('aria-hidden', 'true');
      button.setAttribute('tabindex', '-1');
    } else if (callScreenOriginalStyle !== null) {
      if (callScreenOriginalStyle) button.setAttribute('style', callScreenOriginalStyle);
      else button.removeAttribute('style');
      button.removeAttribute('aria-hidden');
      button.removeAttribute('tabindex');
      callScreenOriginalStyle = null;
    }
  });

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
  // actual text glyphs, media, or controls sit beneath it, and fades back in when clear.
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
      var speakerArea=Math.max(1,(speakerRect.right-speakerRect.left)*(speakerRect.bottom-speakerRect.top));
      var minimumControlArea=Math.max(36,speakerArea*0.06);
      var minimumMediaArea=Math.max(64,speakerArea*0.08);
      var minimumTextArea=Math.max(42,speakerArea*0.05);

      function isVisuallyPresent(element) {
        if(!element||!element.isConnected||element.closest('[hidden],[aria-hidden="true"]'))return false;
        for(var current=element;current&&current.nodeType===1;current=current.parentElement){
          try{
            var style=win.getComputedStyle(current);
            if(style.display==='none'||style.visibility==='hidden'||Number(style.opacity)===0)return false;
          }catch(_){return false;}
        }
        return true;
      }

      function mapElementRect(element) {
        if(!isVisuallyPresent(element))return null;
        try{
          var rect=element.getBoundingClientRect();
          if(!rect||rect.width<1||rect.height<1)return null;
          return mappedRect(rect,page,scaleX,scaleY);
        }catch(_){return null;}
      }

      function hasMeaningfulOverlap(rect,minWidth,minHeight,minArea) {
        if(!rect)return false;
        var width=Math.max(0,Math.min(rect.right,speakerRect.right)-Math.max(rect.left,speakerRect.left));
        var height=Math.max(0,Math.min(rect.bottom,speakerRect.bottom)-Math.max(rect.top,speakerRect.top));
        return width>=minWidth&&height>=minHeight&&width*height>=minArea;
      }

      // First inspect actual interactive elements. A full nav/footer wrapper
      // is not itself a collision: only its real buttons/links are.
      var controls;
      try{controls=doc.querySelectorAll(selector);}
      catch(_){controls=[];}
      for(var i=0;i<controls.length;i++){
        var control=controls[i];
        if(!control||control===button||control.closest('#dcds-signature-sound-control'))continue;
        if(hasMeaningfulOverlap(mapElementRect(control),6,6,minimumControlArea))return true;
      }

      // Images and videos are content; backgrounds, grid lines and layout
      // borders are not. Count only a meaningful part of an actual media box.
      var media;
      try{media=doc.querySelectorAll('img,video,object,embed,[role="img"]');}
      catch(_){media=[];}
      for(var m=0;m<media.length;m++){
        var mediaElement=media[m];
        if(!mediaElement||mediaElement.closest('#dcds-signature-sound-control'))continue;
        if(hasMeaningfulOverlap(mapElementRect(mediaElement),8,8,minimumMediaArea))return true;
      }

      // Read the real rendered text-line rectangles. Do not use
      // caretRangeFromPoint: it returns the nearest caret even over blank
      // space, which falsely treated empty areas as if they contained text.
      var root=doc.body||doc.documentElement;
      if(!root||!doc.createTreeWalker||!doc.createRange)return false;
      var walker=doc.createTreeWalker(root,win.NodeFilter.SHOW_TEXT);
      var range=doc.createRange();
      var node;
      while((node=walker.nextNode())){
        if(!node.nodeValue||!node.nodeValue.trim())continue;
        var parent=node.parentElement;
        if(!parent||parent.closest(
          '[hidden],[aria-hidden="true"],svg,canvas,hr,[role="separator"],'+
          '[data-gridline],[data-grid-line],.gridline,.grid-line,.chart-grid,'+
          '.chart-gridline,.chart-grid-line,.dcds-signature-sound-sr-only,'+
          '#dcds-signature-sound-control'
        ))continue;
        if(!isVisuallyPresent(parent))continue;
        try{
          range.selectNodeContents(node);
          var lineRects=range.getClientRects();
          for(var line=0;line<lineRects.length;line++){
            var lineRect=lineRects[line];
            if(!lineRect||lineRect.width<1||lineRect.height<1)continue;
            if(hasMeaningfulOverlap(mappedRect(lineRect,page,scaleX,scaleY),5,7,minimumTextArea))return true;
          }
        }catch(_){}
      }
      // Point-sample the speaker's clear area for small text/control overlaps.
      // A text hit counts only when the sampled point lies inside a real non-whitespace glyph box.
      if(typeof doc.elementFromPoint==='function') {
        var sample=[0.12,0.31,0.50,0.69,0.88];
        var charRange=doc.createRange?doc.createRange():null;
        for(var yi=0;yi<sample.length;yi++) {
          for(var xi=0;xi<sample.length;xi++) {
            var screenX=speakerRect.left+(speakerRect.right-speakerRect.left)*sample[xi];
            var screenY=speakerRect.top+(speakerRect.bottom-speakerRect.top)*sample[yi];
            var pageX=(screenX-page.rect.left)/scaleX;
            var pageY=(screenY-page.rect.top)/scaleY;
            var hit=null;
            try { hit=doc.elementFromPoint(pageX,pageY); } catch(_) {}
            if(!hit||!isVisuallyPresent(hit))continue;
            if(hit.closest(selector)||hit.closest('img,video,object,embed,[role="img"]'))return true;
            var caret=null,node=null,offset=0;
            try {
              if(typeof doc.caretRangeFromPoint==='function') {
                caret=doc.caretRangeFromPoint(pageX,pageY);
                if(caret){node=caret.startContainer;offset=caret.startOffset;}
              } else if(typeof doc.caretPositionFromPoint==='function') {
                caret=doc.caretPositionFromPoint(pageX,pageY);
                if(caret){node=caret.offsetNode;offset=caret.offset;}
              }
              if(node&&node.nodeType===3&&node.nodeValue&&charRange) {
                var length=node.nodeValue.length;
                var candidates=[
                  Math.min(Math.max(0,offset),Math.max(0,length-1)),
                  Math.max(0,Math.min(length-1,offset-1))
                ];
                for(var ci=0;ci<candidates.length;ci++) {
                  var charIndex=candidates[ci],character=node.nodeValue.charAt(charIndex);
                  if(!character||/\\s/.test(character))continue;
                  charRange.setStart(node,charIndex);
                  charRange.setEnd(node,charIndex+1);
                  var glyph=charRange.getBoundingClientRect();
                  if(glyph&&glyph.width>0&&glyph.height>0&&
                    pageX>=glyph.left-1&&pageX<=glyph.right+1&&
                    pageY>=glyph.top-1&&pageY<=glyph.bottom+1)return true;
                }
              }
            } catch(_) {}
          }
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
      if(scanTimer!==null)return;
      scanTimer=window.setTimeout(scan,typeof delay==='number'?delay:100);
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
      scheduleScan(75);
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