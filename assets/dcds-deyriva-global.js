/* DCDS global Meet Deyriva companion CTA.
   * Uses the same profile asset as the dedicated DCDS AI page.
   */
(function(){
 'use strict';
 if(!document.body||document.getElementById('dcds-deyriva-global-launcher'))return;
 var page=(window.location.pathname||'').split('/').pop().toLowerCase();
 // The dedicated assistant page already presents Deyriva as the primary experience.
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
 var kicker=document.createElement('span');
 kicker.className='dcds-deyriva-kicker';
 kicker.textContent='YOUR DCDS AI COMPANION';
 var title=document.createElement('strong');
 title.className='dcds-deyriva-title';
 title.textContent='Meet Deyriva';
 var tagline=document.createElement('span');
 tagline.className='dcds-deyriva-tagline';
 tagline.textContent='Your AI companion at DCDS';
 var description=document.createElement('span');
 description.className='dcds-deyriva-description';
 description.textContent='Ask questions, explore ideas and learn step by step.';
 var arrow=document.createElement('span');
 arrow.className='dcds-deyriva-arrow';
 arrow.setAttribute('aria-hidden','true');
 arrow.textContent='↗';
 copy.append(kicker,title,tagline,description);
 link.append(photo,copy,arrow);
 launcher.appendChild(link);
 document.body.appendChild(launcher);
})();