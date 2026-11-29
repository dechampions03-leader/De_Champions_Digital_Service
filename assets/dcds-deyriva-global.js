/* DCDS global Meet Deyriva companion button.
 * Compact, in-flow placement keeps each platform's own navigation clear.
 * The Student Dashboard and AI page already have a dedicated Deyriva entry point.
 */
(function(){
 'use strict';
 if(!document.body||document.getElementById('dcds-deyriva-global-launcher'))return;
 var page=(window.location.pathname||'').split('/').pop().toLowerCase();
 if(page==='ai-learning-assistant.html'||page==='student-dashboard.html')return;

 var launcher=document.createElement('aside');
 launcher.id='dcds-deyriva-global-launcher';
 launcher.setAttribute('aria-label','Meet Deyriva, your AI companion at DCDS');

 var link=document.createElement('a');
 link.className='dcds-deyriva-launcher-link';
 link.href='./ai-learning-assistant.html?source=platform-deyriva';
 link.setAttribute('aria-label','Meet Deyriva, your AI companion at DCDS');

 var photo=document.createElement('img');
 photo.className='dcds-deyriva-photo';
 photo.src='./assets/deyriva-ai-profile.webp';
 photo.alt='Deyriva, the DCDS AI companion';
 photo.loading='lazy';
 photo.decoding='async';

 var copy=document.createElement('span');
 copy.className='dcds-deyriva-copy';

 var title=document.createElement('strong');
 title.className='dcds-deyriva-title';
 title.textContent='Meet Deyriva';

 var tagline=document.createElement('span');
 tagline.className='dcds-deyriva-tagline';
 tagline.textContent='Your AI companion at DCDS';

 var arrow=document.createElement('span');
 arrow.className='dcds-deyriva-arrow';
 arrow.setAttribute('aria-hidden','true');
 arrow.textContent='↗';

 copy.append(title,tagline);
 link.append(photo,copy,arrow);
 launcher.appendChild(link);

 // Place the small invitation after the page's own header. It stays in normal
 // document flow and never covers content or any page-specific bottom dock.
 var header=document.querySelector('header, .site-header, .topbar, .dashboard-header');
 var main=document.querySelector('main');
 var host=main||document.querySelector('.wrap')||document.body;
 if(header&&header.parentNode){
  header.insertAdjacentElement('afterend',launcher);
 }else if(host&&host.firstChild){
  host.insertBefore(launcher,host.firstChild);
 }else{
  document.body.appendChild(launcher);
 }
})();
