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


  // Invisible clear-space tracker: checks the current app page and moves the
  // shared speaker away from visible text, controls and fixed navigation.
  function installCollisionAwarePlacement() {
    var frame = document.getElementById('dcdsAppFrame');
    var observedDoc = null, observer = null, queued = false, last = null;
    var safe = window.getComputedStyle(document.documentElement);
    var selector = 'button,a[href],input,select,textarea,nav,[role="button"],[role="tab"],[role="menuitem"],[aria-label],[id*="fixed"][id*="nav"],[class*="fixed"][class*="nav"],[class*="dock"],h1,h2,h3,h4,p,label,li,summary,span,img,video,canvas';

    function inset(name) {
      var value = parseFloat(safe.getPropertyValue(name));
      return Number.isFinite(value) ? value : 0;
    }
    function pageContext() {
      try {
        if (frame && frame.contentDocument && frame.contentWindow &&
            frame.contentWindow.location.origin === location.origin) {
          return {doc:frame.contentDocument,win:frame.contentWindow,rect:frame.getBoundingClientRect()};
        }
      } catch (_) {}
      return {doc:document,win:window,rect:{left:0,top:0,width:innerWidth,height:innerHeight}};
    }
    function obstaclesFor(page,width,height) {
      var result=[],doc=page.doc,win=page.win;
      var sx=page.rect.width/Math.max(1,win.innerWidth||doc.documentElement.clientWidth);
      var sy=page.rect.height/Math.max(1,win.innerHeight||doc.documentElement.clientHeight);
      var nodes;
      try { nodes=doc.querySelectorAll(selector); } catch (_) { return result; }
      Array.prototype.forEach.call(nodes,function(el) {
        if (!el || el===button || el.id==='dcds-signature-sound-audio') return;
        if (el.closest && el.closest('[hidden],[aria-hidden="true"]')) return;
        var tag=String(el.tagName||'').toLowerCase();
        var interactive=/^(button|a|input|select|textarea)$/.test(tag) ||
          el.matches('[role="button"],[role="tab"],[role="menuitem"]');
        var media=/^(img|video|canvas)$/.test(tag),style,rect;
        try {
          style=win.getComputedStyle(el);
          if(style.display==='none'||style.visibility==='hidden'||Number(style.opacity)===0)return;
          rect=el.getBoundingClientRect();
        } catch (_) { return; }
        if(!rect||rect.width<1||rect.height<1)return;
        var fixed=style.position==='fixed'||style.position==='sticky';
        var text=(el.innerText||el.textContent||'').replace(/\\s+/g,' ').trim();
        if(!interactive&&!media&&!fixed&&text.length<2)return;
        var l=(page.rect.left||0)+rect.left*sx,t=(page.rect.top||0)+rect.top*sy;
        var r=l+rect.width*sx,b=t+rect.height*sy;
        if(r<=0||b<=0||l>=width||t>=height)return;
        var pad=fixed?9:(interactive?7:5);
        result.push({
          l:Math.max(0,l-pad),t:Math.max(0,t-pad),
          r:Math.min(width,r+pad),b:Math.min(height,b+pad),
          weight:fixed?12:(interactive?7:(media?3:3.5))
        });
      });
      return result;
    }
    function positions(min,max,preferred,step) {
      var values=[];
      for(var v=min;v<=max;v+=step)values.push(v);
      values.push(min,max,preferred,(min+max)/2);
      values.sort(function(a,b){return a-b;});
      return values.filter(function(v,i,a){return Number.isFinite(v)&&(i===0||Math.abs(v-a[i-1])>2);});
    }
    function scan() {
      queued=false;
      if(!button||!button.isConnected)return;
      var page=pageContext(),w=document.documentElement.clientWidth||innerWidth;
      var h=document.documentElement.clientHeight||innerHeight;
      var bw=button.offsetWidth||42,bh=button.offsetHeight||42;
      var minX=Math.max(12,inset('--dcds-speaker-safe-left')+8);
      var maxX=Math.max(minX,w-bw-Math.max(12,inset('--dcds-speaker-safe-right')+8));
      var minY=Math.max(14,inset('--dcds-speaker-safe-top')+8);
      var maxY=Math.max(minY,h-bh-Math.max(14,inset('--dcds-speaker-safe-bottom')+8));
      var preferredX=maxX;
      var raised=document.documentElement.classList.contains('dcds-fixed-dock-active');
      var preferredY=raised?Math.max(minY,maxY-156):maxY;
      var xs=positions(minX,maxX,preferredX,20),ys=positions(minY,maxY,preferredY,20);
      var obstacles=obstaclesFor(page,w,h),best=null;
      ys.forEach(function(y){xs.forEach(function(x){
        var score=Math.hypot(x-preferredX,y-preferredY)*0.06;
        for(var i=0;i<obstacles.length;i++){
          var o=obstacles[i],ow=Math.max(0,Math.min(x+bw,o.r)-Math.max(x,o.l));
          if(ow)score+=ow*Math.max(0,Math.min(y+bh,o.b)-Math.max(y,o.t))*o.weight;
        }
        if(!best||score<best.score)best={x:x,y:y,score:score};
      });});
      if(best&&(!last||Math.abs(last.x-best.x)>3||Math.abs(last.y-best.y)>3)){
        button.style.left=Math.round(best.x)+'px';
        button.style.top=Math.round(best.y)+'px';
        button.style.right='auto';button.style.bottom='auto';
        button.dataset.dcdsAutoPosition='clear-space';
        last={x:best.x,y:best.y};
      }
    }
    function schedule() {
      if(queued)return;
      queued=true;
      if(window.requestAnimationFrame)window.requestAnimationFrame(scan);
      else window.setTimeout(scan,60);
    }
    function observePage() {
      var page=pageContext();
      if(page.doc===observedDoc){schedule();return;}
      if(observer){observer.disconnect();observer=null;}
      if(observedDoc)observedDoc.removeEventListener('scroll',schedule,true);
      observedDoc=page.doc;
      try {
        observedDoc.addEventListener('scroll',schedule,true);
        if(window.MutationObserver&&observedDoc.documentElement){
          observer=new MutationObserver(schedule);
          observer.observe(observedDoc.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['class','style','hidden','aria-hidden']});
        }
      } catch (_) {}
      schedule();
    }
    window.addEventListener('resize',schedule,{passive:true});
    window.addEventListener('orientationchange',schedule,{passive:true});
    document.addEventListener('scroll',schedule,true);
    if(window.visualViewport){
      window.visualViewport.addEventListener('resize',schedule,{passive:true});
      window.visualViewport.addEventListener('scroll',schedule,{passive:true});
    }
    if(frame)frame.addEventListener('load',observePage);
    observePage();
    window.setTimeout(observePage,250);
  }

  document.body.appendChild(button);
  installCollisionAwarePlacement();
  document.body.appendChild(audio);
  updateControl();

  // If sound was enabled on the previous DCDS page, prepare it immediately
  // rather than waiting for the destination dashboard's data to finish loading.
  if (enabled) attemptPlayback();
})();