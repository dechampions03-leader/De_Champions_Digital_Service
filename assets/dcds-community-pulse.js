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
