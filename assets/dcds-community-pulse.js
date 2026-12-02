/* DCDS Community Pulse: aggregate member count + all-app online sessions. */
(function(){
  'use strict';
  if((location.pathname.split('/').pop()||'index.html').toLowerCase()!=='index.html')return;

  function el(tag,cls,text){
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    if(text!==undefined)node.textContent=text;
    return node;
  }
  function avatar(){
    const wrap=el('span','dcds-pulse-avatar');
    wrap.setAttribute('aria-hidden','true');
    wrap.innerHTML='<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="8" r="4" fill="currentColor" opacity=".98"/><path d="M4.5 21c.55-4.4 3.15-6.7 7.5-6.7s6.95 2.3 7.5 6.7" fill="currentColor" opacity=".98"/></svg>';
    const photo=el('img','dcds-pulse-avatar-image');
    photo.alt='';
    photo.decoding='async';
    photo.loading='eager';
    photo.fetchPriority='high';
    wrap.appendChild(photo);
    return wrap;
  }
  const launcher=document.getElementById('dcds-deyriva-global-launcher');
  if(!launcher||document.getElementById('dcds-community-pulse'))return;
  launcher.classList.add('dcds-home-pulse-row');

  const link=el('a');
  link.id='dcds-community-pulse';
  link.href='./student-community.html';
  link.setAttribute('aria-label','Open the DCDS Community: member count and online sessions');
  const faces=el('span','dcds-pulse-faces');
  for(let i=0;i<4;i++)faces.appendChild(avatar());
  const faceSlots=Array.from(faces.children);
  const FACE_ROTATION_MS=180000;
  const PRIVATE_MEDIA_API=location.hostname.toLowerCase().endsWith('.pages.dev')
    ?'https://dcds-dev-private-media.dechampions03.workers.dev'
    :'https://dcds-public-media.dechampions03.workers.dev';
  let faceObjectUrls=new Map();
  let faceRefreshBusy=false;
  let lastFaceRefreshAt=0;
  const copy=el('span','dcds-pulse-copy');
  const total=el('strong','dcds-pulse-total','Loading members…');
  total.id='dcdsPulseMemberTotal';
  const online=el('span','dcds-pulse-online');
  online.id='dcdsPulseOnline';
  online.append(el('i','dcds-pulse-dot'),el('span','','Connecting…'));
  const arrow=el('span','dcds-pulse-arrow','↗');
  arrow.setAttribute('aria-hidden','true');
  copy.append(total,online);
  link.append(faces,copy,arrow);
  launcher.insertBefore(link,launcher.firstChild);

  const format=new Intl.NumberFormat(undefined,{maximumFractionDigits:0});
  let currentMembers=null;
  function animateCount(next){
    const n=Number(next);
    if(!Number.isFinite(n)||n<0)return;
    const from=currentMembers===null?n:currentMembers;
    currentMembers=n;
    total.classList.remove('is-updating');
    void total.offsetWidth;
    total.classList.add('is-updating');
    if(from===n){total.textContent=format.format(n)+' members';return;}
    const start=performance.now(),duration=650;
    function step(now){
      const p=Math.min(1,(now-start)/duration);
      const eased=1-Math.pow(1-p,3);
      const value=Math.round(from+(n-from)*eased);
      total.textContent=format.format(value)+' members';
      if(p<1)requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }
  function setOnlineCount(count){
    const value=Number(count);
    if(!Number.isFinite(value)||value<0)return;
    online.lastElementChild.textContent=format.format(Math.floor(value))+' online now';
  }
  function clearMemberFaces(){
    faceSlots.forEach(slot=>{
      slot.classList.remove('has-member-photo');
      slot.querySelector('.dcds-pulse-avatar-image')?.removeAttribute('src');
    });
    faceObjectUrls.forEach(url=>URL.revokeObjectURL(url));
    faceObjectUrls=new Map();
  }
  async function refreshMemberFaces(force=false){
    if(faceRefreshBusy||(!force&&Date.now()-lastFaceRefreshAt<FACE_ROTATION_MS))return;
    faceRefreshBusy=true;
    try{
      const client=window.dcdsSupabaseClient;
      if(!client?.auth||typeof client.rpc!=='function')return;
      const sessionResult=await client.auth.getSession();
      const token=sessionResult.data?.session?.access_token;
      // Member photos remain age-gated: signed-out visitors see the four
      // neutral placeholders, while verified same-cohort members/admins see
      // only profiles the existing DCDS RLS and private-media Worker permit.
      if(!token){clearMemberFaces();return;}
      const {data,error}=await client.rpc('dcds_homepage_member_face_candidates');
      if(error)throw error;
      const candidates=(Array.isArray(data)?data:[])
        .filter(item=>typeof item?.avatar_path==='string'&&item.avatar_path.trim())
        .slice(0,4);
      if(!candidates.length){clearMemberFaces();return;}
      const loaded=await Promise.all(candidates.map(async item=>{
        const key=item.avatar_path;
        const cached=faceObjectUrls.get(key);
        if(cached)return {key,url:cached};
        try{
          const response=await fetch(PRIVATE_MEDIA_API+'/private/media?key='+encodeURIComponent(key),{
            headers:{'Authorization':'Bearer '+token},
            cache:'no-store'
          });
          if(!response.ok){
            if(response.status===401||response.status===403)throw new Error('DCDS private profile-photo access needs a refreshed sign-in.');
            throw new Error('Profile-photo request returned '+response.status+'.');
          }
          const blob=await response.blob();
          if(!blob.size||!blob.type.startsWith('image/'))throw new Error('The selected member photo is not a valid image.');
          return {key,url:URL.createObjectURL(blob)};
        }catch(error){
          console.warn('DCDS member face could not be loaded:',error);
          return null;
        }
      }));
      const available=loaded.filter(Boolean);
      if(!available.length)return;
      const nextUrls=new Map(available.map(item=>[item.key,item.url]));
      faceObjectUrls.forEach((url,key)=>{
        if(!nextUrls.has(key))URL.revokeObjectURL(url);
      });
      faceObjectUrls=nextUrls;
      faceSlots.forEach((slot,index)=>{
        const photo=slot.querySelector('.dcds-pulse-avatar-image');
        const item=available[index];
        if(item){
          photo.src=item.url;
          slot.classList.add('has-member-photo');
        }else{
          photo.removeAttribute('src');
          slot.classList.remove('has-member-photo');
        }
      });
    }catch(error){
      console.warn('DCDS age-matched member faces are temporarily unavailable; neutral placeholders remain.',error);
    }finally{
      faceRefreshBusy=false;
      lastFaceRefreshAt=Date.now();
    }
  }
  async function refreshMembers(){
    const client=window.dcdsSupabaseClient;
    if(!client){total.textContent='Member count unavailable';return;}
    const {data,error}=await client.from('dcds_community_pulse_metrics')
      .select('metric_value').eq('metric_key','verified_members').maybeSingle();
    if(error||!data){total.textContent=currentMembers===null?'Member count unavailable':format.format(currentMembers)+' members';return;}
    animateCount(data.metric_value);
  }
  window.addEventListener('message',event=>{
    if(event.origin!==location.origin||event.data?.type!=='DCDS_COMMUNITY_PULSE_PRESENCE')return;
    setOnlineCount(event.data.count);
  });
  try{
    if(window.parent!==window&&Number.isFinite(window.parent.__dcdsCommunityPulseOnline)){
      setOnlineCount(window.parent.__dcdsCommunityPulseOnline);
    }
  }catch(_){}
  refreshMembers().catch(()=>{total.textContent='Member count unavailable';});
  refreshMemberFaces(true).catch(()=>{});
  // The global launcher may render before Supabase has finished restoring the
  // persisted session. Retry face hydration when the auth client announces that
  // its initial session, sign-in, or refreshed token is ready.
  try{
    const client=window.dcdsSupabaseClient;
    if(client?.auth&&typeof client.auth.onAuthStateChange==='function'){
      client.auth.onAuthStateChange((event,session)=>{
        if(event==='SIGNED_OUT'||!session?.access_token){
          clearMemberFaces();
          return;
        }
        if(event==='INITIAL_SESSION'||event==='SIGNED_IN'||event==='TOKEN_REFRESHED'||event==='USER_UPDATED'){
          window.setTimeout(()=>{
            if(document.visibilityState==='visible')refreshMemberFaces(true).catch(()=>{});
          },0);
        }
      });
    }
  }catch(error){
    console.warn('DCDS member-face session refresh could not be registered.',error);
  }
  window.setInterval(()=>{
    if(document.visibilityState==='visible')refreshMemberFaces(true).catch(()=>{});
  },FACE_ROTATION_MS);
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible'&&Date.now()-lastFaceRefreshAt>=FACE_ROTATION_MS){
      refreshMemberFaces(true).catch(()=>{});
    }
  });
  try{
    const client=window.dcdsSupabaseClient;
    if(client&&typeof client.channel==='function'){
      client.channel('dcds-community-pulse-member-count')
        .on('postgres_changes',{
          event:'UPDATE',
          schema:'public',
          table:'dcds_community_pulse_metrics',
          filter:'metric_key=eq.verified_members'
        },payload=>{
          if(payload.new&&payload.new.metric_value!==undefined)animateCount(payload.new.metric_value);
        })
        .subscribe(status=>{
          if(status==='SUBSCRIBED')refreshMembers().catch(()=>{});
        });
    }
  }catch(error){console.warn('DCDS member count live updates unavailable; timed refresh remains active.',error);}
  window.setInterval(()=>{
    if(document.visibilityState==='visible')refreshMembers().catch(()=>{});
  },60000);
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible')refreshMembers().catch(()=>{});
  });
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){
    total.classList.remove('is-updating');
  }
})();
