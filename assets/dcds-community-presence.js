/* DCDS app-wide online sessions using anonymous Supabase Realtime Presence.
 * One random ephemeral key per app-shell tab; no student identifiers are broadcast.
 */
(function(){
  'use strict';
  const SUPABASE_URL='https://qxsenflgaweeadvggnyp.supabase.co';
  const SUPABASE_KEY='sb_publishable_pjQHFevEKbynxM710gAHAA_a33-yeNP';
  const frame=document.getElementById('dcdsAppFrame');
  if(!frame||!window.supabase?.createClient)return;
  let presenceKey;
  try{
    presenceKey='shell-'+(crypto.randomUUID?crypto.randomUUID():Math.random().toString(36).slice(2)+Date.now());
  }catch(_){presenceKey='shell-'+Math.random().toString(36).slice(2)+Date.now();}
  const client=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
  });
  let channel=null;
  let disposed=false;
  function publish(){
    if(disposed||!channel)return;
    const count=Object.keys(channel.presenceState()||{}).length;
    window.__dcdsCommunityPulseOnline=count;
    try{
      frame.contentWindow?.postMessage({type:'DCDS_COMMUNITY_PULSE_PRESENCE',count},location.origin);
    }catch(_){}
  }
  channel=client.channel('dcds-community-pulse',{config:{presence:{key:presenceKey}}});
  channel.on('presence',{event:'sync'},publish);
  channel.on('presence',{event:'join'},publish);
  channel.on('presence',{event:'leave'},publish);
  channel.subscribe(async status=>{
    if(status==='SUBSCRIBED'){
      try{await channel.track({connected_at:new Date().toISOString()});}
      catch(error){console.warn('DCDS community presence could not be tracked',error);}
      publish();
    }
  });
  window.addEventListener('pagehide',()=>{
    disposed=true;
    if(channel)channel.unsubscribe();
  },{once:true});
})();
