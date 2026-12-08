let defineCustomElements = null;
let uiKitLoadError = null;
let RealtimeKitClient = null;

function loadScriptOnce(id, src, timeoutMs) {
  let existing = document.getElementById(id);
  if (existing && existing.dataset.loaded === "1") return Promise.resolve();
  if (existing && existing.dataset.failed === "1") {
    existing.remove();
    existing = null;
  }
  if (existing && existing.dataset.loading === "1") {
    return new Promise((resolve, reject) => {
      const started = Date.now();
      const poll = () => {
        if (existing.dataset.loaded === "1") return resolve();
        if (existing.dataset.failed === "1") return reject(new Error("The RealtimeKit client script failed to load."));
        if (Date.now() - started >= timeoutMs) {
          existing.dataset.loading = "0";
          existing.dataset.failed = "1";
          existing.remove();
          return reject(new Error("The RealtimeKit client script timed out."));
        }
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
  let timeoutId = null;
  const timeout = new Promise((_, reject) => {
    timeoutId = window.setTimeout(() => {
      if (script.dataset.loaded !== "1") {
        script.dataset.loading = "0";
        script.dataset.failed = "1";
        script.remove();
        reject(new Error("The RealtimeKit client script timed out."));
      }
    }, timeoutMs);
  });
  return Promise.race([loaded, timeout]).finally(() => {
    if (timeoutId !== null) window.clearTimeout(timeoutId);
  });
}

async function loadRealtimeKitSdk(forceRetry = false) {
  const coreSources = [
    {
      label: "jsDelivr",
      id: "dcds-realtimekit-client-sdk",
      url: "https://cdn.jsdelivr.net/npm/@cloudflare/realtimekit@2.2.0/dist/browser.js"
    },
    {
      label: "unpkg",
      id: "dcds-realtimekit-client-sdk-unpkg",
      url: "https://unpkg.com/@cloudflare/realtimekit@2.2.0/dist/browser.js"
    }
  ];
  let coreLoaded = false;
  let lastCoreError = null;
  for (const source of coreSources) {
    try {
      await loadScriptOnce(source.id, source.url, 12000);
      RealtimeKitClient = window.RealtimeKitClient || null;
      if (!RealtimeKitClient || typeof RealtimeKitClient.init !== "function") {
        throw new Error("The RealtimeKit browser API was not exposed by " + source.label + ".");
      }
      coreLoaded = true;
      break;
    } catch (error) {
      lastCoreError = error;
      console.warn("DCDS RealtimeKit core SDK source failed (" + source.label + "):", error);
    }
  }
  if (!coreLoaded) {
    throw new Error("The RealtimeKit browser SDK could not load from either CDN. " +
      (lastCoreError && lastCoreError.message ? lastCoreError.message : "Check your connection and retry call setup."));
  }

  const uiKitSources = [
    {
      label: "jsDelivr",
      url: "https://cdn.jsdelivr.net/npm/@cloudflare/realtimekit-ui@2.2.0/loader/index.es2017.js"
    },
    {
      label: "unpkg",
      url: "https://unpkg.com/@cloudflare/realtimekit-ui@2.2.0/loader/index.es2017.js"
    }
  ];
  let uiKitModule = null;
  let lastUiKitError = null;
  for (const source of uiKitSources) {
    const moduleUrl = forceRetry
      ? source.url + (source.url.includes("?") ? "&" : "?") + "dcds_retry=" + Date.now()
      : source.url;
    try {
      uiKitModule = await Promise.race([
        import(moduleUrl),
        new Promise((_, reject) => setTimeout(
          () => reject(new Error("RealtimeKit UI Kit download timed out from " + source.label + ".")),
          12000
        ))
      ]);
      if (uiKitModule && typeof uiKitModule.defineCustomElements === "function") break;
      throw new Error("RealtimeKit UI Kit did not expose defineCustomElements from " + source.label + ".");
    } catch (error) {
      uiKitModule = null;
      lastUiKitError = error;
      console.warn("DCDS RealtimeKit UI Kit source failed (" + source.label + "):", error);
    }
  }
  if (!uiKitModule) {
    throw new Error("The RealtimeKit meeting interface could not load from either CDN. " +
      (lastUiKitError && lastUiKitError.message ? lastUiKitError.message : "Check your connection and retry call setup."));
  }
  defineCustomElements = uiKitModule.defineCustomElements;
}

const DCDS_DEV_CALLS_PREVIEW = window.location.hostname.toLowerCase() === "dcds-dev-auth-preview.pages.dev"
  || window.location.hostname.toLowerCase().endsWith(".dcds-dev-auth-preview.pages.dev");
const COMMUNITY_CALLS_API = DCDS_DEV_CALLS_PREVIEW
  ? "https://dcds-dev-community-calls.dechampions03.workers.dev"
  : "https://dcds-community-calls.dechampions03.workers.dev";
const $call = (id) => document.getElementById(id);
const ctx = () => window.dcdsCommunityCallContext || null;

let activeCall = null;
let activeRoomId = null;
let lastCallJoinError = null;
let localCallAccess = null;
let activeSpeakerMapHandlers = null;
let activeSpeakerPollTimer = null;
let callParticipantStatuses = new Map();
let callSpeakerDevices = [];
let callSpeakerCurrentId = "";
let callSpeakerBusy = false;
let callNoiseCanceller = null;
let callNoiseModulePromise = null;
let callNoiseInitPromise = null;
let callNoiseLoading = false;
let callNoiseBusy = false;
let callNoiseLoadError = "";
let callNoiseEnabled = false;
let callSpeakerMode = "normal";
let callOutputAudioElement = null;
let callOutputAudioContext = null;
let callOutputMediaSource = null;
let callOutputGainNode = null;
let callOutputLimiterNode = null;
let callOutputGain = 1;
let lastCallOutputBoostGain = 2.5;
let callOutputUnavailableReason = "";
const CALL_OUTPUT_GAIN_MIN = 1;
const CALL_OUTPUT_GAIN_MAX = 2.5;
let callAudioSessionOriginalType = null;
let localVoiceMonitor = null;
let localVoiceSpeaking = false;
let signatureSoundControlOriginalStyle = null;
const callReminderLastSent = new Map();
let meeting = null;
let meetingElement = null;
let callChannel = null;
let participantChannel = null;
let participantCallId = null;
let callApiReady = false;
let callApiCheckCompleted = false;
let callApiLoadError = "";
let callUiReady = false;
let callRetryBusy = false;
let callSetupBusy = false;
let refreshing = false;
let refreshQueued = false;
let speakerRefreshTimer = null;
let speakerChoicesRenderVersion = 0;
let speakerApprovalBusy = false;
let speakerStageJoinBusy = false;
let speakerAutoUnmuteCallId = null;
let speakerAutoUnmuteBusy = false;
let speakerStageAutoJoinPromise = null;
let speakerStageAutoJoinMeeting = null;
let speakerStageRequestGrantBusy = false;
const dcdsStageEventsBound = new WeakSet();
let selfMediaHandlers = null;
let lastAnnouncedCallId = null;
let callParticipantRenderBusy = false;
let callParticipantRenderQueued = false;
let callParticipantProfileUserSignature = "";
let callParticipantProfileFetchedAt = 0;
let callParticipantProfiles = new Map();
let callParticipantAvatarUrls = new Map();
let callParticipantTiles = new Map();
let callDurationTimer = null;
let callTimerSourceId = null;
let callTimerFrozenRecord = null;
let callReactionChannel = null;
let callReactionCallId = null;
let callReactionMap = new Map();
let callReactionBusy = false;
const CALL_QUICK_REACTIONS = {
  speak: {emoji:"✋", label:"I want to speak", short:"Speak"},
  question: {emoji:"🙋", label:"I have a question", short:"Question"},
  love: {emoji:"❤️", label:"Love and support", short:"Love"},
  laugh: {emoji:"😂", label:"Laugh", short:"Laugh"},
  agree: {emoji:"👍", label:"Agree or understood", short:"Agree"}
};

function speakerAutoUnmuteKey(callId){
  return "dcds-community-call-auto-mic:"+String(callId||"");
}
function setSpeakerAutoUnmutePending(callId,pending){
  const id=String(callId||"");
  if(!id)return;
  if(pending){
    speakerAutoUnmuteCallId=id;
    try{window.sessionStorage.setItem(speakerAutoUnmuteKey(id),"1");}catch(_){}
  }else{
    if(speakerAutoUnmuteCallId===id)speakerAutoUnmuteCallId=null;
    try{window.sessionStorage.removeItem(speakerAutoUnmuteKey(id));}catch(_){}
  }
}
function hasSpeakerAutoUnmutePending(callId){
  const id=String(callId||"");
  if(!id)return false;
  if(speakerAutoUnmuteCallId===id)return true;
  try{return window.sessionStorage.getItem(speakerAutoUnmuteKey(id))==="1";}catch(_){return false;}
}
async function enableMicrophoneAfterApprovedRequest(currentMeeting=meeting){
  const callId=String(activeCall&&activeCall.id||"");
  if(!callId||!currentMeeting||currentMeeting!==meeting||!hasSpeakerAutoUnmutePending(callId))return false;
  if(speakerAutoUnmuteBusy)return false;
  const self=currentMeeting.self,stage=currentMeeting.stage;
  if(!self||!stage||String(stage.status||"").toUpperCase()!=="ON_STAGE")return false;
  if(self.audioEnabled===true){
    setSpeakerAutoUnmutePending(callId,false);
    return true;
  }
  const permission=self.permissions&&self.permissions.canProduceAudio;
  if(permission===false||permission==="NOT_ALLOWED"||permission==="CAN_REQUEST"){
    callMessage("Your request was approved, but RealtimeKit has not enabled microphone publishing yet. The administrator may need to re-approve your stage access.",true);
    return false;
  }
  speakerAutoUnmuteBusy=true;
  setDisabled("dcdsCallMicToggle",true);
  updateCallControlButtons();
  try{
    // The student's own hand-raise is the consent to speak. Once the host
    // approves the request and RealtimeKit puts them ON_STAGE, enable their mic.
    await self.enableAudio();
    if(meeting!==currentMeeting||String(activeCall&&activeCall.id||"")!==callId)return false;
    if(self.audioEnabled===true){
      setSpeakerAutoUnmutePending(callId,false);
      callMessage("✓ Your speaking request was approved. Your microphone is now ON.",false,"action");
      return true;
    }
    throw new Error("RealtimeKit did not confirm that your microphone turned on.");
  }catch(error){
    callMessage("Your speaking request was approved and you are on stage, but your microphone could not start. Allow microphone access for DCDS in your browser or phone settings, then tap Mic once.",true);
    console.warn("DCDS automatic microphone activation after approval failed:",error);
    return false;
  }finally{
    speakerAutoUnmuteBusy=false;
    if(meeting===currentMeeting){
      setDisabled("dcdsCallMicToggle",false);
      updateCallControlButtons();
      updateLocalMediaIndicators();
    }
  }
}

function callMessage(message, error, state) {
  const stage=$call("dcdsCallStage");
  const inStage=!!(stage&&!stage.hidden);
  const node=inStage?$call("dcdsCallStageStatus"):($call("dcdsCallPanelStatus")||$call("dcdsCallStatus"));
  if(!node)return;
  if(inStage&&!error&&state==="live"){
    if(node.dataset.state==="action"||node.dataset.state==="action-error")return;
    node.hidden=true;
    node.textContent="";
    node.dataset.state="live";
    return;
  }
  const rawMessage=String(message||"");
  const safeMessage=/Failed to fetch|networkerror|load failed|network request failed/i.test(rawMessage)
    ?"A required call connection could not be reached. Check your internet connection and tap Retry call setup. Your group messages remain available."
    :rawMessage;
  node.hidden=!safeMessage;
  node.textContent=safeMessage;
  node.dataset.state=state==="action"?(error?"action-error":"action"):(error?"error":(state||"info"));
  node.setAttribute("aria-live",error?"assertive":"polite");
}
function showTemporaryCallMessage(message,duration=6500){
  callMessage(message,false,"info");
  const stage=$call("dcdsCallStage");
  const node=stage&&!stage.hidden?$call("dcdsCallStageStatus"):($call("dcdsCallPanelStatus")||$call("dcdsCallStatus"));
  if(!node)return;
  window.setTimeout(()=>{
    if(node.isConnected&&node.textContent===message){
      node.textContent="";
      node.hidden=true;
    }
  },duration);
}
function showCallActionNotice(message,error=false,duration=6500){
  callMessage(message,!!error,"action");
  const stage=$call("dcdsCallStage");
  const node=stage&&!stage.hidden?$call("dcdsCallStageStatus"):($call("dcdsCallPanelStatus")||$call("dcdsCallStatus"));
  if(!node)return;
  window.setTimeout(()=>{
    if(node.isConnected&&(node.dataset.state==="action"||node.dataset.state==="action-error")&&node.textContent===message){
      node.textContent="";
      node.hidden=true;
      node.dataset.state="";
    }
  },duration);
}
function getCallAudioSession(){
  try{return typeof navigator!=="undefined"&&navigator.audioSession?navigator.audioSession:null;}
  catch(_){return null;}
}
function setCallAudioSessionMode(type){
  const session=getCallAudioSession();
  if(!session||typeof session.type!=="string")return false;
  try{
    if(callAudioSessionOriginalType===null)callAudioSessionOriginalType=session.type;
    session.type=type;
    return session.type===type;
  }catch(error){
    console.warn("DCDS audio-session mode could not be changed:",error);
    return false;
  }
}
function restoreCallAudioSessionMode(){
  const session=getCallAudioSession();
  if(session&&callAudioSessionOriginalType!==null){
    try{session.type=callAudioSessionOriginalType;}catch(error){console.warn("DCDS audio-session mode could not be restored:",error);}
  }
  callAudioSessionOriginalType=null;
  callSpeakerMode="normal";
  setSpeakerButtonState(false);
}
function setSpeakerButtonState(isBoosted){
  callSpeakerMode=isBoosted?"speaker":"normal";
  const button=$call("dcdsCallSpeakerToggle");
  if(!button)return;
  const boosted=!!isBoosted;
  const percent=Math.round(callOutputGain*100);
  button.classList.toggle("is-on",boosted);
  const label=button.querySelector("span");
  if(label)label.textContent=boosted?"Boost on":"Speaker";
  button.setAttribute("aria-pressed",boosted?"true":"false");
  button.title=boosted
    ? "Incoming call software boost is "+percent+"%. Your phone volume buttons still control final loudness."
    : "Boost incoming call volume to 250%";
  button.setAttribute("aria-label",button.title);
}
function updateCallVolumeBoostControls(){
  const slider=$call("dcdsCallVolumeBoost");
  const output=$call("dcdsCallVolumeBoostValue");
  const help=$call("dcdsCallVolumeBoostHelp");
  const percent=Math.round(callOutputGain*100);
  if(slider){
    slider.value=String(percent);
    slider.disabled=!callOutputGainNode;
  }
  if(output)output.value=percent+"%";
  if(help&&callOutputUnavailableReason)help.textContent=callOutputUnavailableReason;
  setSpeakerButtonState(callOutputGain>1.01);
}
function ensureCallAudioAmplifier(){
  if(callOutputAudioContext&&callOutputAudioContext.state!=="closed"&&callOutputGainNode){
    if(callOutputAudioContext.state==="suspended"){
      void callOutputAudioContext.resume().catch(error=>{
        console.warn("DCDS call audio context could not resume:",error);
      });
    }
    return true;
  }
  const AudioContextClass=window.AudioContext||window.webkitAudioContext;
  if(!AudioContextClass){
    callOutputUnavailableReason="This browser does not support software call-volume enhancement. Your normal call audio remains available.";
    updateCallVolumeBoostControls();
    return false;
  }
  let audio=null,context=null,source=null,gain=null,limiter=null;
  try{
    audio=document.createElement("audio");
    audio.autoplay=true;
    audio.playsInline=true;
    audio.muted=false;
    audio.volume=1;
    audio.preload="none";
    audio.setAttribute("playsinline","");
    context=new AudioContextClass();
    source=context.createMediaElementSource(audio);
    gain=context.createGain();
    limiter=context.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(-3,context.currentTime);
    limiter.knee.setValueAtTime(8,context.currentTime);
    limiter.ratio.setValueAtTime(12,context.currentTime);
    limiter.attack.setValueAtTime(0.003,context.currentTime);
    limiter.release.setValueAtTime(0.18,context.currentTime);
    source.connect(gain);
    gain.connect(limiter);
    limiter.connect(context.destination);
    gain.gain.setValueAtTime(1,context.currentTime);
    callOutputAudioElement=audio;
    callOutputAudioContext=context;
    callOutputMediaSource=source;
    callOutputGainNode=gain;
    callOutputLimiterNode=limiter;
    callOutputGain=1;
    callOutputUnavailableReason="";
    if(context.state==="suspended"){
      void context.resume().catch(error=>{
        console.warn("DCDS call audio context resume was deferred:",error);
      });
    }
    updateCallVolumeBoostControls();
    return true;
  }catch(error){
    try{if(source)source.disconnect();}catch(_){}
    try{if(gain)gain.disconnect();}catch(_){}
    try{if(limiter)limiter.disconnect();}catch(_){}
    try{if(audio){audio.pause();audio.srcObject=null;}}catch(_){}
    if(context&&context.state!=="closed")void context.close().catch(()=>{});
    callOutputUnavailableReason="Volume boost is unavailable in this browser. Normal RealtimeKit call audio remains available.";
    console.warn("DCDS software call-volume enhancement could not initialise:",error);
    updateCallVolumeBoostControls();
    return false;
  }
}
function applyCallOutputGain(value){
  const next=Math.max(CALL_OUTPUT_GAIN_MIN,Math.min(CALL_OUTPUT_GAIN_MAX,Number(value)||1));
  if(!callOutputGainNode||!callOutputAudioContext||callOutputAudioContext.state==="closed")return false;
  const now=callOutputAudioContext.currentTime;
  const parameter=callOutputGainNode.gain;
  parameter.cancelScheduledValues(now);
  parameter.setTargetAtTime(next,now,0.055);
  callOutputGain=next;
  if(next>1.01)lastCallOutputBoostGain=next;
  callOutputUnavailableReason="";
  updateCallVolumeBoostControls();
  return true;
}
async function disposeCallAudioAmplifier(){
  const audio=callOutputAudioElement;
  const context=callOutputAudioContext;
  try{if(audio){audio.pause();audio.srcObject=null;}}catch(_){}
  try{if(callOutputMediaSource)callOutputMediaSource.disconnect();}catch(_){}
  try{if(callOutputGainNode)callOutputGainNode.disconnect();}catch(_){}
  try{if(callOutputLimiterNode)callOutputLimiterNode.disconnect();}catch(_){}
  callOutputAudioElement=null;
  callOutputAudioContext=null;
  callOutputMediaSource=null;
  callOutputGainNode=null;
  callOutputLimiterNode=null;
  callOutputGain=1;
  callSpeakerMode="normal";
  if(meetingElement)meetingElement.preloadedAudioElem=undefined;
  if(context&&context.state!=="closed"){
    try{await context.close();}catch(error){console.warn("DCDS call audio context cleanup failed:",error);}
  }
  updateCallVolumeBoostControls();
}
function bindCallVolumeBoostControl(){
  const slider=$call("dcdsCallVolumeBoost");
  if(!slider||slider.dataset.dcdsBound==="1")return;
  slider.dataset.dcdsBound="1";
  slider.addEventListener("input",async()=>{
    if(!ensureCallAudioAmplifier()){
      slider.value="100";
      updateCallVolumeBoostControls();
      showCallActionNotice(callOutputUnavailableReason||"Volume boost is not supported by this browser.",true);
      return;
    }
    try{
      if(callOutputAudioContext&&callOutputAudioContext.state==="suspended")await callOutputAudioContext.resume();
      if(!callOutputAudioContext||callOutputAudioContext.state!=="running")throw new Error("The software audio booster is not active yet. Tap Speaker once, then adjust the slider.");
      const next=Number(slider.value)/100;
      if(!applyCallOutputGain(next))throw new Error("The call-volume control could not be applied.");
    }catch(error){showCallActionNotice(friendlyCallError(error),true);updateCallVolumeBoostControls();}
  });
}
let dcdsNativeCallAudioRouter=null;
function getNativeCallAudioRouter(){
  try{
    const capacitor=window.Capacitor;
    if(!capacitor||capacitor.getPlatform?.()!=="android"||!capacitor.isNativePlatform?.())return null;
    if(!dcdsNativeCallAudioRouter){
      if(typeof capacitor.registerPlugin==="function"){
        dcdsNativeCallAudioRouter=capacitor.registerPlugin("CallAudioRouter");
      }else{
        dcdsNativeCallAudioRouter=capacitor.Plugins?.CallAudioRouter||null;
      }
    }
    return dcdsNativeCallAudioRouter;
  }catch(error){
    console.warn("DCDS native Android call-audio plugin is unavailable:",error);
    return null;
  }
}
async function resetNativeCallAudioRoute(){
  const router=getNativeCallAudioRouter();
  if(!router||typeof router.reset!=="function")return false;
  try{await router.reset();return true;}
  catch(error){console.warn("DCDS native audio route could not be restored:",error);return false;}
}
function setTopLevelSignatureSoundHidden(hidden){
  try{window.top&&window.top.postMessage({type:"dcds-call-screen-visibility",hidden:!!hidden},"*");}catch(_){}
  try{
    const topDocument=window.top&&window.top.document;
    const control=topDocument&&topDocument.getElementById("dcds-signature-sound-control");
    if(!control)return;
    if(hidden){
      if(signatureSoundControlOriginalStyle===null)signatureSoundControlOriginalStyle=control.getAttribute("style");
      control.style.setProperty("display","none","important");
      control.setAttribute("aria-hidden","true");
      control.setAttribute("tabindex","-1");
    }else if(signatureSoundControlOriginalStyle!==null){
      if(signatureSoundControlOriginalStyle)control.setAttribute("style",signatureSoundControlOriginalStyle);
      else control.removeAttribute("style");
      control.removeAttribute("aria-hidden");
      control.removeAttribute("tabindex");
      signatureSoundControlOriginalStyle=null;
    }
  }catch(error){console.warn("DCDS could not adjust the floating anthem control during a call:",error);}
}
function setCallNetworkHelpVisible(visible){
  const link=$call("dcdsCallNetworkHelp");
  if(link)link.hidden=!visible;
}
function friendlyCallError(error){
  const detail=error&&error.message?String(error.message):String(error||"");
  if(/failed to fetch|networkerror|load failed|network request failed/i.test(detail)){
    setCallNetworkHelpVisible(true);
    const offline=typeof navigator!=="undefined"&&navigator.onLine===false;
    if(offline)return "Your device reports that it is offline. Reconnect mobile data or Wi-Fi, then tap the call button again.";
    return "The browser did not receive a response from the DCDS call service. This can happen when mobile data/Wi-Fi drops or a network request is blocked. Check your connection and tap the call button again. Your group messages remain available.";
  }
  return detail||"The call could not complete that action. Please try again.";
}
function realtimeKitErrorDetails(error){
  const items=[];
  let current=error;
  for(let depth=0;current&&depth<4;depth++){
    const message=typeof current.message==="string"?current.message:"";
    const code=current.code??current.errorCode??current.error_code??"";
    if(message)items.push(message);
    if(code)items.push("code "+String(code));
    current=current.cause||current.error||null;
  }
  return [...new Set(items)].join(" · ");
}
function isRealtimeKitNetworkError(error){
  const details=realtimeKitErrorDetails(error).toLowerCase();
  return /0002|0011|0012|0014|1003|unable to connect|network error|network request failed|failed to fetch|failed to join room|connection.*(?:failed|lost|refused|timed out)|socket.*(?:failed|closed|error)|websocket|signaling|timed out|timeout|check your internet|ice.*failed|media connection failed/i.test(details);
}
function realtimeKitErrorCode(error){
  let current=error;
  for(let depth=0;current&&depth<4;depth++){
    const value=current.code??current.errorCode??current.error_code;
    if(value!==undefined&&value!==null&&String(value).trim())return String(value);
    current=current.cause||current.error||null;
  }
  return "";
}
async function initializeRealtimeKitWithRetry(authToken){
  const options={authToken,defaults:{audio:false,video:false}};
  try{
    return await withCallTimeout(
      ()=>RealtimeKitClient.init(options),
      20000,
      "RealtimeKit could not initialise the meeting"
    );
  }catch(firstError){
    if(!isRealtimeKitNetworkError(firstError))throw firstError;
    callMessage("The call service responded, but RealtimeKit could not connect. Retrying once…");
    await new Promise(resolve=>setTimeout(resolve,1200));
    try{
      return await withCallTimeout(
        ()=>RealtimeKitClient.init(options),
        20000,
        "RealtimeKit could not initialise the meeting on retry"
      );
    }catch(secondError){
      let finalError=secondError;
      const combined=(realtimeKitErrorDetails(firstError)+" "+realtimeKitErrorDetails(secondError)).toLowerCase();
      const mediaPathFailed=/0014|media connection failed|ice connection failed|ice candidate.*failed/.test(combined);
      if(mediaPathFailed){
        callMessage("The direct media path failed. Trying a secure relayed connection…");
        await new Promise(resolve=>setTimeout(resolve,500));
        try{
          return await RealtimeKitClient.init({...options,overrides:{forceRelay:true}});
        }catch(relayError){
          finalError=relayError;
        }
      }
      if(isRealtimeKitNetworkError(finalError))setCallNetworkHelpVisible(true);
      const code=realtimeKitErrorCode(finalError)||realtimeKitErrorCode(firstError);
      const suffix=code?" (RealtimeKit "+code+")":"";
      const message="DCDS issued your call access, but the meeting connection could not be established"+suffix+". Open the RealtimeKit network test below, then retry the call.";
      const wrapped=new Error(message);
      wrapped.cause=finalError;
      throw wrapped;
    }
  }
}
function shouldTrySecureCallRelay(error){
 const details=realtimeKitErrorDetails(error).toLowerCase();
 // A relay cannot repair invalid credentials, missing participants, or an ended meeting.
 if(/unauthori[sz]ed|forbidden|invalid (?:auth )?token|expired token|token has expired|meeting (?:not found|inactive|ended)|call has ended|participant (?:not found|inactive)|not allowed|access denied/.test(details))return false;
 return !!(RealtimeKitClient&&typeof RealtimeKitClient.init==="function");
}
async function withCallTimeout(operation,timeoutMs,label){
 let timer=0;
 try{
  return await Promise.race([
   Promise.resolve().then(operation),
   new Promise((_,reject)=>{timer=window.setTimeout(()=>reject(new Error(label+" after "+Math.round(timeoutMs/1000)+" seconds.")),timeoutMs);})
  ]);
 }finally{
  if(timer)window.clearTimeout(timer);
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
function stopLocalVoiceActivityMonitor(){
  if(localVoiceMonitor&&localVoiceMonitor.frame)cancelAnimationFrame(localVoiceMonitor.frame);
  if(localVoiceMonitor){
    try{localVoiceMonitor.source.disconnect();}catch(_){}
    try{localVoiceMonitor.context.close();}catch(_){}
  }
  localVoiceMonitor=null;
  if(localVoiceSpeaking){localVoiceSpeaking=false;updateActiveSpeakerTiles();}
}
async function startLocalVoiceActivityMonitor(){
  if(localVoiceMonitor||!meeting||!meeting.self||meeting.self.audioEnabled!==true)return;
  const track=meeting.self.audioTrack||meeting.self.rawAudioTrack;
  if(!track||track.readyState!=="live"||typeof MediaStream==="undefined")return;
  const AudioContextClass=window.AudioContext||window.webkitAudioContext;
  if(!AudioContextClass)return;
  try{
    const context=new AudioContextClass();
    if(context.state==="suspended")await context.resume();
    const source=context.createMediaStreamSource(new MediaStream([track]));
    const analyser=context.createAnalyser();
    analyser.fftSize=512;
    analyser.smoothingTimeConstant=.35;
    source.connect(analyser);
    const samples=new Uint8Array(analyser.fftSize);
    // Detect ordinary conversational speech, not only high-volume shouting.
    // A lower start threshold plus a quieter release threshold avoids flicker
    // between syllables while still ignoring very low-level room noise.
    const SPEECH_START_RMS=0.012;
    const SPEECH_RELEASE_RMS=0.0075;
    const SPEECH_START_FRAMES=2;
    const SPEECH_RELEASE_FRAMES=12;
    let activeFrames=0,quietFrames=0;
    const monitor={context,source,analyser,samples,frame:0};
    localVoiceMonitor=monitor;
    const tick=()=>{
      if(localVoiceMonitor!==monitor||!meeting||meeting.self.audioEnabled!==true)return;
      analyser.getByteTimeDomainData(samples);
      let energy=0;
      for(let i=0;i<samples.length;i++){const value=(samples[i]-128)/128;energy+=value*value;}
      const rms=Math.sqrt(energy/samples.length);
      if(!localVoiceSpeaking){
        if(rms>=SPEECH_START_RMS)activeFrames++;
        else activeFrames=0;
        quietFrames=0;
        if(activeFrames>=SPEECH_START_FRAMES){
          localVoiceSpeaking=true;
          activeFrames=0;
          updateActiveSpeakerTiles();
        }
      }else{
        if(rms<SPEECH_RELEASE_RMS)quietFrames++;
        else quietFrames=0;
        if(quietFrames>=SPEECH_RELEASE_FRAMES){
          localVoiceSpeaking=false;
          quietFrames=0;
          updateActiveSpeakerTiles();
        }
      }
      monitor.frame=requestAnimationFrame(tick);
    };
    tick();
  }catch(error){console.warn("DCDS local voice activity detection is unavailable:",error);}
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
  const self=meeting&&meeting.self?meeting.self:null;
  clearLocalMediaListeners();
  if(self&&typeof self.on==="function"){
    const onAudio=()=>{
      updateLocalMediaIndicators();void renderCallParticipants();updateCallControlButtons();
      if(self.audioEnabled===true)void startLocalVoiceActivityMonitor();else stopLocalVoiceActivityMonitor();
    };
    const onVideo=()=>{updateLocalMediaIndicators();void renderCallParticipants();updateCallControlButtons();};
    self.on("audioUpdate",onAudio);
    self.on("videoUpdate",onVideo);
    selfMediaHandlers={self,onAudio,onVideo};
  }
  updateLocalMediaIndicators();
  updateCallControlButtons();
  // Start immediately when the microphone is already enabled on join; do not
  // wait for a later audioUpdate event before detecting the user's voice.
  if(self&&self.audioEnabled===true)void startLocalVoiceActivityMonitor();
  else stopLocalVoiceActivityMonitor();
}
async function callApi(path, payload) {
  const context = ctx();
  if (!context) throw new Error("The DCDS Community call context is not ready. Reload the group and try again.");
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
    .select("id,room_id,cohort,call_type,status,speaking_mode,started_at,ended_at,created_by")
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
        const durationText = duration >= 60
          ? Math.floor(duration / 60) + " min" + (duration % 60 ? " " + (duration % 60) + " sec" : "")
          : duration + " sec";
        meta.textContent += " · " + durationText;
      }
    }
    card.append(heading, meta, status);
    root.appendChild(card);
  });
}
async function sendCallReminder(){
  const context=ctx(),room=currentRoom(),call=activeCall;
  if(!context||!room||!call||meeting)return;
  const now=Date.now(),last=callReminderLastSent.get(call.id)||0;
  if(now-last<60000){
    const seconds=Math.ceil((60000-(now-last))/1000);
    callMessage("You can send another reminder in "+seconds+" seconds.",true);
    return;
  }
  const button=$call("dcdsRemindEveryone");
  setDisabled("dcdsRemindEveryone",true);
  try{
    const callName=call.call_type==="video"?"video":"audio";
    const body="📣 CALL REMINDER: The DCDS "+callName+" call is live in "+(room.title||"your community group")+". Join everyone now from the group call panel.";
    const result=await context.db.from("dcds_community_messages").insert({
      room_id:room.id,
      author_id:context.userId,
      body
    });
    if(result.error)throw result.error;
    callReminderLastSent.set(call.id,Date.now());
    callMessage("Reminder sent to the group chat. Members with group alerts enabled will be notified.",false,"success");
  }catch(error){
    console.warn("DCDS call reminder could not be sent:",error);
    callMessage(friendlyCallError(error),true);
  }finally{
    if(button){button.disabled=false;}
  }
}
async function updatePanel() {
  const context = ctx();
  if (!context) return;
  if (!context.currentRoom) {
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
      }, payload => {
        const changed=payload&&payload.new;
        if(changed&&changed.status==="ended"&&activeCall&&String(changed.id)===String(activeCall.id)){
          activeCall={...activeCall,...changed};
          rememberEndedCall(activeCall);
          updateCallHeader();
        }
        void refreshCallPanel();
      })
      .subscribe();
  }
  // Keep the call icons visible in the room header for every member.
  // Non-admin members see them disabled until a DCDS administrator starts a call.
  setHidden("dcdsCallStartControls", false);
  if (!callApiCheckCompleted) {
    setHidden("dcdsCallActiveControls", true);
    callMessage("Checking the group-call connection…");
    ["dcdsStartAudioCall","dcdsStartVideoCall","dcdsJoinCall","dcdsRequestSpeak","dcdsApproveAll","dcdsRequireApproval","dcdsMuteAll","dcdsEndCall","dcdsLeaveCall","dcdsApproveSelected","dcdsRevokeSelected"].forEach(id=>setDisabled(id,true));
    return;
  }
  if (!callApiReady) {
    setHidden("dcdsCallActiveControls", true);
    updateCallRetryControl();
    callMessage("Call service is not ready: "+(callApiLoadError||"RealtimeKit authentication was not confirmed.")+" Tap Retry call setup after checking your connection.", true);
    ["dcdsStartAudioCall","dcdsStartVideoCall","dcdsJoinCall","dcdsRequestSpeak","dcdsApproveAll","dcdsRequireApproval","dcdsMuteAll","dcdsEndCall","dcdsLeaveCall","dcdsApproveSelected","dcdsRevokeSelected"].forEach(id=>setDisabled(id,true));
    return;
  }
  const previousCall=activeCall;
  const latest = await loadActiveCall(room);
  if(!latest&&meeting&&previousCall&&String(previousCall.room_id)===String(room.id)){
    let endedRecord=previousCall.status==="ended"?previousCall:null;
    if(!endedRecord){
      const endedLookup=await context.db.from("dcds_community_calls")
        .select("id,room_id,call_type,status,started_at,ended_at")
        .eq("id",previousCall.id).maybeSingle();
      if(!endedLookup.error&&endedLookup.data&&endedLookup.data.status==="ended"){
        endedRecord={...previousCall,...endedLookup.data};
      }
    }
    if(endedRecord){
      rememberEndedCall(endedRecord);
      activeCall=endedRecord;
      await leaveCall({refresh:false,ended:true,message:"The administrator ended this group call."});
    }
  }
  activeCall = latest;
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
  if(!latest&&callReactionChannel){
    try{await context.db.removeChannel(callReactionChannel);}catch(_){}
    callReactionChannel=null;
    callReactionCallId=null;
    callReactionMap=new Map();
    updateCallReactionUI();
  }
  if (latest && meeting && !isAdmin() && context.userId) {
    const wasApproved=!!(localCallAccess&&(localCallAccess.speaker_approved||localCallAccess.speaking_mode==="all"));
    const own = await context.db.from("dcds_community_call_participants")
      .select("speaker_approved,speaker_requested_at")
      .eq("call_id", latest.id).eq("user_id", context.userId).maybeSingle();
    if (!own.error && own.data) {
      localCallAccess = {
        is_admin: false,
        speaker_approved: !!own.data.speaker_approved,
        speaker_requested_at: own.data.speaker_requested_at,
        speaking_mode: latest.speaking_mode
      };
      const nowApproved=!!(localCallAccess.speaker_approved||localCallAccess.speaking_mode==="all");
      if(nowApproved&&!wasApproved){
        updateCallControlButtons();
        callMessage("✓ The administrator approved your speaking access. Tap the microphone when you are ready.",false,"action");
      }
    }
  }
  setHidden("dcdsCallStartControls", !!latest);
  setHidden("dcdsCallActiveControls", !latest);
  updateCallRetryControl();
  if (!latest) {
    const activeTypeNotice=$call("dcdsCallActiveTypeNotice");
    if(activeTypeNotice){activeTypeNotice.hidden=true;activeTypeNotice.textContent="";}
    lastAnnouncedCallId = null;
    setHidden("dcdsRemindEveryone",true);
    setDisabled("dcdsStartAudioCall", !isAdmin() || !callUiReady);
    setDisabled("dcdsStartVideoCall", !isAdmin() || !callUiReady);
    updateCallRetryControl();
    const joinLabel = $call("dcdsJoinCallLabel");
    if (joinLabel) joinLabel.textContent = "Join live call";
    callMessage(!callUiReady
      ? "Meeting interface is not ready: "+(uiKitLoadError&&uiKitLoadError.message?uiKitLoadError.message:"RealtimeKit controls have not finished loading.")+" Tap Retry call setup."
      : isAdmin()
        ? "No call is live. Start an audio or video call for this group."
        : "No call is live. Your DCDS administrator can start an audio or video call for this group.");
    return;
  }
  const callName = latest.call_type === "audio" ? "Audio call" : "Video call";
  const joinLabel = $call("dcdsJoinCallLabel");
  if (joinLabel) joinLabel.textContent = "Join " + callName.toLowerCase();
  const joinButton = $call("dcdsJoinCall");
  if (joinButton) joinButton.title = "Join the live group " + callName.toLowerCase();
  const started = latest.started_at ? new Date(latest.started_at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}) : "";
  const joined = !!meeting;
  const audioOutput=$call("dcdsCallAudioOutput");
  if(audioOutput&&meeting)audioOutput.meeting=meeting;
  const activeTypeNotice=$call("dcdsCallActiveTypeNotice");
  if(activeTypeNotice){
    activeTypeNotice.hidden=false;
    activeTypeNotice.textContent=latest.call_type==="video"
      ?"VIDEO CALL LIVE · Participants can turn on their cameras when ready."
      :"AUDIO CALL LIVE · To start video, the administrator must end this audio call and start a video call.";
  }
  const newlyObserved = latest.id !== lastAnnouncedCallId;
  if (newlyObserved) lastAnnouncedCallId = latest.id;
  if (newlyObserved && !joined && !isAdmin() && latest.created_by !== context.userId) {
    window.DCDSCommunitySound?.showIncomingCall({
      callId:latest.id,
      roomId:room.id,
      roomTitle:room.title,
      callType:latest.call_type,
      onAnswer:()=>joinCall(latest.id)
    });
  }
  const requestPending = !!(localCallAccess && localCallAccess.speaker_requested_at && !localCallAccess.speaker_approved);
  const policyStatus=$call("dcdsCallSpeakerPolicyStatus");
  if(policyStatus)policyStatus.textContent=latest.speaking_mode==="all"
    ?"Speaking policy: Open · members may unmute when ready"
    :"Speaking policy: Approval required · administrator approval before speaking";
  callMessage("LIVE · " + callName + (started ? " · started " + started : "") + (latest.speaking_mode === "all" ? " · members may speak" : " · admin approval required") + (joined ? " · you are connected" : callUiReady ? " · tap Join to enter" : " · preparing the call interface"), false, "live");
  setHidden("dcdsJoinCall", joined);
  setHidden("dcdsRemindEveryone",joined);
  setDisabled("dcdsJoinCall", !callUiReady);
  setHidden("dcdsLeaveCall", !joined || isAdmin());
  setHidden("dcdsRequestSpeak", !joined || isAdmin() || latest.speaking_mode === "all" || !!(localCallAccess && localCallAccess.speaker_approved) || requestPending);
  setHidden("dcdsAdminCallControls", !joined || !isAdmin());
  setHidden("dcdsManualSpeakerBox", !joined || !isAdmin());
  setHidden("dcdsEndCall", !joined || !isAdmin());
  const hostTools=$call("dcdsCallHostTools");
  if(hostTools)hostTools.hidden=!joined;
  if (joined) {
    renderSpeakerChoices();
    updateCallControlButtons();
    updateCallHeader();
  }
}
let refreshCallPanelWaiters=[];
async function refreshCallPanel() {
  if(refreshing){
    refreshQueued=true;
    await new Promise(resolve=>refreshCallPanelWaiters.push(resolve));
    return;
  }
  refreshing=true;
  try{
    do{
      refreshQueued=false;
      try{await updatePanel();}
      catch(error){console.warn("DCDS call status refresh failed:",error);callMessage(friendlyCallError(error),true);}
    }while(refreshQueued);
  }finally{
    refreshing=false;
    const waiters=refreshCallPanelWaiters.splice(0);
    waiters.forEach(resolve=>resolve());
  }
}
function callParticipantAppId(person){
  return String(person&&(person.customParticipantId||person.userId)||"");
}
function callParticipantStageUserId(person){
  return String(person&&person.userId||"");
}
function stageUserIdsForAppUsers(appUserIds){
  const wanted=new Set((appUserIds||[]).map(String));
  const people=remoteParticipants().filter(person=>wanted.has(callParticipantAppId(person)));
  return {userIds:people.map(callParticipantStageUserId).filter(Boolean),
    missing:people.filter(person=>!callParticipantStageUserId(person)).map(callParticipantAppId)};
}
function stageUserIdsForAllRemoteParticipants(){
  const people=remoteParticipants();
  return {userIds:people.map(callParticipantStageUserId).filter(Boolean),
    missing:people.filter(person=>!callParticipantStageUserId(person)).map(callParticipantAppId)};
}
function remoteParticipants(){
  if(!meeting||!meeting.participants)return [];
  const joined=meeting.participants.joined;
  const people=joined&&typeof joined.toArray==="function"?joined.toArray():
    (meeting.participants.toArray instanceof Function?meeting.participants.toArray():[]);
  const self=meeting.self;
  const selfAppId=callParticipantAppId(self);
  const selfPeerId=String(self&&self.id||"");
  return people.filter(person=>person&&person.id!==selfPeerId&&callParticipantAppId(person)!==selfAppId);
}
function callParticipantPeople(){
  if(!meeting)return [];
  const self=meeting.self;
  const people=[];
  if(self)people.push(self);
  return [...people,...remoteParticipants()].filter((person,index,array)=>{
    const id=callParticipantAppId(person)||String(person&&person.id||"");
    return !!id&&array.findIndex(item=>(callParticipantAppId(item)||String(item&&item.id||""))===id)===index;
  });
}
function callParticipantMediaPeer(person){
  if(!meeting||!meeting.participants||!person)return person;
  const active=meeting.participants.active;
  if(!active)return person;
  const direct=person.id&&typeof active.get==="function"?active.get(person.id):null;
  if(direct)return direct;
  if(typeof active.toArray==="function"){
    const appId=callParticipantAppId(person);
    return active.toArray().find(item=>item&&(
      (appId&&callParticipantAppId(item)===appId)||
      (person.id&&item.id===person.id)
    ))||person;
  }
  return person;
}
function cleanupCallParticipantTile(tile){
  if(!tile)return;
  if(tile.videoRegistered&&tile.videoOwner){
    try{tile.videoOwner.deregisterVideoElement(tile.video);}catch(_){}
  }
  if(tile.handlers&&tile.person&&typeof tile.person.off==="function"){
    try{tile.person.off("audioUpdate",tile.handlers.onAudio);}catch(_){}
    try{tile.person.off("videoUpdate",tile.handlers.onVideo);}catch(_){}
  }
}
function clearCallParticipantStrip(){
  const root=$call("dcdsCallParticipantGrid");
  const count=$call("dcdsCallParticipantCount");
  if(root)root.replaceChildren();
  if(count)count.textContent="0 participants";
  for(const tile of callParticipantTiles.values())cleanupCallParticipantTile(tile);
  callParticipantTiles.clear();
  callParticipantAvatarUrls.forEach(item=>{
    if(item&&item.url&&item.isObjectUrl)URL.revokeObjectURL(item.url);
  });
  callParticipantAvatarUrls.clear();
  callParticipantProfiles.clear();
  callParticipantProfileUserSignature="";
  callParticipantProfileFetchedAt=0;
  callParticipantRenderQueued=false;
  if(callDurationTimer){clearInterval(callDurationTimer);callDurationTimer=null;}
  document.body.classList.remove("dcds-call-open");
  restoreCallAudioSessionMode();
  setTopLevelSignatureSoundHidden(false);
}
async function loadCallParticipantAvatar(path,context){
  if(!path||!context)return null;
  const cached=callParticipantAvatarUrls.get(path);
  if(cached)return cached.promise;
  const entry={url:null,isObjectUrl:false,promise:null};
  entry.promise=(async()=>{
    try{
      const session=await context.db.auth.getSession();
      if(session.error)throw session.error;
      const token=session.data?.session?.access_token;
      if(!token)return null;
      const api=window.location.hostname.toLowerCase().endsWith(".pages.dev")
        ?"https://dcds-dev-private-media.dechampions03.workers.dev"
        :"https://dcds-public-media.dechampions03.workers.dev";
      const response=await fetch(api+"/private/media?key="+encodeURIComponent(path),{
        headers:{Authorization:"Bearer "+token},cache:"no-store"
      });
      if(response.ok){
        entry.url=URL.createObjectURL(await response.blob());
        entry.isObjectUrl=true;
        return entry.url;
      }
      if(response.status===404){
        const legacy=await context.db.storage.from("dcds-community-avatars").createSignedUrl(path,300);
        if(!legacy.error&&legacy.data?.signedUrl){
          entry.url=legacy.data.signedUrl;
          return entry.url;
        }
      }
      console.warn("DCDS call profile photo request returned:",response.status);
    }catch(error){
      console.warn("DCDS call participant profile photo could not be loaded:",error);
    }
    return null;
  })();
  callParticipantAvatarUrls.set(path,entry);
  return entry.promise;
}
function setParticipantAvatarAccent(tile){
  if(!tile||!tile.image||!tile.image.complete||!tile.image.naturalWidth)return;
  try{
    const canvas=document.createElement("canvas");
    canvas.width=20;canvas.height=20;
    const context=canvas.getContext("2d",{willReadFrequently:true});
    if(!context)return;
    context.drawImage(tile.image,0,0,20,20);
    const pixels=context.getImageData(0,0,20,20).data;
    let red=0,green=0,blue=0,total=0;
    for(let i=0;i<pixels.length;i+=4){
      const a=pixels[i+3]/255;
      const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
      const max=Math.max(r,g,b),min=Math.min(r,g,b);
      const saturation=max===0?0:(max-min)/max;
      if(a<.5||max<45||min>242||saturation<.16)continue;
      const weight=(.35+saturation)*a;
      red+=r*weight;green+=g*weight;blue+=b*weight;total+=weight;
    }
    if(total>0){
      const color="rgb("+Math.round(red/total)+", "+Math.round(green/total)+", "+Math.round(blue/total)+")";
      tile.visual.style.setProperty("--dcds-speaker-color",color);
    }
  }catch(_){}
}
function updateActiveSpeakerTiles(){
  const participants=meeting&&meeting.participants;
  const activeMap=participants&&participants.active;
  const active=activeMap&&typeof activeMap.toArray==="function"?activeMap.toArray():[];
  const activeIds=new Set(active.map(person=>String(person&&(person.id||person.customParticipantId||person.userId)||"")).filter(Boolean));
  for(const tile of callParticipantTiles.values()){
    const peers=[tile.person,callParticipantMediaPeer(tile.person)].filter(Boolean);
    const isLocal=!!(meeting&&tile.person===meeting.self);
    const speaking=(isLocal&&localVoiceSpeaking)||peers.some(person=>activeIds.has(String(person.id||""))||
      (callParticipantAppId(person)&&activeIds.has(callParticipantAppId(person))));
    tile.visual.classList.toggle("is-speaking",speaking);
    tile.card.classList.toggle("is-speaking",speaking);
    tile.stateText.textContent=tile.stateText.textContent.replace(/^Speaking · /,"");
    if(speaking)tile.stateText.textContent="Speaking · "+tile.stateText.textContent;
  }
}
function attachActiveSpeakerListeners(){
  detachActiveSpeakerListeners();
  const participants=meeting&&meeting.participants;
  if(!participants)return;
  // RealtimeKit documents activeSpeaker on meeting.participants (not on the active map).
  const onActiveSpeaker=event=>{
    const peerId=event&&event.peerId;
    if(peerId){
      const activeMap=participants.active;
      const person=participants.joined&&typeof participants.joined.get==="function"?participants.joined.get(peerId):null;
      if(person&&activeMap&&typeof activeMap.toArray==="function"){
        const current=activeMap.toArray();
        if(!current.some(item=>item&&item.id===person.id))current.push(person);
      }
    }
    updateActiveSpeakerTiles();
  };
  if(typeof participants.on==="function"){
    participants.on("activeSpeaker",onActiveSpeaker);
    activeSpeakerMapHandlers={participants,onActiveSpeaker};
  }
  updateActiveSpeakerTiles();
  activeSpeakerPollTimer=setInterval(updateActiveSpeakerTiles,300);
}
function detachActiveSpeakerListeners(){
  if(activeSpeakerMapHandlers){
    try{activeSpeakerMapHandlers.participants.off("activeSpeaker",activeSpeakerMapHandlers.onActiveSpeaker);}catch(_){}
    activeSpeakerMapHandlers=null;
  }
  if(activeSpeakerPollTimer)clearInterval(activeSpeakerPollTimer);
  activeSpeakerPollTimer=null;
  callParticipantStatuses.clear();
  for(const tile of callParticipantTiles.values()){
    tile.visual.classList.remove("is-speaking");
    tile.card.classList.remove("is-speaking");
  }
}
function dcdsProfileRingColor(userId){
  const palette=["#dfc477","#e45b69","#43bf8b","#efc34f","#58a7df","#a77be5","#35b9b1","#e58d4f"];
  const value=String(userId||"DCDS");
  let hash=2166136261;
  for(let i=0;i<value.length;i++){hash^=value.charCodeAt(i);hash=Math.imul(hash,16777619);}
  return palette[(hash>>>0)%palette.length];
}
function ensureCallParticipantTile(person,profile,context){
  const appId=callParticipantAppId(person);
  const key=appId||String(person.id||"");
  const isSelf=person===meeting.self||key===String(context.userId||"");
  const mediaPerson=callParticipantMediaPeer(person);
  const displayName=String(profile?.display_name||person.name||person.displayName||person.display_name||(isSelf?"You":"DCDS member")).trim()||(isSelf?"You":"DCDS member");
  let tile=callParticipantTiles.get(key);
  if(!tile){
    const card=document.createElement("article");
    card.className="dcds-call-participant-tile";
    card.setAttribute("role","listitem");
    card.dataset.participantId=key;
    const visual=document.createElement("div");
    visual.className="dcds-call-participant-visual";
    const image=document.createElement("img");
    image.className="dcds-call-participant-avatar-img";
    image.alt="";
    image.hidden=true;
    image.decoding="async";
    image.referrerPolicy="no-referrer";
    image.addEventListener("load",()=>setParticipantAvatarAccent({image,visual}));
    const initial=document.createElement("span");
    initial.className="dcds-call-participant-initial";
    const mutedBadge=document.createElement("span");
    mutedBadge.className="dcds-call-muted-mic-badge";
    mutedBadge.textContent="🎙";
    mutedBadge.setAttribute("aria-label","Microphone muted");
    mutedBadge.title="Microphone muted";
    const raisedHand=document.createElement("span");
    raisedHand.className="dcds-call-raised-hand";
    raisedHand.textContent="✋";
    raisedHand.hidden=true;
    raisedHand.setAttribute("aria-label","Hand raised");
    const reactionBadge=document.createElement("span");
    reactionBadge.className="dcds-call-reaction-badge";
    reactionBadge.hidden=true;
    reactionBadge.setAttribute("aria-live","polite");
    visual.append(raisedHand,reactionBadge,mutedBadge);
    const video=document.createElement("video");
    video.className="dcds-call-participant-video";
    video.autoplay=true;
    video.playsInline=true;
    video.muted=true;
    video.setAttribute("aria-label",displayName+" video");
    visual.append(image,initial,video);
    const name=document.createElement("span");
    name.className="dcds-call-participant-name";
    const state=document.createElement("span");
    state.className="dcds-call-participant-state";
    const dot=document.createElement("span");
    dot.className="dcds-call-participant-state-dot muted";
    const stateText=document.createElement("span");
    state.append(dot,stateText);
    card.append(visual,name,state);
    tile={key,card,visual,image,initial,video,name,state,dot,stateText,raisedHand,reactionBadge,mutedBadge,person:null,videoOwner:null,videoRegistered:false,handlers:null,avatarPath:""};
    callParticipantTiles.set(key,tile);
  }
  tile.person=person;
  const ringColor=dcdsProfileRingColor(appId||key);
  tile.visual.style.setProperty("--dcds-profile-ring-color",ringColor);
  tile.visual.style.setProperty("--dcds-speaker-color",ringColor);
  const participantStatus=callParticipantStatuses.get(appId||key);
  tile.raisedHand.hidden=!(participantStatus&&participantStatus.speaker_requested_at&&!participantStatus.speaker_approved);
  const reactionRecord=callReactionMap.get(String(appId||key));
  const reactionDefinition=reactionRecord&&CALL_QUICK_REACTIONS[reactionRecord.reaction_code];
  tile.reactionBadge.hidden=!reactionDefinition;
  tile.reactionBadge.textContent=reactionDefinition?reactionDefinition.emoji:"";
  tile.reactionBadge.title=reactionDefinition?reactionDefinition.label:"";
  tile.reactionBadge.setAttribute("aria-label",reactionDefinition?reactionDefinition.label:"");
  const currentAvatarPath=profile?.avatar_path||"";
  if(currentAvatarPath&&tile.avatarPath!==currentAvatarPath){
    tile.avatarPath=currentAvatarPath;
    tile.image.hidden=true;
    tile.initial.hidden=false;
    tile.initial.textContent=(displayName.charAt(0)||"D").toUpperCase();
    void loadCallParticipantAvatar(currentAvatarPath,context).then(url=>{
      if(!tile.image.isConnected||tile.avatarPath!==currentAvatarPath)return;
      const pictureUrl=url||person.picture||"";
      if(pictureUrl){
        tile.image.src=pictureUrl;
        tile.image.hidden=false;
        tile.initial.hidden=true;
        if(tile.image.complete)setParticipantAvatarAccent(tile);
      }else{
        tile.image.hidden=true;
        tile.initial.hidden=false;
      }
    });
  }else if(!currentAvatarPath&&person.picture&&tile.image.dataset.picture!==person.picture){
    tile.image.dataset.picture=person.picture;
    tile.image.src=person.picture;
    tile.image.hidden=false;
    tile.initial.hidden=true;
    if(tile.image.complete)setParticipantAvatarAccent(tile);
  }else if(!currentAvatarPath&&!person.picture&&!tile.avatarPath){
    tile.initial.textContent=(displayName.charAt(0)||"D").toUpperCase();
    tile.initial.hidden=false;
  }
  tile.name.textContent=displayName+(isSelf?" (You)":"");
  const micOn=person.audioEnabled===true;
  tile.mutedBadge.hidden=micOn;
  tile.mutedBadge.setAttribute("aria-label",micOn?"Microphone on":"Microphone muted");
  tile.mutedBadge.title=micOn?"Microphone on":"Microphone muted";
  const cameraOn=mediaPerson.videoEnabled===true||person.videoEnabled===true;
  tile.dot.classList.toggle("muted",!micOn);
  tile.stateText.textContent=(micOn?"Mic on":"Muted")+(cameraOn?" · Camera on":"");
  const isVideoCall=!!(activeCall&&activeCall.call_type==="video");
  const hasVideo=isVideoCall&&cameraOn&&!!mediaPerson.videoTrack;
  if(hasVideo){
    if(!tile.videoRegistered||tile.videoOwner!==mediaPerson){
      if(tile.videoRegistered&&tile.videoOwner){try{tile.videoOwner.deregisterVideoElement(tile.video);}catch(_){}}
      try{
        if(typeof mediaPerson.registerVideoElement==="function")mediaPerson.registerVideoElement(tile.video);
        tile.videoOwner=mediaPerson;
        tile.videoRegistered=true;
      }catch(error){console.warn("DCDS participant video could not be registered:",error);}
    }
    tile.visual.classList.add("has-video");
  }else{
    if(tile.videoRegistered&&tile.videoOwner){
      try{tile.videoOwner.deregisterVideoElement(tile.video);}catch(_){}
      tile.videoOwner=null;
      tile.videoRegistered=false;
    }
    tile.visual.classList.remove("has-video");
  }
  if(!tile.handlers&&typeof person.on==="function"){
    const onAudio=()=>{void renderCallParticipants();};
    const onVideo=()=>{void renderCallParticipants();};
    try{
      person.on("audioUpdate",onAudio);
      person.on("videoUpdate",onVideo);
      tile.handlers={onAudio,onVideo};
    }catch(_){}
  }
  return tile;
}
function syncCallTimerSource(){
  const activeId=activeCall&&activeCall.id?String(activeCall.id):null;
  const nextId=activeId||callTimerFrozenRecord?.id||null;
  if(nextId===callTimerSourceId)return;
  callTimerSourceId=nextId;
  if(activeId&&callTimerFrozenRecord&&String(callTimerFrozenRecord.id)!==activeId){
    callTimerFrozenRecord=null;
  }
}
function rememberEndedCall(callRecord){
  if(!callRecord||!callRecord.id)return false;
  const started=Date.parse(callRecord.started_at||activeCall?.started_at||"");
  const ended=Date.parse(callRecord.ended_at||"");
  if(!Number.isFinite(started)||!Number.isFinite(ended)||ended<started)return false;
  callTimerFrozenRecord={
    id:String(callRecord.id),
    call_type:callRecord.call_type||activeCall?.call_type||"audio",
    started_at:new Date(started).toISOString(),
    ended_at:new Date(ended).toISOString()
  };
  callTimerSourceId=String(callRecord.id);
  updateCallHeader();
  return true;
}
function updateCallHeader(){
  const room=currentRoom();
  const title=$call("dcdsCallHeaderRoom");
  const type=$call("dcdsCallHeaderType");
  const elapsed=$call("dcdsCallElapsed");
  if(title)title.textContent=room?.title||"DCDS Community Call";
  const timerCall=activeCall&&activeCall.id?activeCall:callTimerFrozenRecord;
  const callType=timerCall?.call_type==="video"?"VIDEO CALL":"AUDIO CALL";
  if(type)type.textContent="DCDS "+callType;
  syncCallTimerSource();
  const started=timerCall&&timerCall.started_at?Date.parse(timerCall.started_at):NaN;
  const ended=timerCall&&timerCall.ended_at?Date.parse(timerCall.ended_at):Date.now();
  const elapsedMs=Number.isFinite(started)&&Number.isFinite(ended)
    ?Math.max(0,ended-started)
    :0;
  const seconds=Math.max(0,Math.floor(elapsedMs/1000));
  const hours=Math.floor(seconds/3600),minutes=Math.floor(seconds/60)%60,remaining=seconds%60;
  const pad=value=>String(value).padStart(2,"0");
  // Always show hours, minutes and seconds in a stable stopwatch format.
  const display=[hours,minutes,remaining].map(pad).join(":");
  if(elapsed){
    elapsed.textContent=display;
    elapsed.title=timerCall&&timerCall.ended_at
      ?"Final duration from the saved call start to the saved call end."
      :"Elapsed time from the server-recorded start of this group call.";
    elapsed.setAttribute("aria-label","Call session duration: "+hours+" hours, "+minutes+" minutes, "+remaining+" seconds");
  }
}
function updateCallReactionUI(){
  const context=ctx();
  const ownReaction=context&&context.userId?callReactionMap.get(String(context.userId))?.reaction_code:null;
  document.querySelectorAll("#dcdsCallQuickReactions [data-call-reaction]").forEach(button=>{
    const selected=button.dataset.callReaction===ownReaction;
    button.classList.toggle("is-selected",selected);
    button.setAttribute("aria-pressed",selected?"true":"false");
  });
  for(const [userId,tile] of callParticipantTiles){
    const record=callReactionMap.get(String(userId));
    const definition=record&&CALL_QUICK_REACTIONS[record.reaction_code];
    if(tile.reactionBadge){
      tile.reactionBadge.hidden=!definition;
      tile.reactionBadge.textContent=definition?definition.emoji:"";
      tile.reactionBadge.title=definition?definition.label:"";
      tile.reactionBadge.setAttribute("aria-label",definition?definition.label:"");
    }
  }
}
function applyCallReactionRecord(record){
  if(!record||!record.user_id)return;
  const userId=String(record.user_id);
  if(record.reaction_code&&CALL_QUICK_REACTIONS[record.reaction_code]){
    callReactionMap.set(userId,record);
  }else{
    callReactionMap.delete(userId);
  }
  updateCallReactionUI();
}
async function loadCallQuickReactions(context,callId){
  if(!context||!context.db||!context.userId||!callId)return;
  if(callReactionCallId!==String(callId)){
    if(callReactionChannel){try{await context.db.removeChannel(callReactionChannel);}catch(_){}}
    callReactionChannel=null;
    callReactionCallId=String(callId);
    callReactionMap=new Map();
  }
  if(!callReactionChannel){
    callReactionChannel=context.db.channel("dcds-call-reactions-"+callId)
      .on("postgres_changes",{
        event:"*",schema:"public",table:"dcds_community_call_reactions",filter:"call_id=eq."+callId
      },payload=>{
        const record=payload&&(payload.new||payload.old);
        if(record)applyCallReactionRecord(record);
      })
      .subscribe();
  }
  const result=await context.db.from("dcds_community_call_reactions")
    .select("call_id,user_id,reaction_code,updated_at")
    .eq("call_id",callId);
  if(result.error){
    console.warn("DCDS live call reactions could not be loaded:",result.error.message);
    return;
  }
  const rows=result.data||[];
  const next=new Map(rows.filter(row=>row.reaction_code&&CALL_QUICK_REACTIONS[row.reaction_code])
    .map(row=>[String(row.user_id),row]));
  for(const [userId,current] of callReactionMap){
    const loaded=next.get(userId);
    if(!loaded||Date.parse(current.updated_at||0)>Date.parse(loaded.updated_at||0))next.set(userId,current);
  }
  callReactionMap=next;
  updateCallReactionUI();
}
async function toggleCallQuickReaction(code){
  const context=ctx();
  if(!meeting||!activeCall||!context||!context.userId||!CALL_QUICK_REACTIONS[code]||callReactionBusy)return;
  callReactionBusy=true;
  const userId=String(context.userId),callId=String(activeCall.id);
  const previous=callReactionMap.get(userId)||null;
  const nextCode=previous&&previous.reaction_code===code?null:code;
  const now=new Date().toISOString();
  const optimistic={call_id:callId,user_id:userId,reaction_code:nextCode,updated_at:now};
  applyCallReactionRecord(optimistic);
  const buttons=[...document.querySelectorAll("#dcdsCallQuickReactions [data-call-reaction]")];
  buttons.forEach(button=>button.disabled=true);
  try{
    let result;
    if(nextCode){
      result=await context.db.from("dcds_community_call_reactions").upsert(
        {call_id:callId,user_id:userId,reaction_code:nextCode,updated_at:now},
        {onConflict:"call_id,user_id"}
      );
    }else{
      result=await context.db.from("dcds_community_call_reactions")
        .update({reaction_code:null,updated_at:now})
        .eq("call_id",callId).eq("user_id",userId);
    }
    if(result.error)throw result.error;
    if(code==="speak"&&nextCode){
      showCallActionNotice("Your hand signal is visible to the group. Your microphone stays off until you are approved or speaking is opened.");
    }
  }catch(error){
    if(previous)applyCallReactionRecord(previous);
    else applyCallReactionRecord({user_id:userId,reaction_code:null});
    showCallActionNotice(error&&error.message?error.message:"Your quick response could not be shared. Please try again.",true);
    console.warn("DCDS call quick reaction failed:",error);
  }finally{
    callReactionBusy=false;
    buttons.forEach(button=>button.disabled=false);
    updateCallReactionUI();
  }
}
async function clearMyCallQuickReaction(){
  const context=ctx();
  if(!context||!context.db||!context.userId||!activeCall)return;
  try{
    await context.db.from("dcds_community_call_reactions")
      .update({reaction_code:null,updated_at:new Date().toISOString()})
      .eq("call_id",activeCall.id).eq("user_id",context.userId);
  }catch(error){console.warn("DCDS call reaction cleanup skipped:",error);}
}

async function renderCallParticipants(){
  if(callParticipantRenderBusy){callParticipantRenderQueued=true;return;}
  callParticipantRenderBusy=true;
  try{
    do{
      callParticipantRenderQueued=false;
      const context=ctx();
      const root=$call("dcdsCallParticipantGrid");
      const count=$call("dcdsCallParticipantCount");
      if(!context||!root||!meeting){
        if(root)root.replaceChildren();
        continue;
      }
      const people=callParticipantPeople();
      const userIds=people.map(callParticipantAppId).filter(Boolean);
      const signature=[...userIds].sort().join("|");
      const now=Date.now();
      const shouldFetch=signature!==callParticipantProfileUserSignature||now-callParticipantProfileFetchedAt>20000;
      if(shouldFetch&&userIds.length){
        const result=await context.db.from("dcds_community_profiles")
          .select("user_id,display_name,avatar_path,visibility")
          .in("user_id",userIds);
        if(!result.error){
          callParticipantProfiles=new Map((result.data||[]).map(profile=>[String(profile.user_id),profile]));
          callParticipantProfileUserSignature=signature;
          callParticipantProfileFetchedAt=now;
        }else{
          console.warn("DCDS call profiles could not be read:",result.error.message);
          if(signature!==callParticipantProfileUserSignature)callParticipantProfiles=new Map();
          callParticipantProfileUserSignature=signature;
          callParticipantProfileFetchedAt=now;
        }
      }
      if(activeCall&&userIds.length){
        const statusResult=await context.db.from("dcds_community_call_participants")
          .select("user_id,speaker_approved,speaker_requested_at")
          .eq("call_id",activeCall.id)
          .in("user_id",userIds);
        if(!statusResult.error){
          callParticipantStatuses=new Map((statusResult.data||[]).map(row=>[String(row.user_id),row]));
          const ownStatus=callParticipantStatuses.get(String(context.userId||""));
          if(ownStatus&&localCallAccess){
            localCallAccess={...localCallAccess,speaker_requested_at:ownStatus.speaker_requested_at||null,speaker_approved:!!ownStatus.speaker_approved};
          }
        }
      }
      root.querySelectorAll(".dcds-call-grid-loading").forEach(node=>node.remove());
      const activeKeys=new Set();
      for(const person of people){
        const appId=callParticipantAppId(person)||String(person.id||"");
        const profile=callParticipantProfiles.get(appId)||null;
        const tile=ensureCallParticipantTile(person,profile,context);
        activeKeys.add(tile.key);
        root.append(tile.card);
      }
      for(const [key,tile] of callParticipantTiles){
        if(!activeKeys.has(key)){
          cleanupCallParticipantTile(tile);
          tile.card.remove();
          callParticipantTiles.delete(key);
        }
      }
      if(count)count.textContent=people.length+" participant"+(people.length===1?"":"s");
      updateCallHeader();
      updateActiveSpeakerTiles();
      if(!people.length){
        const empty=document.createElement("div");
        empty.className="dcds-call-grid-loading";
        empty.textContent="Waiting for group members to join…";
        root.append(empty);
      }
    }while(callParticipantRenderQueued);
  }catch(error){
    console.warn("DCDS call participant refresh failed:",error);
    callMessage(friendlyCallError(error),true);
  }finally{callParticipantRenderBusy=false;}
}
function updateCallControlButtons(){
  const self=meeting&&meeting.self;
  const mic=$call("dcdsCallMicToggle");
  const camera=$call("dcdsCallCameraToggle");
  const isVideoCall=!!(activeCall&&activeCall.call_type==="video");
  const admin=!!(localCallAccess&&localCallAccess.is_admin)||isAdmin();
  const approved=admin||!!(localCallAccess&&(localCallAccess.speaker_approved||localCallAccess.speaking_mode==="all"));
  if(mic){
    const enabled=!!(self&&self.audioEnabled===true);
    mic.classList.toggle("is-on",enabled);
    mic.classList.toggle("is-off",!enabled);
    mic.disabled=!self||(!approved&&!enabled)||speakerStageJoinBusy;
    mic.setAttribute("aria-label",speakerStageJoinBusy?"Joining speaker stage":enabled?"Mute microphone":approved?"Turn microphone on":"Microphone locked until approval");
    mic.title=speakerStageJoinBusy?"Preparing your approved microphone":enabled?"Mute microphone":approved?"Turn microphone on":"Request permission before speaking";
    const label=mic.querySelector("span");
    if(label)label.textContent=speakerStageJoinBusy?"Joining…":enabled?"Mic on":approved?"Mic off":"Mic locked";
  }
  if(camera){
    const enabled=!!(self&&self.videoEnabled===true);
    camera.hidden=!isVideoCall;
    camera.classList.toggle("is-on",enabled);
    camera.classList.toggle("is-off",!enabled);
    camera.disabled=!self||!isVideoCall;
    camera.setAttribute("aria-label",enabled?"Turn camera off":"Turn camera on");
    camera.title=enabled?"Turn camera off":"Turn camera on";
    const label=camera.querySelector("span");
    if(label)label.textContent=enabled?"Camera on":"Camera off";
  }
}
async function loadCallNoiseCancellation(){
  if(!meeting)return null;
  if(callNoiseCanceller)return callNoiseCanceller;
  if(callNoiseInitPromise)return callNoiseInitPromise;
  const meetingAtStart=meeting;
  callNoiseLoading=true;
  callNoiseLoadError="";
  updateCallNoiseButton();
  callNoiseInitPromise=(async()=>{
    try{
      if(!callNoiseModulePromise){
        callNoiseModulePromise=import("https://cdn.jsdelivr.net/npm/@cloudflare/realtimekit-noise-cancellation@0.1.0/dist/index.js");
      }
      const module=await callNoiseModulePromise;
      if(!meeting||meeting!==meetingAtStart)return null;
      if(!module||!module.RealtimeKitNoiseCancellation)throw new Error("The voice enhancement module is unavailable.");
      const canceller=await module.RealtimeKitNoiseCancellation.init({meeting:meetingAtStart,autoManage:false});
      if(!meeting||meeting!==meetingAtStart){
        try{await canceller.dispose();}catch(_){}
        return null;
      }
      callNoiseCanceller=canceller;
      callNoiseEnabled=!!canceller.enabled;
      const note=$call("dcdsCallNoiseHelp");
      if(note)note.textContent="Optional background-noise reduction. Turn your microphone on before enabling it; it never unmutes you.";
      return callNoiseCanceller;
    }catch(error){
      callNoiseModulePromise=null;
      callNoiseLoadError=error&&error.message?String(error.message):"Noise filter could not be loaded.";
      console.warn("DCDS enhanced voice could not be loaded:",error);
      const note=$call("dcdsCallNoiseHelp");
      if(note)note.textContent="Noise filtering could not initialise. Tap Retry noise filter to try again. Normal call audio is still available.";
      return null;
    }finally{
      callNoiseLoading=false;
      callNoiseInitPromise=null;
      updateCallNoiseButton();
    }
  })();
  return callNoiseInitPromise;
}
function updateCallNoiseButton(){
  const button=$call("dcdsCallNoiseToggle");
  if(!button)return;
  button.disabled=!meeting||callNoiseLoading||callNoiseBusy;
  button.classList.toggle("is-on",callNoiseEnabled);
  const label=button.querySelector("span");
  if(label)label.textContent=callNoiseLoading
    ?"Loading noise filter…"
    :callNoiseEnabled
      ?"Noise filter on"
      :callNoiseLoadError
        ?"Retry noise filter"
        :"Noise filter off";
  button.setAttribute("aria-pressed",callNoiseEnabled?"true":"false");
  button.title=callNoiseEnabled?"Turn background-noise filtering off":"Turn background-noise filtering on";
}
async function toggleCallNoiseCancellation(){
  if(!meeting||callNoiseBusy)return;
  callNoiseBusy=true;
  updateCallNoiseButton();
  try{
    const canceller=await loadCallNoiseCancellation();
    if(!canceller){
      showCallActionNotice(callNoiseLoadError||"The noise filter could not be loaded. Tap Retry noise filter to try again.",true);
      return;
    }
    if(callNoiseEnabled){
      await canceller.disable();
      callNoiseEnabled=false;
      showCallActionNotice("Enhanced voice is off. Normal microphone processing has been restored.");
    }else{
      if(!meeting||!meeting.self||meeting.self.audioEnabled!==true){
        showCallActionNotice("Turn your microphone on before enabling enhanced voice. Your microphone has not been switched on automatically.",true);
        return;
      }
      await canceller.enable();
      callNoiseEnabled=true;
      showCallActionNotice("✓ Enhanced voice is on. Background noise is being filtered before your audio is sent to the group.");
    }
    callNoiseLoadError="";
    updateCallNoiseButton();
  }catch(error){
    showCallActionNotice(friendlyCallError(error),true);
  }finally{
    callNoiseBusy=false;
    updateCallNoiseButton();
  }
}
async function disposeCallNoiseCancellation(){
  if(callNoiseCanceller){
    try{await callNoiseCanceller.dispose();}catch(error){console.warn("DCDS voice filter cleanup failed:",error);}
  }
  callNoiseCanceller=null;
  callNoiseModulePromise=null;
  callNoiseInitPromise=null;
  callNoiseLoading=false;
  callNoiseBusy=false;
  callNoiseLoadError="";
  callNoiseEnabled=false;
  updateCallNoiseButton();
}
async function refreshCallSpeakerDevices(){
  if(!meeting||!meeting.self)return;
  const select=$call("dcdsCallSpeakerSelect");
  const button=$call("dcdsCallSpeakerToggle");
  try{
    const nativeRouter=getNativeCallAudioRouter();
    if(nativeRouter&&typeof nativeRouter.getState==="function"){
      const state=await nativeRouter.getState();
      callSpeakerDevices=[];
      if(select){
        select.replaceChildren();
        const nativeOption=document.createElement("option");
        nativeOption.value="";
        nativeOption.textContent="Phone audio routing";
        select.appendChild(nativeOption);
        select.disabled=true;
      }
      setSpeakerButtonState(callOutputGain>1.01);
      if(button){
        button.disabled=false;
        button.title=callOutputGain>1.01?"Incoming call volume boost is "+Math.round(callOutputGain*100)+"%":"Boost incoming call volume";
        button.setAttribute("aria-label",button.title);
      }
      const note=$call("dcdsCallSpeakerHelp");
      if(note)note.textContent="Speaker boosts incoming call audio in software and also requests the built-in Android loudspeaker. Your phone volume keys still set the final output level.";
      return;
    }
    if(select)select.disabled=false;
    callSpeakerDevices=typeof meeting.self.getSpeakerDevices==="function"?(await meeting.self.getSpeakerDevices()||[]):[];
    const current=typeof meeting.self.getCurrentDevices==="function"?meeting.self.getCurrentDevices():null;
    callSpeakerCurrentId=current&&current.speaker?current.speaker.deviceId:"";
    if(select){
      const previous=select.value;
      select.replaceChildren();
      const fallback=document.createElement("option");
      fallback.value="";fallback.textContent="System default";select.appendChild(fallback);
      callSpeakerDevices.forEach((device,index)=>{
        const option=document.createElement("option");
        option.value=device.deviceId||String(index);
        option.textContent=device.label||("Speaker "+(index+1));
        select.appendChild(option);
      });
      select.value=callSpeakerDevices.some((device,index)=>(device.deviceId||String(index))===previous)?previous:callSpeakerCurrentId;
    }
    setSpeakerButtonState(callOutputGain>1.01);
    if(button&&!callSpeakerDevices.length){
      button.title=callOutputGain>1.01?"Incoming call volume boost is "+Math.round(callOutputGain*100)+"%":"Boost incoming call volume";
      button.setAttribute("aria-label",button.title);
    }
    const note=$call("dcdsCallSpeakerHelp");
    if(note)note.textContent=callSpeakerDevices.length
      ?"Choose an available audio output here. Speaker applies software volume boost; it does not override your phone's hardware volume limit."
      :"Speaker applies software volume boost to incoming call audio. This browser keeps the output route selected by your phone; use its audio-output controls to change routes.";
  }catch(error){
    console.warn("DCDS speaker devices could not be listed:",error);
    if(button)button.title="Use your phone's media-output controls";
  }
}
async function changeCallSpeakerDevice(){
  if(!meeting||!meeting.self)return;
  const select=$call("dcdsCallSpeakerSelect");
  if(!select||!select.value)return;
  const index=callSpeakerDevices.findIndex((device,i)=>(device.deviceId||String(i))===select.value);
  const device=callSpeakerDevices[index];
  if(!device)return;
  try{
    await meeting.self.setDevice(device);
    callSpeakerCurrentId=device.deviceId||"";
    await refreshCallSpeakerDevices();
    showCallActionNotice("Audio output changed to "+(device.label||"the selected device")+".");
  }catch(error){
    showCallActionNotice(friendlyCallError(error),true);
  }
}
async function toggleCallSpeaker(){
  if(!meeting||!meeting.self||callSpeakerBusy)return;
  callSpeakerBusy=true;
  const button=$call("dcdsCallSpeakerToggle");
  if(button)button.disabled=true;
  try{
    if(!ensureCallAudioAmplifier()){
      showCallActionNotice(callOutputUnavailableReason||"Software volume boost is unavailable in this browser.",true);
      return;
    }
    // Resume inside the user's tap. This changes software gain only; the phone's
    // hardware/media volume is untouched and remains controlled by its buttons.
    if(callOutputAudioContext&&callOutputAudioContext.state==="suspended")await callOutputAudioContext.resume();
    if(!callOutputAudioContext||callOutputAudioContext.state!=="running"){
      throw new Error("The software speaker booster could not start. Normal call audio remains available.");
    }
    const enableBoost=callOutputGain<=1.01;
    const nextGain=enableBoost?Math.max(2.5,lastCallOutputBoostGain):1;
    if(!applyCallOutputGain(nextGain)){
      throw new Error("The incoming call volume could not be changed.");
    }
    const nativeRouter=getNativeCallAudioRouter();
    let routeNote="";
    if(nativeRouter&&typeof nativeRouter.setSpeakerphone==="function"){
      try{
        const route=await nativeRouter.setSpeakerphone({enabled:enableBoost});
        routeNote=route&&route.speakerphoneEnabled
          ?" The phone loudspeaker is also active."
          :" The phone has returned to its normal call route.";
      }catch(error){
        console.warn("DCDS software volume changed, but the native speaker route did not:",error);
        routeNote=" Software volume is boosted, but Android did not confirm a speaker-route change.";
      }
    }else{
      routeNote=" This browser keeps its current audio output; use Android's media-output control to choose the phone speaker.";
    }
    const percent=Math.round(callOutputGain*100);
    showCallActionNotice(enableBoost
      ?"Incoming call volume boosted to "+percent+"%."+routeNote
      :"Incoming call volume returned to 100%."+routeNote);
  }catch(error){
    showCallActionNotice(friendlyCallError(error),true);
  }finally{
    callSpeakerBusy=false;
    if(button)button.disabled=false;
  }
}
async function waitForApprovedLocalStage(currentMeeting,timeoutMs=4200){
  const stage=currentMeeting&&currentMeeting.stage;
  if(!stage)return "";
  const deadline=Date.now()+timeoutMs;
  while(Date.now()<deadline){
    if(meeting!==currentMeeting)return "";
    const status=String(stage.status||"").toUpperCase();
    if(status==="ACCEPTED_TO_JOIN_STAGE"||status==="ON_STAGE")return status;
    await new Promise(resolve=>window.setTimeout(resolve,100));
  }
  return String(stage.status||"").toUpperCase();
}
async function joinAcceptedCallStage(currentMeeting=meeting,announcedStatus=""){
  if(!currentMeeting||currentMeeting!==meeting||!currentMeeting.stage)return false;
  if(speakerStageAutoJoinPromise&&speakerStageAutoJoinMeeting===currentMeeting)return await speakerStageAutoJoinPromise;
  speakerStageAutoJoinMeeting=currentMeeting;speakerStageJoinBusy=true;updateCallControlButtons();
  const pending=(async()=>{
    try{
      let status=String(currentMeeting.stage.status||"").toUpperCase();
      // RealtimeKit can emit the approval event just before its local status
      // property catches up. Wait for the SDK state instead of calling join()
      // while still OFF_STAGE (which produces ERR2006).
      if(status!=="ACCEPTED_TO_JOIN_STAGE"&&status!=="ON_STAGE"&&String(announcedStatus||"").toUpperCase()==="ACCEPTED_TO_JOIN_STAGE"){
        callMessage("Your speaking access is approved. Syncing your stage connection…",false);
        status=await waitForApprovedLocalStage(currentMeeting);
      }
      if(meeting!==currentMeeting)return false;
      if(status==="ON_STAGE"){
        await enableMicrophoneAfterApprovedRequest(currentMeeting);
        return true;
      }
      if(status!=="ACCEPTED_TO_JOIN_STAGE"){
        callMessage("Your DCDS approval is saved. RealtimeKit is still synchronising stage access, so your microphone remains muted. DCDS will retry when the stage confirms approval.",false);
        return false;
      }
      callMessage("Your speaking access is approved. Connecting you to the stage…",false);
      await currentMeeting.stage.join();
      const joined=String(currentMeeting.stage.status||"").toUpperCase()==="ON_STAGE";
      if(joined){
        if(hasSpeakerAutoUnmutePending(activeCall&&activeCall.id)){
          await enableMicrophoneAfterApprovedRequest(currentMeeting);
        }else{
          callMessage("✓ You are on the speaking stage. Your microphone remains off until you choose to speak.",false);
        }
      }else{
        callMessage("You have stage access. RealtimeKit is finishing the connection; your microphone remains muted until the stage is ready.",false);
      }
      return joined;
    }catch(error){
      const detail=error&&error.message?String(error.message):String(error||"");
      if(/ERR2006|OFF_STAGE|current stage status/i.test(detail)){
        callMessage("Your approval is saved, but RealtimeKit has not completed the stage transition. Your microphone remains muted while DCDS waits for the stage update.",false);
      }else{
        callMessage(friendlyCallError(error),true);
      }
      console.warn("DCDS approved-stage join did not complete:",error);
      return false;
    }finally{
      if(meeting===currentMeeting){speakerStageJoinBusy=false;updateCallControlButtons();updateLocalMediaIndicators();}
      if(speakerStageAutoJoinMeeting===currentMeeting){speakerStageAutoJoinMeeting=null;speakerStageAutoJoinPromise=null;}
    }
  })();
  speakerStageAutoJoinPromise=pending;return await pending;
}

async function grantAlreadyApprovedStageRequests(currentMeeting){
  if(speakerStageRequestGrantBusy||!currentMeeting||currentMeeting!==meeting||!isAdmin()||!activeCall||!currentMeeting.stage)return;
  const stage=currentMeeting.stage,context=ctx();
  if(typeof stage.getAccessRequests!=="function"||typeof stage.grantAccess!=="function"||!context?.db)return;
  speakerStageRequestGrantBusy=true;
  try{
    const response=await stage.getAccessRequests();
    const pending=Array.isArray(response)?response:(Array.isArray(response?.data)?response.data:(Array.isArray(response?.participants)?response.participants:(response&&typeof response.toArray==="function"?response.toArray():[])));
    if(!pending.length||!activeCall||currentMeeting!==meeting)return;
    const appIds=[...new Set(pending.map(callParticipantAppId).filter(Boolean))];if(!appIds.length)return;
    const result=await context.db.from("dcds_community_call_participants").select("user_id").eq("call_id",activeCall.id).eq("speaker_approved",true).in("user_id",appIds);
    if(result.error)throw result.error;
    const approved=new Set((result.data||[]).map(row=>String(row.user_id)));
    const stageIds=[...new Set(pending.filter(person=>approved.has(callParticipantAppId(person))).map(callParticipantStageUserId).filter(Boolean))];
    if(stageIds.length&&currentMeeting===meeting)await stage.grantAccess(stageIds);
  }catch(error){console.warn("DCDS stage-request reconciliation failed:",error);}
  finally{speakerStageRequestGrantBusy=false;}
}
function bindCallStageEvents(currentMeeting){
  const stage=currentMeeting&&currentMeeting.stage;
  if(!stage||typeof stage.on!=="function"||dcdsStageEventsBound.has(stage))return;
  dcdsStageEventsBound.add(stage);
  const onStatus=(announcedStatus)=>{
    if(meeting!==currentMeeting)return;
    updateCallControlButtons();
    const eventStatus=String(announcedStatus&&announcedStatus.status||announcedStatus||"").toUpperCase();
    const status=eventStatus||String(stage.status||"").toUpperCase();
    if(status==="ACCEPTED_TO_JOIN_STAGE")void joinAcceptedCallStage(currentMeeting,"ACCEPTED_TO_JOIN_STAGE");
    else if(status==="ON_STAGE"&&hasSpeakerAutoUnmutePending(activeCall&&activeCall.id)){
      void enableMicrophoneAfterApprovedRequest(currentMeeting);
    }
  };
  stage.on("stageStatusUpdate",onStatus);
  // Approval notifications may precede the local status property update.
  stage.on("stageRequestApproved",()=>onStatus("ACCEPTED_TO_JOIN_STAGE"));
  if(isAdmin()){
    const reconcile=()=>void grantAlreadyApprovedStageRequests(currentMeeting);
    stage.on("newStageRequest",reconcile);
    stage.on("stageAccessRequestUpdate",reconcile);
  }
}

async function toggleCallMicrophone(){
  if(!meeting||!meeting.self||speakerStageJoinBusy)return;
  const currentMeeting=meeting,self=currentMeeting.self,enabled=self.audioEnabled===true;
  if(!enabled){
    let admin=!!(localCallAccess&&localCallAccess.is_admin)||isAdmin();
    let approved=admin||!!(localCallAccess&&(localCallAccess.speaker_approved||localCallAccess.speaking_mode==="all"))||
      !!(activeCall&&activeCall.speaking_mode==="all");
    if(!approved){
      const context=ctx();
      if(context?.db&&context.userId&&activeCall){
        try{
          const own=await context.db.from("dcds_community_call_participants").select("speaker_approved,speaker_requested_at")
            .eq("call_id",activeCall.id).eq("user_id",context.userId).maybeSingle();
          if(!own.error&&own.data){
            localCallAccess={...(localCallAccess||{}),is_admin:false,speaker_approved:!!own.data.speaker_approved,
              speaker_requested_at:own.data.speaker_requested_at,speaking_mode:activeCall.speaking_mode};
            approved=!!own.data.speaker_approved||activeCall.speaking_mode==="all";
          }
        }catch(error){console.warn("DCDS could not refresh the student's speaking permission:",error);}
      }
    }
    if(!approved){
      callMessage("Your microphone is locked until the DCDS administrator approves your request.",true);
      setHidden("dcdsRequestSpeak",false);updateCallControlButtons();return;
    }
    const stage=currentMeeting.stage;
    if(stage){
      let status=String(stage.status||"").toUpperCase();
      if(status==="OFF_STAGE"){
        if(typeof stage.requestAccess!=="function"){
          callMessage("Your DCDS approval is saved, but RealtimeKit stage access is unavailable. Please rejoin the call.",true);
          return;
        }
        try{
          callMessage("Your DCDS approval is saved. Confirming your live stage access…",false);
          await stage.requestAccess();
          status=String(stage.status||"").toUpperCase();
        }catch(error){callMessage(friendlyCallError(error),true);return;}
      }
      if(status==="ACCEPTED_TO_JOIN_STAGE"){
        if(!await joinAcceptedCallStage(currentMeeting))return;
      }else if(status==="REQUESTED_TO_JOIN_STAGE"){
        callMessage("Your stage request has been sent. Waiting for RealtimeKit to confirm access; your microphone remains off.",false);
        return;
      }else if(status==="OFF_STAGE"){
        callMessage("Your DCDS approval is saved, but RealtimeKit has not accepted stage access yet. Your stage request has been sent; please wait for the approval update.",false);
        return;
      }else if(status&&status!=="ON_STAGE"){
        callMessage("Your speaking-stage status is "+status+". Please wait for stage access before turning on your microphone.",false);
        return;
      }
    }
    if(meeting!==currentMeeting)return;
    const permission=self.permissions&&self.permissions.canProduceAudio;
    if(permission===false||permission==="NOT_ALLOWED"||permission==="CAN_REQUEST"){
      callMessage("Your DCDS approval is saved, but RealtimeKit has not enabled audio publishing for this session yet. Ask the administrator to approve your stage access again.",true);
      updateCallControlButtons();return;
    }
  }
  setDisabled("dcdsCallMicToggle",true);
  try{
    if(enabled)await self.disableAudio();
    else{
      await self.enableAudio();
      if(self.audioEnabled===true&&activeCall&&hasSpeakerAutoUnmutePending(activeCall.id)){
        setSpeakerAutoUnmutePending(activeCall.id,false);
      }
    }
  }catch(error){callMessage(friendlyCallError(error),true);}
  finally{setDisabled("dcdsCallMicToggle",false);updateCallControlButtons();updateLocalMediaIndicators();}
}

async function toggleCallCamera(){
  if(!meeting||!meeting.self||!activeCall||activeCall.call_type!=="video")return;
  const self=meeting.self;
  setDisabled("dcdsCallCameraToggle",true);
  try{
    if(self.videoEnabled===true)await self.disableVideo();else await self.enableVideo();
  }catch(error){callMessage(friendlyCallError(error),true);}
  finally{setDisabled("dcdsCallCameraToggle",false);updateCallControlButtons();updateLocalMediaIndicators();}
}

async function renderSpeakerChoices() {
  const root = $call("dcdsCallSpeakerChoices");
  const context = ctx();
  if (!root || !meeting || !isAdmin() || !activeCall || !context) return;

  const callId = String(activeCall.id);
  const renderVersion = ++speakerChoicesRenderVersion;
  const people = remoteParticipants();
  const statusResult = await context.db.from("dcds_community_call_participants")
    .select("user_id,speaker_approved,speaker_requested_at").eq("call_id", callId);

  // A slower request must never overwrite a newer call or participant snapshot.
  if (renderVersion !== speakerChoicesRenderVersion ||
      !root.isConnected || !meeting || !activeCall ||
      String(activeCall.id) !== callId) return;

  const statusByUser = new Map((!statusResult.error && statusResult.data || [])
    .map(item => [item.user_id, item]));
  const existingLabels = new Map();
  root.querySelectorAll(".dcds-call-speaker-choice").forEach(label => {
    const input = label.querySelector('input[type="checkbox"]');
    if (input && input.value) existingLabels.set(input.value, label);
  });
  const existingIds = Array.from(root.querySelectorAll('input[type="checkbox"]'))
    .map(input => input.value);
  const nextIds = people.map(person => callParticipantAppId(person)).filter(Boolean);

  if (!nextIds.length) {
    if (root.dataset.dcdsSpeakerEmpty !== "1") {
      const empty = document.createElement("p");
      empty.className = "small";
      empty.textContent = "No other members are connected yet. Their names and approval status will appear here when they join.";
      root.replaceChildren(empty);
      root.dataset.dcdsSpeakerEmpty = "1";
    }
    setDisabled("dcdsApproveSelected", true);
    setDisabled("dcdsRevokeSelected", true);
    return;
  }

  setDisabled("dcdsApproveSelected", speakerApprovalBusy);
  setDisabled("dcdsRevokeSelected", speakerApprovalBusy);
  root.dataset.dcdsSpeakerEmpty = "0";

  const sameParticipants = existingIds.length === nextIds.length &&
    existingIds.every((id, index) => id === nextIds[index]);

  // The usual 1.5-second refresh only updates labels in place. It never
  // replaces checkbox nodes, so taps, focus and selected members stay stable.
  if (sameParticipants) {
    people.forEach(person => {
      const appUserId = callParticipantAppId(person);
      const label = existingLabels.get(appUserId);
      if (!label) return;
      const status = statusByUser.get(appUserId);
      const statusText = status?.speaker_approved ? "Approved to speak"
        : status?.speaker_requested_at ? "Requested to speak"
        : person.stageStatus === "REQUESTED_TO_JOIN_STAGE" ? "Requested to speak"
        : "Waiting for approval";
      const name = label.querySelector("span");
      const nextText = String(person.name || person.displayName || "Group member") + " · " + statusText;
      if (name && name.textContent !== nextText) name.textContent = nextText;
    });
    return;
  }

  // Only rebuild when the actual participant list changes. Reuse existing
  // labels for members who remain connected, preserving their checkbox state.
  const selectedIds = new Set(Array.from(root.querySelectorAll('input[type="checkbox"]:checked'))
    .map(input => input.value));
  const fragment = document.createDocumentFragment();
  people.forEach(person => {
    const appUserId = callParticipantAppId(person);
    if (!appUserId) return;
    let label = existingLabels.get(appUserId);
    if (!label) {
      label = document.createElement("label");
      label.className = "dcds-call-speaker-choice";
      const box = document.createElement("input");
      box.type = "checkbox";
      box.value = appUserId;
      box.dataset.speakerId = appUserId;
      const name = document.createElement("span");
      label.append(box, name);
    }
    const box = label.querySelector('input[type="checkbox"]');
    const name = label.querySelector("span");
    if (box) box.checked = selectedIds.has(appUserId);
    const status = statusByUser.get(appUserId);
    const statusText = status?.speaker_approved ? "Approved to speak"
      : status?.speaker_requested_at ? "Requested to speak"
      : person.stageStatus === "REQUESTED_TO_JOIN_STAGE" ? "Requested to speak"
      : "Waiting for approval";
    if (name) name.textContent = String(person.name || person.displayName || "Group member") + " · " + statusText;
    fragment.append(label);
  });
  root.replaceChildren(fragment);
}
function selectedSpeakerIds() {
  const root = $call("dcdsCallSpeakerChoices");
  if (!root) return [];
  return Array.from(root.querySelectorAll("input[type=checkbox]:checked")).map(input => input.value);
}
async function initMeeting(authToken, callInfo) {
  if (!window.customElements || !customElements.get("rtk-participants-audio")) {
    await customElements.whenDefined("rtk-participants-audio");
  }
  if (meeting) {
    clearLocalMediaListeners();
    stopLocalVoiceActivityMonitor();
    detachActiveSpeakerListeners();
    await disposeCallNoiseCancellation();
    if (speakerRefreshTimer) clearInterval(speakerRefreshTimer);
    speakerRefreshTimer = null;
    if (callDurationTimer) clearInterval(callDurationTimer);
    callDurationTimer = null;
    clearCallParticipantStrip();
    try { await meeting.leave(); } catch (_) {}
    meeting = null;
  }
  meetingElement = $call("dcdsCallAudioOutput");
  if (!meetingElement) throw new Error("The DCDS call audio output is not available on this page.");
  if(ensureCallAudioAmplifier()){
    meetingElement.preloadedAudioElem=callOutputAudioElement;
  }else{
    meetingElement.preloadedAudioElem=undefined;
  }

  activeCall = callInfo.call || activeCall;
  if(activeCall&&activeCall.id){
    syncCallTimerSource();
    updateCallHeader();
    await loadCallQuickReactions(ctx(),activeCall.id);
  }
  localCallAccess = {
    is_admin: !!callInfo.is_admin,
    speaker_approved: !!callInfo.speaker_approved,
    speaker_requested_at: callInfo.speaker_requested_at || null,
    speaking_mode: callInfo.speaking_mode || activeCall?.speaking_mode || "approval"
  };
  setCallNetworkHelpVisible(false);
  meeting = await initializeRealtimeKitWithRetry(authToken);
  const nativeRouter=getNativeCallAudioRouter();
  if(nativeRouter&&typeof nativeRouter.setSpeakerphone==="function"){
    try{
      const route=await nativeRouter.setSpeakerphone({enabled:false});
      setSpeakerButtonState(callOutputGain>1.01);
    }catch(error){
      console.warn("DCDS could not set the normal Android call route:",error);
    }
  }
  callSpeakerMode="normal";
  applyCallOutputGain(1);
  if(getCallAudioSession()&&callAudioSessionOriginalType===null)setCallAudioSessionMode("play-and-record");
  attachLocalMediaListeners();
  setHidden("dcdsCallStage", false);
  document.body.classList.add("dcds-call-open");
  setTopLevelSignatureSoundHidden(true);
  setHidden("dcdsLeaveCall", true);
  updateCallHeader();
  const stage = $call("dcdsCallStage");
  if (stage) window.requestAnimationFrame(() => stage.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  callMessage("Connecting to the group call…");

  try {
    await withCallTimeout(
      ()=>meeting.join(),
      20000,
      "The direct meeting connection did not finish"
    );
  } catch (directError) {
    // The Worker has already issued a valid participant token. On mobile networks,
    // the direct WebRTC media route can still fail after token issuance. Retry once
    // through RealtimeKit's secure relay before reporting that the call is unusable.
    const shouldTryRelay=shouldTrySecureCallRelay(directError);
    if(shouldTryRelay){
      callMessage("The direct connection did not complete. Reconnecting this student through the secure relayed call route…",false);
      const failedMeeting=meeting;
      clearLocalMediaListeners();
      stopLocalVoiceActivityMonitor();
      try{await failedMeeting?.leave();}catch(leaveError){console.warn("DCDS direct call attempt could not close cleanly before relay retry:",leaveError);}
      meeting=null;
      try{
        meeting=await withCallTimeout(
          ()=>RealtimeKitClient.init({
            authToken,
            defaults:{audio:false,video:false},
            overrides:{forceRelay:true}
          }),
          20000,
          "The secure relay could not initialise the meeting"
        );
        attachLocalMediaListeners();
        await withCallTimeout(
          ()=>meeting.join(),
          20000,
          "The secure relayed meeting connection did not finish"
        );
        callMessage("✓ Connected using the secure relayed call route.",false);
      }catch(relayError){
        clearLocalMediaListeners();
        stopLocalVoiceActivityMonitor();
        try{await meeting?.leave();}catch(leaveError){console.warn("DCDS relayed call attempt could not close cleanly:",leaveError);}
        meeting=null;
        if(meetingElement)meetingElement.meeting=null;
        await disposeCallAudioAmplifier();
        clearCallParticipantStrip();
        setHidden("dcdsCallStage",true);
        setHidden("dcdsJoinCall",false);
        setHidden("dcdsLeaveCall",true);
        setHidden("dcdsRequestSpeak",true);
        setHidden("dcdsAdminCallControls",true);
        setHidden("dcdsManualSpeakerBox",true);
        setHidden("dcdsEndCall",true);
        setCallNetworkHelpVisible(true);
        const directDetail=directError&&directError.message?directError.message:"The direct RealtimeKit connection did not finish.";
        const relayDetail=relayError&&relayError.message?relayError.message:"RealtimeKit did not complete the relayed room join.";
        const wrapped=new Error("DCDS approved your access, but the meeting did not connect. Direct route: "+directDetail+" Secure relay: "+relayDetail);
        wrapped.cause=relayError||directError;
        throw wrapped;
      }
    }else{
      clearLocalMediaListeners();
      stopLocalVoiceActivityMonitor();
      try{await meeting?.leave();}catch(_) {}
      meeting=null;
      if(meetingElement)meetingElement.meeting=null;
      await disposeCallAudioAmplifier();
      clearCallParticipantStrip();
      setHidden("dcdsCallStage",true);
      setHidden("dcdsJoinCall",false);
      setHidden("dcdsLeaveCall",true);
      setHidden("dcdsRequestSpeak",true);
      setHidden("dcdsAdminCallControls",true);
      setHidden("dcdsManualSpeakerBox",true);
      setHidden("dcdsEndCall",true);
      const detail=directError&&directError.message?directError.message:"RealtimeKit did not complete the room join.";
      throw new Error("The group call could not connect: "+detail);
    }
  }

  bindCallStageEvents(meeting);
  if(String(meeting.stage&&meeting.stage.status||"").toUpperCase()==="ACCEPTED_TO_JOIN_STAGE")void joinAcceptedCallStage(meeting);
  // RealtimeKit supplies remote audio and the DCDS page owns the visible participant layout and controls.
  try{
    if(meeting.participants&&typeof meeting.participants.setViewMode==="function"){
      await meeting.participants.setViewMode("ACTIVE_GRID");
    }
  }catch(error){console.warn("DCDS participant active-grid mode could not be selected:",error);}
  setCallNetworkHelpVisible(false);
  meetingElement.meeting = meeting;
  attachActiveSpeakerListeners();
  const notificationElement=$call("dcdsCallNotifications");
  if(notificationElement)notificationElement.meeting=meeting;
  const dialogManager=$call("dcdsCallDialogManager");
  if(dialogManager)dialogManager.meeting=meeting;
  setHidden("dcdsLeaveCall", !!callInfo.is_admin);
  setHidden("dcdsJoinCall", true);
  setHidden("dcdsRequestSpeak", !!callInfo.is_admin || callInfo.speaking_mode === "all" || !!callInfo.speaker_approved);
  setHidden("dcdsAdminCallControls", !callInfo.is_admin);
  setHidden("dcdsManualSpeakerBox", !callInfo.is_admin);
  setHidden("dcdsEndCall", !callInfo.is_admin);
  const hostTools = $call("dcdsCallHostTools");
  if (hostTools) hostTools.hidden = false;
  await refreshCallSpeakerDevices();
  updateCallNoiseButton();
  updateCallControlButtons();
  updateCallHeader();
  window.DCDSCommunitySound?.play("connected");
  callMessage("Connected. Your microphone and camera start off. Use the DCDS controls below when you are ready.");
  if (speakerRefreshTimer) clearInterval(speakerRefreshTimer);
  speakerRefreshTimer = setInterval(()=>{
    void renderSpeakerChoices().catch(error=>{
      console.warn("DCDS speaker permission list refresh failed:",error);
    });
    void renderCallParticipants();
  },1500);
  if (callDurationTimer) clearInterval(callDurationTimer);
  callDurationTimer = setInterval(updateCallHeader,1000);
  await renderCallParticipants();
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
    if(result?.call?.id){
      const pushContext=ctx();
      if(pushContext?.db?.functions?.invoke){
        void pushContext.db.functions.invoke("dcds-community-push",{body:{action:"call",callId:result.call.id}})
          .then(pushResult=>{if(pushResult.error)console.warn("DCDS background call alert was not sent:",pushResult.error);})
          .catch(error=>console.warn("DCDS background call alert failed:",error));
      }
    }
    if(result&&result.call){
      activeCall=result.call;
      callTimerFrozenRecord=null;
      syncCallTimerSource();
      updateCallHeader();
    }
    await initMeeting(result.auth_token, { ...result, is_admin: true, call_type: type });
    await refreshCallPanel();
  } catch (error) {
    callMessage(friendlyCallError(error),true);
    // The Worker may have created the call even if the browser lost its response.
    try{await refreshCallPanel();}catch(refreshError){console.warn("DCDS could not reconcile the group call after a start failure:",refreshError);}
  } finally {
    setDisabled(type === "audio" ? "dcdsStartAudioCall" : "dcdsStartVideoCall", false);
  }
}
async function joinCall(expectedCallId) {
  const incomingCallId=expectedCallId||activeCall?.id;
  if(incomingCallId){
    window.DCDSCommunitySound?.hideIncomingCall(incomingCallId);
    window.DCDSCommunitySound?.stopRingtone(incomingCallId);
  }
  const room = currentRoom();
  if (!room) {
    callMessage("Choose a group before joining a call.", true);
    throw new Error("Choose a group before joining the call.");
  }
  if (expectedCallId) {
    const latest=await loadActiveCall(room);
    if(!latest||String(latest.id)!==String(expectedCallId)){
      await refreshCallPanel();
      throw new Error("This group call has ended or is no longer available.");
    }
    activeCall=latest;
  }
  if (!activeCall) {
    callMessage("There is no live call in this group right now. The audio and video start buttons appear when no call is active.", true);
    await refreshCallPanel();
    throw new Error("There is no live call in this group right now.");
  }
  if (!callApiReady || !callUiReady) {
    const message=!callApiReady
      ? "The secure DCDS call service is not ready yet. Use Retry call setup, then try Join again."
      : "The meeting controls are still loading. Use Retry call setup, then try Join again.";
    lastCallJoinError=new Error(message);
    callMessage(message,true);
    return;
  }
  setDisabled("dcdsJoinCall", true);
  callMessage("Joining the group call…");
  try {
    const result = await callApi("/calls/join", { room_id: room.id, call_id: activeCall.id });
    await initMeeting(result.auth_token, result);
    await refreshCallPanel();
  } catch (error) {
    lastCallJoinError=error instanceof Error?error:new Error(String(error||"The call could not connect."));
    callMessage(friendlyCallError(lastCallJoinError),true);
  } finally {
    setDisabled("dcdsJoinCall", false);
  }
}
async function requestToSpeak() {
  if (!meeting || !activeCall) return;
  const currentMeeting=meeting,callId=String(activeCall.id);
  setDisabled("dcdsRequestSpeak", true);
  try {
    const result=await callApi("/calls/request-speaking", { call_id: callId });
    localCallAccess={...(localCallAccess||{}),speaker_requested_at:result.requested_at||new Date().toISOString()};
    setSpeakerAutoUnmutePending(callId,true);
    let stageRequestWarning="";
    const stage=currentMeeting.stage;
    if(stage&&String(stage.status||"").toUpperCase()==="OFF_STAGE"){
      if(typeof stage.requestAccess==="function"){
        try{await stage.requestAccess();}
        catch(error){
          stageRequestWarning=" Your DCDS hand-raise is saved, but RealtimeKit did not receive the stage request. Stay in the call while the administrator reviews it.";
          console.warn("DCDS hand-raise could not be forwarded to RealtimeKit stage:",error);
        }
      }else{
        stageRequestWarning=" Your DCDS hand-raise is saved; this call could not send the RealtimeKit stage request automatically.";
      }
    }
    await refreshCallPanel();
    await renderCallParticipants();
    callMessage("✋ Your hand is raised. When the administrator approves you, DCDS will automatically join you to the speaking stage and turn on your microphone."+stageRequestWarning,!!stageRequestWarning);
    const status=String(stage&&stage.status||"").toUpperCase();
    if(meeting===currentMeeting&&status==="ACCEPTED_TO_JOIN_STAGE")void joinAcceptedCallStage(currentMeeting);
    else if(meeting===currentMeeting&&status==="ON_STAGE")void enableMicrophoneAfterApprovedRequest(currentMeeting);
  } catch (error) {
    callMessage(friendlyCallError(error),true);
  } finally { setDisabled("dcdsRequestSpeak", false); }
}

async function approveAll(){
  if(!activeCall){showCallActionNotice("There is no active group call to approve.");return;}
  setDisabled("dcdsApproveAll",true);
  try{
    const stageMatch=stageUserIdsForAllRemoteParticipants(),count=remoteParticipants().length;
    if(stageMatch.userIds.length!==count)throw new Error("DCDS could not match every connected member to a RealtimeKit stage identity. Refresh the participant list and try again.");
    await callApi("/calls/speaking-mode",{call_id:activeCall.id,mode:"all"});
    if(stageMatch.userIds.length){
      if(!meeting?.stage||typeof meeting.stage.grantAccess!=="function")throw new Error("RealtimeKit stage approval is unavailable. Please retry call setup.");
      await meeting.stage.grantAccess(stageMatch.userIds);
    }
    await refreshCallPanel();
    showCallActionNotice(count
      ?"✓ RealtimeKit speaking access granted to everyone. Members with a pending hand raise will connect and activate their microphone after stage approval; everyone else remains muted."
      :"✓ Open-speaking mode is now active. New members can speak when they join the call.");
  }catch(error){showCallActionNotice(friendlyCallError(error),true);}
  finally{setDisabled("dcdsApproveAll",false);}
}

async function requireApproval(){
  if(!activeCall){showCallActionNotice("There is no active group call to change.");return;}
  setDisabled("dcdsRequireApproval",true);
  try{
    const stageMatch=stageUserIdsForAllRemoteParticipants(),count=remoteParticipants().length;
    if(stageMatch.userIds.length!==count)throw new Error("DCDS could not match every connected member to a RealtimeKit stage identity. Refresh the participant list and try again.");
    await callApi("/calls/speaking-mode",{call_id:activeCall.id,mode:"approval"});
    if(stageMatch.userIds.length&&meeting?.stage&&typeof meeting.stage.kick==="function"){
      await meeting.stage.kick(stageMatch.userIds);
    }
    await refreshCallPanel();
    showCallActionNotice(count
      ?"✓ Approval-required mode is active. Connected members have been removed from the speaking stage."
      :"✓ Approval-required mode is now active. Members joining this call will need administrator approval before speaking.");
  }catch(error){showCallActionNotice(friendlyCallError(error),true);}
  finally{setDisabled("dcdsRequireApproval",false);}
}

async function updateSelectedSpeakers(approved){
  if(!meeting||!activeCall||speakerApprovalBusy)return;
  const appUserIds=selectedSpeakerIds();
  if(!appUserIds.length){showCallActionNotice("Select one or more connected members first.",true);return;}
  const stageMatch=stageUserIdsForAppUsers(appUserIds);
  if(stageMatch.userIds.length!==appUserIds.length){
    showCallActionNotice("DCDS could not match every selected member to a RealtimeKit stage identity. Refresh the participant list and try again.",true);
    return;
  }
  const callId=String(activeCall.id),currentMeeting=meeting;
  speakerApprovalBusy=true;setDisabled("dcdsApproveSelected",true);setDisabled("dcdsRevokeSelected",true);
  try{
    await callApi("/calls/approvals",{call_id:callId,user_ids:appUserIds,approved});
    if(meeting!==currentMeeting||!activeCall||String(activeCall.id)!==callId)throw new Error("The group call changed while approval was being saved.");
    const stage=currentMeeting.stage;
    if(approved){
      if(!stage||typeof stage.grantAccess!=="function")throw new Error("RealtimeKit stage approval is unavailable. Please retry call setup.");
      await stage.grantAccess(stageMatch.userIds);
    }else if(stage&&typeof stage.kick==="function")await stage.kick(stageMatch.userIds);
    if(activeCall&&String(activeCall.id)===callId)await renderSpeakerChoices();
    showCallActionNotice(approved
      ?"✓ RealtimeKit stage access granted. Members who raised their hand will connect and activate their microphone automatically after stage approval; direct approvals stay muted."
      :"✓ Speaking access revoked and selected members removed from the speaking stage.");
  }catch(error){showCallActionNotice(friendlyCallError(error),true);}
  finally{
    speakerApprovalBusy=false;
    const hasMembers=remoteParticipants().length>0;
    setDisabled("dcdsApproveSelected",!hasMembers);setDisabled("dcdsRevokeSelected",!hasMembers);
  }
}

async function muteEveryone(){
  if(!meeting||!activeCall)return;
  setDisabled("dcdsMuteAll",true);
  try{
    const result=await callApi("/calls/mute-all",{call_id:activeCall.id});
    await refreshCallPanel();
    const count=Number(result&&result.muted_participants_count||0);
    showCallActionNotice(count
      ?"✓ Muted "+count+" connected group member"+(count===1?"":"s")+". Their speaking permission is unchanged."
      :"You are the only participant connected right now. There is no other member to mute; your own microphone was not changed.");
  }catch(error){
    showCallActionNotice(friendlyCallError(error),true);
  }finally{setDisabled("dcdsMuteAll",false);}
}
async function leaveCall(options={}) {
  if (!meeting) return;
  window.DCDSCommunitySound?.play("ended");
  const shouldRefresh=options.refresh!==false;
  if(activeCall&&activeCall.id)setSpeakerAutoUnmutePending(activeCall.id,false);
  if(!options.ended)await clearMyCallQuickReaction();
  if(callReactionChannel){
    try{await ctx()?.db?.removeChannel(callReactionChannel);}catch(_){}
    callReactionChannel=null;
    callReactionCallId=null;
    callReactionMap=new Map();
  }
  updateCallReactionUI();
  setDisabled("dcdsLeaveCall", true);
  clearLocalMediaListeners();
  stopLocalVoiceActivityMonitor();
  detachActiveSpeakerListeners();
  await disposeCallNoiseCancellation();
  await resetNativeCallAudioRoute();
  try { await meeting.leave(); } catch (_) {}
  meeting = null;
  if(meetingElement)meetingElement.meeting=null;
  await disposeCallAudioAmplifier();
  localCallAccess = null;
  if (speakerRefreshTimer) clearInterval(speakerRefreshTimer);
  speakerRefreshTimer = null;
  if (callDurationTimer) clearInterval(callDurationTimer);
  callDurationTimer = null;
  if (meetingElement) meetingElement.meeting = null;
  clearCallParticipantStrip();
  setHidden("dcdsCallStage", true);
  setHidden("dcdsJoinCall", false);
  setHidden("dcdsLeaveCall", true);
  setHidden("dcdsRequestSpeak", true);
  setHidden("dcdsAdminCallControls", true);
  setHidden("dcdsManualSpeakerBox", true);
  setHidden("dcdsEndCall", true);
  callMessage(options.message||"You left the call. The group call may still be active.");
  if(shouldRefresh)await refreshCallPanel();
}
async function endCall() {
  if (!activeCall) return;
  setDisabled("dcdsEndCall", true);
  try {
    const endingCall={...activeCall};
    const endResult=await callApi("/calls/end", { call_id: activeCall.id });
    const endedResult=await ctx().db.from("dcds_community_calls")
      .select("id,room_id,call_type,status,started_at,ended_at")
      .eq("id",endingCall.id).maybeSingle();
    if(!endedResult.error&&endedResult.data)rememberEndedCall({...endingCall,...endedResult.data});
    await leaveCall({refresh:false,ended:true,message:"The administrator ended the group call."});
    activeCall = null;
    if(endResult&&endResult.summary_posted===true){
      const duration=endResult.duration_clock||"";
      callMessage("The group call ended. " +(duration?"Final duration: "+duration+". ":"")+"The duration summary was posted in the group.");
    }else if(endResult&&endResult.summary_posted===false){
      callMessage("The group call ended, but its duration summary could not be posted. Please notify the group administrator.",true);
    }else{
      callMessage("The administrator ended the group call.");
    }
    await refreshCallPanel();
  } catch (error) {
    callMessage(friendlyCallError(error),true);
  } finally { setDisabled("dcdsEndCall", false); }
}
async function checkCallServiceHealth(){
  callApiReady=false;
  callApiLoadError="";
  for(let attempt=0;attempt<2;attempt++){
    try{
      const controller=new AbortController();
      const timeoutId=window.setTimeout(()=>controller.abort(),10000);
      let response;
      try{
        response=await fetch(COMMUNITY_CALLS_API+"/health",{cache:"no-store",signal:controller.signal});
      }finally{
        window.clearTimeout(timeoutId);
      }
      let healthData={};
      try{healthData=await response.json();}catch(_){}
      callApiReady=response.ok&&healthData.ready===true&&healthData.realtimekit_api==="authenticated";
      if(!callApiReady){
        callApiLoadError=String(healthData.error||healthData.message||
          (!response.ok?"Health check returned HTTP "+response.status:"The service did not confirm RealtimeKit authentication."));
      }
      break;
    }catch(error){
      callApiReady=false;
      callApiLoadError=error&&error.name==="AbortError"
        ?"The call-service health check timed out after 10 seconds."
        :error&&error.message?error.message:"The call-service health request failed.";
      console.warn("DCDS Community Calls health check failed (attempt "+(attempt+1)+"):",error);
      if(attempt===0)await new Promise(resolve=>window.setTimeout(resolve,700));
    }
  }
  callApiCheckCompleted=true;
  return callApiReady;
}
async function loadCallMeetingInterface(forceRetry = false){
  callUiReady=false;
  uiKitLoadError=null;
  try{
    await loadRealtimeKitSdk(forceRetry);
    await Promise.race([
      defineCustomElements(),
      new Promise((_,reject)=>setTimeout(()=>reject(new Error("RealtimeKit meeting UI initialisation timed out.")),12000))
    ]);
    const requiredElements=["rtk-participants-audio","rtk-notifications","rtk-dialog-manager"];
    await Promise.all(requiredElements.map(name=>Promise.race([
      window.customElements&&customElements.get(name)?Promise.resolve():customElements.whenDefined(name),
      new Promise((_,reject)=>setTimeout(()=>reject(new Error("RealtimeKit support component was not registered: "+name)),8000))
    ])));
    callUiReady=!!(RealtimeKitClient&&typeof RealtimeKitClient.init==="function"&&
      requiredElements.every(name=>customElements.get(name)));
    if(!callUiReady)throw new Error("RealtimeKit loaded, but one or more call controls were not registered.");
  }catch(error){
    callUiReady=false;
    uiKitLoadError=error;
    console.warn("DCDS RealtimeKit meeting UI failed to initialise:",error);
  }
  return callUiReady;
}
function updateCallRetryControl(){
  const button=$call("dcdsCallRetry");
  if(!button)return;
  const failed=callApiCheckCompleted&&(!callApiReady||!callUiReady)&&!callSetupBusy;
  button.hidden=!failed;
  button.disabled=callRetryBusy;
  button.textContent=callRetryBusy?"Checking call service…":"Retry call setup";
  button.setAttribute("aria-busy",callRetryBusy?"true":"false");
}
async function retryCallSetup(){
  if(callRetryBusy||callSetupBusy)return;
  callRetryBusy=true;
  callSetupBusy=true;
  updateCallRetryControl();
  callMessage("Rechecking the DCDS call service and meeting controls…",false);
  ["dcdsStartAudioCall","dcdsStartVideoCall","dcdsJoinCall"].forEach(id=>setDisabled(id,true));
  try{
    await checkCallServiceHealth();
    await loadCallMeetingInterface(true);
    await refreshCallPanel();
    if(!callApiReady){
      callMessage("Call service is still unavailable: "+(callApiLoadError||"RealtimeKit authentication was not confirmed."),true);
    }else if(!callUiReady){
      callMessage("Meeting controls are still unavailable: "+(uiKitLoadError&&uiKitLoadError.message?uiKitLoadError.message:"RealtimeKit UI could not initialise."),true);
    }else{
      callMessage("✓ Call setup is ready. You can now start or join a group call.",false);
    }
  }finally{
    callRetryBusy=false;
    callSetupBusy=false;
    updateCallRetryControl();
    await refreshCallPanel();
  }
}
function bind(id, handler) {
  const button = $call(id);
  if (button) button.addEventListener("click", () => {
    if(["dcdsStartAudioCall","dcdsStartVideoCall","dcdsJoinCall"].includes(id)){
      ensureCallAudioAmplifier();
    }
    void handler();
  });
}
async function init() {
  const context = ctx();
  if (!context) {
    console.error("DCDS Community call controller started before the student Community context was available.");
    const status=$call("chatStatus");
    if(status){status.hidden=false;status.textContent="DCDS call controls could not connect to the selected group. Reload the Community page to retry.";}
    return;
  }
  const panel = $call("dcdsCommunityCallPanel");
  if (!panel) {
    console.error("DCDS Community call controller could not find its call panel in the current page.");
    const status=$call("chatStatus");
    if(status){status.hidden=false;status.textContent="DCDS call controls are missing from this Community page version. Reload the latest Student Community page.";}
    return;
  }

  // Publish the refresh hook and bind controls before loading third-party UI.
  // This lets the admin page render room/call status even if the meeting UI CDN is slow.
  window.dcdsCommunityCallRefresh = refreshCallPanel;
  bind("dcdsCallRetry", retryCallSetup);
  bind("dcdsStartAudioCall", () => startCall("audio"));
  bind("dcdsStartVideoCall", () => startCall("video"));
  bind("dcdsJoinCall", joinCall);
  bind("dcdsRemindEveryone",sendCallReminder);
  bind("dcdsRequestSpeak", requestToSpeak);
  bind("dcdsApproveAll", approveAll);
  bind("dcdsRequireApproval", requireApproval);
  bind("dcdsApproveSelected", () => updateSelectedSpeakers(true));
  bind("dcdsRevokeSelected", () => updateSelectedSpeakers(false));
  bind("dcdsMuteAll", muteEveryone);
  bind("dcdsLeaveCall", leaveCall);
  bind("dcdsEndCall", endCall);
  bind("dcdsCallMicToggle", toggleCallMicrophone);
  bind("dcdsCallCameraToggle", toggleCallCamera);
  bind("dcdsCallSpeakerToggle",toggleCallSpeaker);
  bind("dcdsCallNoiseToggle",toggleCallNoiseCancellation);
  document.querySelectorAll("#dcdsCallQuickReactions [data-call-reaction]").forEach(button=>{
    button.addEventListener("click",()=>void toggleCallQuickReaction(button.dataset.callReaction));
  });
  const hostTools=$call("dcdsCallHostTools");
  if(hostTools&&!hostTools.dataset.dcdsScrollResetBound){
    hostTools.dataset.dcdsScrollResetBound="1";
    hostTools.addEventListener("toggle",()=>{
      if(!hostTools.open)return;
      const sheet=hostTools.querySelector(".dcds-call-host-tools-panel");
      if(sheet)sheet.scrollTop=0;
    });
  }
  const closeHostTools=()=>{const details=$call("dcdsCallHostTools");if(details)details.open=false;};
  bind("dcdsCallHostToolsClose",closeHostTools);
  bind("dcdsCallHostToolsBackdrop",closeHostTools);
  bindCallVolumeBoostControl();
  const speakerSelect=$call("dcdsCallSpeakerSelect");
  if(speakerSelect)speakerSelect.addEventListener("change",()=>{void changeCallSpeakerDevice();});

  // Show a useful call status first, even when the network or SDK cannot initialise.
  callSetupBusy=true;
  try{
  await refreshCallPanel();
  await checkCallServiceHealth();
  await refreshCallPanel();
  await loadCallMeetingInterface();
  await refreshCallPanel();
  if (!callApiReady) {
    callMessage("The room loaded, but the call service is unavailable: "+(callApiLoadError||"RealtimeKit authentication was not confirmed.")+" Use Retry call setup.", true);
  } else if (!callUiReady) {
    callMessage("The call service is connected, but the meeting interface failed to load: "+(uiKitLoadError&&uiKitLoadError.message?uiKitLoadError.message:"RealtimeKit UI could not initialise.")+" Use Retry call setup.", true);
  }
  }finally{
    callSetupBusy=false;
    updateCallRetryControl();
    await refreshCallPanel();
  }
}
window.dcdsCommunityCallRefresh = refreshCallPanel;
window.dcdsCommunityHasJoinedCall = callId => !!(meeting&&activeCall&&String(activeCall.id)===String(callId));
window.dcdsCommunityJoinLiveCall = async (roomId,callId) => {
  const room=currentRoom();
  if(!room||String(room.id)!==String(roomId))throw new Error("Open the correct group before joining its call.");
  // The call module may still be loading while the student has already received
  // the room invitation. Wait for the first setup attempt instead of starting a
  // second RealtimeKit initialisation alongside it.
  if(callSetupBusy){
    const deadline=Date.now()+20000;
    while(callSetupBusy&&Date.now()<deadline){
      await new Promise(resolve=>window.setTimeout(resolve,150));
    }
  }
  if(callSetupBusy)throw new Error("The meeting controls are still starting. Tap Join again in a moment.");
  if(!callApiCheckCompleted)await checkCallServiceHealth();
  if(!callApiReady)throw new Error("The secure DCDS call service is not ready yet. Tap Retry call setup and try again.");
  if(!callUiReady)await loadCallMeetingInterface();
  if(!callUiReady)throw new Error("The meeting interface is still loading. Tap Retry call setup, then Join again.");
  const latest=await loadActiveCall(room);
  if(!latest||String(latest.id)!==String(callId))throw new Error("This group call has ended or is no longer available.");
  activeCall=latest;
  await refreshCallPanel();
  lastCallJoinError=null;
  await joinCall(callId);
  if(!meeting)throw new Error(lastCallJoinError?.message||"DCDS could not confirm that you entered the meeting. Please try Join again.");
  return true;
};
void init().catch(error=>{
  console.error("DCDS Community call controller startup failed:",error);
  const status=$call("chatStatus");
  if(status){
    status.hidden=false;
    status.textContent="DCDS call setup could not finish: "+String(error&&error.message||error);
  }
});
window.addEventListener("pagehide", () => {
  void resetNativeCallAudioRoute();
  setTopLevelSignatureSoundHidden(false);
  detachActiveSpeakerListeners();
  if (speakerRefreshTimer) clearInterval(speakerRefreshTimer);
  if (callDurationTimer) clearInterval(callDurationTimer);
  if (meetingElement) meetingElement.meeting = null;
  if (callReactionChannel) {
    try{void ctx()?.db?.removeChannel(callReactionChannel);}catch(_){}
    callReactionChannel=null;
  }
  if (meeting) { clearLocalMediaListeners(); void meeting.leave(); }
  void disposeCallAudioAmplifier();
  clearCallParticipantStrip();
});
