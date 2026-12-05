/* DCDS Student Identity onboarding — one profile per existing Supabase Auth account. */
(function(){
  "use strict";
  const IS_PAGES_PREVIEW=window.location.hostname.toLowerCase().endsWith(".pages.dev");
  const API=IS_PAGES_PREVIEW
    ?"https://dcds-dev-private-media.dechampions03.workers.dev"
    :"https://dcds-public-media.dechampions03.workers.dev";
  const GENERAL_COURSE_ID="a1030000-0000-4000-8000-000000000001";
  const interests=["Graphic design","AI creativity","Video editing","Digital marketing","Programming","Content creation","Whiteboard animation","Digital business","Photography","Writing and storytelling","UI/UX design","Data and productivity"];
  let user=null,profile=null,step=0,learning={courses:[],certificates:[]},busy=false,usernameState="idle",ageVerified=false,hasAgeRequest=false,ageStatusLoaded=false,ageStatusError=null,selectedPhoto=null,photoPreviewUrl=null,selectedCoverPhoto=null,coverPreviewUrl=null;
  const $=id=>document.getElementById(id);
  const escape=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const tags=value=>[...new Set(String(value||"").split(",").map(x=>x.trim()).filter(Boolean))].slice(0,20);
  function notice(message,isError=false){const box=$("dcdsIdentityMessage");if(box){box.textContent=message;box.classList.toggle("is-error",isError);}}
  function root(){return $("dcdsIdentityModal");}
  function modalMarkup(){
    if(root())return;
    const modal=document.createElement("div");modal.id="dcdsIdentityModal";modal.className="dcds-identity-modal";modal.hidden=true;
    modal.innerHTML=`
      <section class="dcds-identity-dialog" role="dialog" aria-modal="true" aria-labelledby="dcdsIdentityWizardTitle">
        <header class="dcds-identity-wizard-head"><div><span class="dcds-identity-kicker">YOUR STORY · YOUR SKILLS · YOUR FUTURE</span><h2 id="dcdsIdentityWizardTitle">Create Your DCDS Profile</h2><p>Build your student identity once. It stays connected to your current DCDS account.</p></div><button type="button" id="dcdsIdentityClose" class="dcds-identity-close" aria-label="Close profile setup">×</button></header>
        <div class="dcds-identity-progress" aria-label="Profile setup progress"><span id="dcdsIdentityProgressBar"></span></div>
        <div class="dcds-identity-step-label" id="dcdsIdentityStepLabel">Step 1 of 4 · Personal identity</div>
        <div id="dcdsIdentityStepOne" class="dcds-identity-step">
          <div class="dcds-identity-photo-row"><img id="dcdsIdentityAvatar" alt="Profile picture preview" src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs="><label class="dcds-identity-file">Add profile picture<input id="dcdsIdentityPhoto" type="file" accept="image/jpeg,image/png,image/webp"></label><small>Optional · JPEG, PNG or WebP · up to 3 MB</small></div>
          <div class="dcds-identity-cover-row"><div class="dcds-identity-cover-preview" id="dcdsIdentityCoverPreview"><img id="dcdsIdentityCoverImage" alt="Cover photo preview" hidden><span id="dcdsIdentityCoverFallback">DCDS purple cover · your photo will appear here</span></div><div class="dcds-identity-cover-controls"><label class="dcds-identity-file">Add cover photo<input id="dcdsIdentityCover" type="file" accept="image/jpeg,image/png,image/webp"></label><small>Optional · landscape photo recommended · up to 5 MB. The purple DCDS cover remains when no photo is added.</small></div></div>
          <label>Display name<input id="dcdsIdentityName" maxlength="60" minlength="2" autocomplete="nickname" required placeholder="The name DCDS students should see"></label>
          <label>Unique username<div class="dcds-identity-username"><span>@</span><input id="dcdsIdentityUsername" maxlength="30" minlength="3" autocomplete="off" placeholder="yourname" required></div><small id="dcdsIdentityUsernameHint">3–30 characters: lowercase letters, numbers and underscores.</small></label>
          <label>Short biography<textarea id="dcdsIdentityBio" maxlength="1200" rows="3" placeholder="What would you like your DCDS community to know about your learning and creative journey?"></textarea></label>
        </div>
        <div id="dcdsIdentityStepTwo" class="dcds-identity-step" hidden>
          <h3>Your creative identity</h3><p>Choose the skills and interests that best describe what you enjoy learning or creating.</p>
          <div id="dcdsIdentityInterests" class="dcds-identity-interest-grid"></div>
          <label>Skills you have or are developing<input id="dcdsIdentitySkills" maxlength="500" placeholder="e.g. Canva, CapCut, Python, branding"></label>
          <small>You can update these choices at any time.</small>
        </div>
        <div id="dcdsIdentityStepThree" class="dcds-identity-step" hidden>
          <h3>Your DCDS learning journey</h3><p>We automatically read your current enrolments and valid DCDS certificates from this account. No need to type them again.</p>
          <div class="dcds-identity-journey-block"><strong>Courses enrolled in</strong><div id="dcdsIdentityCourses" class="dcds-identity-journey-list">Loading your courses…</div><label class="dcds-identity-check"><input type="checkbox" id="dcdsIdentityShowCourses"> Let verified DCDS users in my age band see my enrolled courses</label></div>
          <div class="dcds-identity-journey-block"><strong>Certificates earned</strong><div id="dcdsIdentityCertificates" class="dcds-identity-journey-list">Loading your certificates…</div><label class="dcds-identity-check"><input type="checkbox" id="dcdsIdentityShowCertificates"> Let verified DCDS users in my age band see my earned certificates</label></div>
          <div class="dcds-identity-journey-block"><strong>Achievements and community contributions</strong><p>Approved project and achievement posts, plus DCDS-issued recognition, can appear on your profile after community approval.</p></div>
        </div>
        <div id="dcdsIdentityStepFour" class="dcds-identity-step" hidden>
          <h3>Choose your profile audience</h3><p>Keep your profile private or request a public DCDS profile protected by age verification.</p>
          <label class="dcds-identity-privacy-option"><input type="radio" name="dcdsIdentityVisibility" value="private" checked><span><strong>Private profile</strong><small>Only you and authorised DCDS administrators can view it.</small></span></label>
          <label class="dcds-identity-privacy-option"><input type="radio" id="dcdsIdentityRequestVisibility" name="dcdsIdentityVisibility" value="pending_review"><span><strong>Public (age-restricted)</strong><small id="dcdsIdentityRequestVisibilityHint">Request DCDS review. Once approved, verified DCDS users in your age band can discover your profile.</small></span></label>
          <div id="dcdsIdentityCommunityGate" class="dcds-identity-community-gate" hidden>
            <strong>Age verification required</strong>
            <p id="dcdsIdentityCommunityGateCopy">Complete DCDS age verification before requesting public profile visibility.</p>
            <a id="dcdsIdentityAgeGateLink" class="dcds-identity-community-link" href="./student-community.html">Open DCDS age verification ↗</a>
             <button type="button" id="dcdsIdentityRetryAge" class="btn light" hidden>Retry saved age check</button>
            <small>Public means discoverable inside DCDS only. Viewers must sign in and pass age verification. Profiles are not open to anonymous internet visitors or search engines.</small>
          </div>
          <label id="dcdsIdentityApprovedVisibility" class="dcds-identity-privacy-option" hidden><input type="radio" name="dcdsIdentityVisibility" value="public"><span><strong>Public profile is active</strong><small>Verified DCDS users in your age band can discover your profile. You can switch it back to private at any time.</small></span></label>
          <div class="dcds-identity-privacy-note"><strong>Safety by design</strong><br>Exact date of birth, gender, email, phone and home address are not collected for this profile. Your existing DCDS age-safety review remains separate and private. Teen profiles are never published as open public internet profiles.</div>
          <p class="dcds-identity-url-note">Your profile link can be shared after DCDS approves it. Only signed-in DCDS users with verified age in your age band can open it.</p>
        </div>
        <div id="dcdsIdentityMessage" class="dcds-identity-message" role="status" aria-live="polite"></div>
        <footer class="dcds-identity-wizard-actions"><button type="button" id="dcdsIdentityBack" class="btn light">Back</button><button type="button" id="dcdsIdentityLater" class="btn light">Complete later</button><button type="button" id="dcdsIdentityNext" class="btn primary">Continue</button><button type="button" id="dcdsIdentitySave" class="btn primary" hidden>Save my DCDS Profile</button></footer>
      </section>`;
    document.body.appendChild(modal);
    const interestRoot=$("dcdsIdentityInterests");
    interests.forEach((value,i)=>{const label=document.createElement("label");label.className="dcds-identity-interest";label.innerHTML='<input type="checkbox" value="'+escape(value)+'"><span>'+escape(value)+'</span>';interestRoot.append(label);});
    $("dcdsIdentityClose").addEventListener("click",()=>dismiss());
    $("dcdsIdentityLater").addEventListener("click",()=>dismiss());
    $("dcdsIdentityBack").addEventListener("click",()=>showStep(step-1));
    $("dcdsIdentityNext").addEventListener("click",nextStep);
    $("dcdsIdentitySave").addEventListener("click",save);
    $("dcdsIdentityRetryAge").addEventListener("click",retryAgeStatus);
    $("dcdsIdentityUsername").addEventListener("blur",checkUsername);
    $("dcdsIdentityUsername").addEventListener("input",()=>{usernameState="idle";$("dcdsIdentityUsernameHint").textContent="3–30 characters: lowercase letters, numbers and underscores.";});
    $("dcdsIdentityPhoto").addEventListener("change",previewPhoto);
    $("dcdsIdentityCover").addEventListener("change",previewCover);
  }
  async function fetchIdentityAgeRequest(){
    ageStatusLoaded=false;ageStatusError=null;
    const result=await client.from("dcds_community_age_requests")
      .select("age_band,status,guardian_consent_status")
      .eq("user_id",user.id).maybeSingle();
    if(result.error){ageStatusError=result.error;throw result.error;}
    ageStatusLoaded=true;
    const request=result.data||null;
    ageVerified=!!request&&request.status==="verified"&&(
      (request.age_band==="18_plus"&&request.guardian_consent_status==="not_required")||
      (request.age_band==="13_17"&&request.guardian_consent_status==="verified")
    );
    hasAgeRequest=!!request&&["pending","verified"].includes(request.status)&&["13_17","18_plus"].includes(request.age_band);
    return request;
  }
  function renderIdentityAgeState(ageRequest){
    const publicRequest=$("dcdsIdentityRequestVisibility");
    const alreadyPublic=profile?.visibility==="public"||profile?.visibility==="cohort";
    const gate=$("dcdsIdentityCommunityGate");
    const link=$("dcdsIdentityAgeGateLink");
    const retry=$("dcdsIdentityRetryAge");
    if(ageStatusError){
      publicRequest.disabled=false;
      $("dcdsIdentityRequestVisibilityHint").textContent="DCDS could not check your saved age review right now. You can keep editing your profile; the server will still enforce age verification before public approval. Retry the saved check without submitting another age request.";
      if(gate){
        gate.hidden=false;
        $("dcdsIdentityCommunityGateCopy").textContent="Your saved age review has not been changed. DCDS could not retrieve its status just now. Retry this check; you do not need to submit your age band again.";
      }
      if(link)link.hidden=true;
      if(retry)retry.hidden=false;
      return;
    }
    if(retry)retry.hidden=true;
    if(link)link.hidden=false;
    publicRequest.disabled=!hasAgeRequest&&!alreadyPublic;
    $("dcdsIdentityRequestVisibilityHint").textContent=alreadyPublic
      ?"Your profile is active inside DCDS. Only signed-in users with verified age in your same age band can discover it."
      :ageVerified
        ?"Your age is verified. Request DCDS review; approval makes your profile discoverable to verified users in your age band."
        :hasAgeRequest
          ?"Your age-band review is pending. You may save a public-profile request now, but it will not be published until your age is verified and DCDS approves it."
          :"Submit a DCDS age-band review first. Community membership is not required to request a public profile.";
    if(gate){
      gate.hidden=ageVerified||alreadyPublic;
      let copy="Submit your age-band request in DCDS Student Community. DCDS must verify it before public profile visibility can be requested.";
      if(ageRequest?.status==="pending"){
        copy="Your "+(ageRequest.age_band==="18_plus"?"18+":"13–17")+" age-band request is awaiting DCDS review. You may submit your public-profile request now, but DCDS cannot publish it until age verification is complete."+
          (ageRequest.age_band==="13_17"&&ageRequest.guardian_consent_status!=="verified"?" Teen accounts also need verified parent or legal guardian consent.":"");
      }else if(ageRequest?.status==="rejected"){
        copy="Your previous age-band request was not approved. Contact DCDS support to resolve the review before requesting public profile visibility.";
      }else if(ageVerified){
        copy="Your age review is verified. You can request public profile approval now.";
      }
      $("dcdsIdentityCommunityGateCopy").textContent=copy;
    }
  }
  async function retryAgeStatus(){
    const button=$("dcdsIdentityRetryAge");
    if(!button||button.disabled)return;
    button.disabled=true;notice("Checking your saved DCDS age review…");
    try{
      const request=await fetchIdentityAgeRequest();
      renderIdentityAgeState(request);
      notice("✓ Your saved age-review status has been refreshed. Your profile entries have been kept.");
    }catch(error){
      console.warn("DCDS saved identity age-review retry failed:",error);
      ageStatusError=error;ageStatusLoaded=false;
      renderIdentityAgeState(null);
      notice("DCDS could not retrieve your saved review yet. Your profile entries are still here; try the status check again.",true);
    }finally{button.disabled=false;}
  }
  function showStep(next){
    step=Math.max(0,Math.min(3,next));
    [1,2,3,4].forEach(n=>{$("dcdsIdentityStep"+(n===1?"One":n===2?"Two":n===3?"Three":"Four")).hidden=step!==n-1;});
    $("dcdsIdentityStepLabel").textContent=["Step 1 of 4 · Personal identity","Step 2 of 4 · Creative identity","Step 3 of 4 · Learning journey","Step 4 of 4 · Privacy preferences"][step];
    $("dcdsIdentityProgressBar").style.width=((step+1)*25)+"%";
    $("dcdsIdentityBack").hidden=step===0;
    $("dcdsIdentityLater").hidden=step===3;
    $("dcdsIdentityNext").hidden=step===3;
    $("dcdsIdentitySave").hidden=step!==3;
    notice("");
  }
  async function loadJourney(){
    $("dcdsIdentityCourses").textContent="Loading your courses…";
    $("dcdsIdentityCertificates").textContent="Loading your certificates…";
    const [enrol,cert]=await Promise.all([
      client.from("enrollments").select("course_id,created_at").eq("user_id",user.id).order("created_at",{ascending:false}),
      client.from("certificates").select("course_id,status,issued_at").eq("user_id",user.id).in("status",["issued","admin_verified"]).order("issued_at",{ascending:false})
    ]);
    if(enrol.error)throw enrol.error;if(cert.error)throw cert.error;
    const allIds=[...new Set([...(enrol.data||[]).map(x=>x.course_id),...(cert.data||[]).map(x=>x.course_id)])];
    let names={};
    if(allIds.length){const c=await client.from("courses").select("id,title").in("id",allIds);if(c.error)throw c.error;names=Object.fromEntries((c.data||[]).map(x=>[x.id,x.title]));}
    learning.courses=(enrol.data||[]).map(x=>names[x.course_id]||"DCDS General Course");
    learning.certificates=(cert.data||[]).map(x=>names[x.course_id]||"DCDS Course");
    $("dcdsIdentityCourses").textContent=learning.courses.length?learning.courses.join(" · "):"No course enrolments are linked to this account yet.";
    $("dcdsIdentityCertificates").textContent=learning.certificates.length?learning.certificates.join(" · "):"No DCDS certificates have been issued to this account yet.";
    $("dcdsIdentityShowCourses").disabled=!learning.courses.length;
    $("dcdsIdentityShowCertificates").disabled=!learning.certificates.length;
  }
  async function checkUsername(){
    const field=$("dcdsIdentityUsername");if(!field)return;
    const value=field.value.trim().toLowerCase();
    field.value=value;
    if(!/^[a-z0-9][a-z0-9_]{2,29}$/.test(value)){usernameState="invalid";$("dcdsIdentityUsernameHint").textContent="Use 3–30 lowercase letters, numbers or underscores.";return;}
    $("dcdsIdentityUsernameHint").textContent="Checking username…";
    const result=await client.rpc("dcds_student_username_available",{p_username:value});
    if(result.error){usernameState="unknown";$("dcdsIdentityUsernameHint").textContent="Availability check failed. You can still save; DCDS will check for duplicates.";return;}
    const same=profile?.username===value;
    usernameState=(result.data||same)?"available":"taken";
    $("dcdsIdentityUsernameHint").textContent=usernameState==="available"?"✓ This username is available.":"That username is already in use. Try another one.";
  }
  async function previewPhoto(){
    const input=$("dcdsIdentityPhoto"),file=input.files[0];
    selectedPhoto=null;
    if(!file)return;
    if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size<1||file.size>3*1024*1024){
      notice("Choose a JPEG, PNG or WebP image no larger than 3 MB.",true);input.value="";return;
    }
    try{
      // Read and copy the selected image immediately while Android's picker grant is active.
      // The browser may revoke its temporary file reference before the final Save step.
      const buffer=await file.arrayBuffer();
      if(!buffer||buffer.byteLength!==file.size)throw new Error("The selected image could not be read completely.");
      selectedPhoto={bytes:new Uint8Array(buffer),type:file.type,size:file.size};
      if(photoPreviewUrl)URL.revokeObjectURL(photoPreviewUrl);
      photoPreviewUrl=URL.createObjectURL(new Blob([selectedPhoto.bytes],{type:selectedPhoto.type}));
      $("dcdsIdentityAvatar").src=photoPreviewUrl;
      notice(IS_PAGES_PREVIEW
        ?"Profile picture ready. Saving stores it privately in DCDS Development."
        :"Profile picture ready.");
    }catch(error){
      selectedPhoto=null;input.value="";
      if(photoPreviewUrl){URL.revokeObjectURL(photoPreviewUrl);photoPreviewUrl=null;}
      notice("Your phone did not allow DCDS to read that image. Please choose it again from Gallery or Files, or continue without a profile picture.",true);
      console.warn("DCDS profile image could not be copied from the device picker:",error);
    }
  }
  function validImageBytes(photo){
    const bytes=photo?.bytes||[];
    return photo?.type==="image/jpeg"?bytes[0]===255&&bytes[1]===216:
      photo?.type==="image/png"?bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71:
      photo?.type==="image/webp"?bytes[0]===82&&bytes[1]===73&&bytes[2]===70&&bytes[3]===70&&bytes[8]===87&&bytes[9]===69&&bytes[10]===66&&bytes[11]===80:false;
  }
  async function uploadIdentityImage(photo,kind){
    const field=kind==="cover"?"cover_path":"avatar_path";
    if(!photo)return profile?.[field]||null;
    if(!validImageBytes(photo))throw new Error("The selected "+(kind==="cover"?"cover":"profile")+" image could not be verified.");
    const ext=photo.type==="image/jpeg"?"jpg":photo.type==="image/png"?"png":"webp";
    const prefix=kind==="cover"?"cover-":"avatar-";
    const key=user.id+"/"+prefix+(crypto.randomUUID?crypto.randomUUID():Date.now())+"."+ext;
    const body=new Blob([photo.bytes],{type:photo.type});
    const session=await client.auth.getSession();const token=session.data?.session?.access_token;
    if(!token)throw new Error("Your DCDS session expired. Please sign in again.");
    const response=await fetch(API+"/private/upload",{method:"POST",headers:{"Authorization":"Bearer "+token,"Content-Type":photo.type,"X-Object-Key":key,"X-File-Size":String(photo.size)},body});
    let result={};try{result=await response.json();}catch(_){}
    if(!response.ok||result.success!==true||Number(result.size)!==photo.size)throw new Error(result.error||"Cloudflare could not verify your "+(kind==="cover"?"cover":"profile")+" photo.");
    return key;
  }
  async function uploadAvatar(photo){return uploadIdentityImage(photo,"avatar");}
  async function uploadCover(photo){return uploadIdentityImage(photo,"cover");}
  async function deleteIdentityImage(path){
    if(!path)return;
    const session=await client.auth.getSession(),token=session.data?.session?.access_token;
    if(token)await fetch(API+"/private/object",{method:"DELETE",headers:{"Authorization":"Bearer "+token,"X-Object-Key":path}});
    const legacy=await client.storage.from("dcds-community-avatars").remove([path]);
    if(legacy.error)console.warn("Legacy identity image cleanup:",legacy.error);
  }
async function dcdsIdentityImageSha256(blob){
   if(!window.crypto||!window.crypto.subtle)throw new Error("Secure image verification is unavailable; the original Supabase image will be kept.");
   const digest=await window.crypto.subtle.digest("SHA-256",await blob.arrayBuffer());
   return Array.from(new Uint8Array(digest)).map(value=>value.toString(16).padStart(2,"0")).join("");
  }
    async function identityImageUrl(path){
    if(!path)return null;
    const session=await client.auth.getSession(),token=session.data?.session?.access_token;
    if(token){
      const mediaUrl=API+"/private/media?key="+encodeURIComponent(path);
      let response=await fetch(mediaUrl,{headers:{"Authorization":"Bearer "+token},cache:"no-store"});
      if(response.ok)return URL.createObjectURL(await response.blob());
      if(response.status!==404)throw new Error("Private profile image could not be opened ("+response.status+").");
      const legacy=await client.storage.from("dcds-community-avatars").createSignedUrl(path,300);
      if(legacy.error)throw legacy.error;
      const oldResponse=await fetch(legacy.data.signedUrl,{cache:"no-store"});
      if(!oldResponse.ok)throw new Error("The previous private profile image could not be downloaded.");
      const blob=await oldResponse.blob();
      const owner=String(path).split("/")[0];
      if(IS_PAGES_PREVIEW&&user?.id&&owner===user.id&&blob.size>0&&blob.size<=5*1024*1024&&["image/jpeg","image/png","image/webp"].includes(blob.type)){
        const uploaded=await fetch(API+"/private/upload",{method:"POST",headers:{"Authorization":"Bearer "+token,"Content-Type":blob.type,"X-Object-Key":path,"X-File-Size":String(blob.size)},body:blob});
        let result={};try{result=await uploaded.json();}catch(_){}
        if(!uploaded.ok||result.success!==true||Number(result.size)!==blob.size)throw new Error(result.error||"The previous profile image could not be moved to Cloudflare.");
        response=await fetch(mediaUrl,{headers:{"Authorization":"Bearer "+token},cache:"no-store"});
        if(!response.ok)throw new Error("Cloudflare saved the profile image but its read-back check failed.");
        const verified=await response.blob();
        if(verified.size!==blob.size||await dcdsIdentityImageSha256(verified)!==await dcdsIdentityImageSha256(blob))
          throw new Error("The Cloudflare profile image did not match the original. The Supabase original has been kept.");
        const removed=await client.storage.from("dcds-community-avatars").remove([path]);
        if(removed.error)console.warn("Cloudflare copy verified; old Supabase copy still needs cleanup:",removed.error.message);
        return URL.createObjectURL(verified);
      }
      return URL.createObjectURL(blob);
    }
    const legacy=await client.storage.from("dcds-community-avatars").createSignedUrl(path,300);
    if(legacy.error)throw legacy.error;
    return legacy.data.signedUrl;
  }
  async function previewCover(){
    const input=$("dcdsIdentityCover"),file=input.files[0];
    selectedCoverPhoto=null;
    if(!file)return;
    if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size<1||file.size>5*1024*1024){
      notice("Choose a JPEG, PNG or WebP cover image no larger than 5 MB.",true);input.value="";return;
    }
    try{
      const buffer=await file.arrayBuffer();
      if(!buffer||buffer.byteLength!==file.size)throw new Error("The selected cover image could not be read completely.");
      selectedCoverPhoto={bytes:new Uint8Array(buffer),type:file.type,size:file.size};
      if(coverPreviewUrl)URL.revokeObjectURL(coverPreviewUrl);
      coverPreviewUrl=URL.createObjectURL(new Blob([selectedCoverPhoto.bytes],{type:selectedCoverPhoto.type}));
      $("dcdsIdentityCoverImage").src=coverPreviewUrl;
      $("dcdsIdentityCoverImage").hidden=false;
      $("dcdsIdentityCoverFallback").hidden=true;
      notice(IS_PAGES_PREVIEW?"Cover photo ready. Saving stores it privately in DCDS Development.":"Cover photo ready.");
    }catch(error){
      selectedCoverPhoto=null;input.value="";
      if(coverPreviewUrl){URL.revokeObjectURL(coverPreviewUrl);coverPreviewUrl=null;}
      notice("Your phone could not read that cover image. Please choose it again from Gallery or Files.",true);
      console.warn("DCDS cover image could not be copied from the device picker:",error);
    }
  }
  async function open(force){
    if(!user)return;
    modalMarkup();
    const result=await client.from("dcds_community_profiles").select("user_id,display_name,username,headline,bio,skill_tags,interest_tags,avatar_path,cover_path,visibility,profile_completed_at,profile_onboarding_dismissed_at,show_courses,show_certificates").eq("user_id",user.id).maybeSingle();
    if(result.error){console.warn("DCDS identity profile check:",result.error);return;}
    profile=result.data;
    let ageRequest=null;
    try{ageRequest=await fetchIdentityAgeRequest();}
    catch(error){console.warn("DCDS saved public-profile age review could not be read:",error);}
    renderIdentityAgeState(ageRequest);
    let skipped=false;
    try{skipped=localStorage.getItem("dcdsIdentitySnoozed:"+user.id)==="1";}catch(_){}
    if(!force&&profile?.profile_completed_at)return;
    if(!force&&skipped)return;
    $("dcdsIdentityName").value=profile?.display_name||user.user_metadata?.full_name||user.user_metadata?.name||"";
    $("dcdsIdentityUsername").value=profile?.username||"";
    $("dcdsIdentityBio").value=profile?.bio||"";
    $("dcdsIdentitySkills").value=(profile?.skill_tags||[]).join(", ");
    $("dcdsIdentityInterests").querySelectorAll("input").forEach(input=>input.checked=(profile?.interest_tags||[]).includes(input.value));
    $("dcdsIdentityShowCourses").checked=!!profile?.show_courses;
    $("dcdsIdentityShowCertificates").checked=!!profile?.show_certificates;
    const approvedPublic=profile?.visibility==="public"||profile?.visibility==="cohort";
    const visibility=approvedPublic?"public":profile?.visibility==="pending_review"?"pending_review":"private";
    $("dcdsIdentityApprovedVisibility").hidden=!approvedPublic;
    document.querySelectorAll('input[name="dcdsIdentityVisibility"]').forEach(input=>{
      input.checked=input.value===visibility;
    });
    $("dcdsIdentityAvatar").src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";
    $("dcdsIdentityCoverImage").hidden=true;$("dcdsIdentityCoverFallback").hidden=false;
    if(profile?.avatar_path){
      try{$("dcdsIdentityAvatar").src=await identityImageUrl(profile.avatar_path);}
      catch(error){console.warn("DCDS identity photo preview:",error);}
    }
    if(profile?.cover_path){
      try{
        $("dcdsIdentityCoverImage").src=await identityImageUrl(profile.cover_path);
        $("dcdsIdentityCoverImage").hidden=false;$("dcdsIdentityCoverFallback").hidden=true;
      }catch(error){console.warn("DCDS identity cover preview:",error);}
    }
    showStep(0);$("dcdsIdentityModal").hidden=false;document.body.classList.add("dcds-identity-modal-open");
    try{await loadJourney();}catch(error){console.warn("DCDS learning journey preview:",error);$("dcdsIdentityCourses").textContent="Your course list could not be loaded right now.";$("dcdsIdentityCertificates").textContent="Your certificate list could not be loaded right now.";}
    setTimeout(()=>$("dcdsIdentityName").focus(),80);
  }
  function dismiss(){
    try{if(user)localStorage.setItem("dcdsIdentitySnoozed:"+user.id,"1");}catch(_){}
    if(root())root().hidden=true;document.body.classList.remove("dcds-identity-modal-open");
  }
  async function nextStep(){
    if(step===0){
      const name=$("dcdsIdentityName").value.trim();
      if(name.length<2){notice("Enter a display name with at least 2 characters.",true);return;}
      await checkUsername();
      if(usernameState!=="available"){notice(usernameState==="taken"?"Choose another username before continuing.":"Check your username format and availability.",true);return;}
    }
    showStep(step+1);
  }
  async function save(){
    if(busy)return;busy=true;const button=$("dcdsIdentitySave");button.disabled=true;button.textContent="Saving…";notice("Saving your DCDS identity…");
    let newAvatarPath=null,newCoverPath=null;
    try{
      const name=$("dcdsIdentityName").value.trim(),username=$("dcdsIdentityUsername").value.trim().toLowerCase();
      await checkUsername();
      if(usernameState!=="available")throw new Error("Choose a username that is available.");
      const oldAvatarPath=profile?.avatar_path||null,oldCoverPath=profile?.cover_path||null;
      let avatarPath=await uploadAvatar(selectedPhoto);
      if(avatarPath&&avatarPath!==oldAvatarPath)newAvatarPath=avatarPath;
      let coverPath=await uploadCover(selectedCoverPhoto);
      newCoverPath=coverPath&&coverPath!==oldCoverPath?coverPath:null;
      const selected=[...$("dcdsIdentityInterests").querySelectorAll("input:checked")].map(x=>x.value);
      const selectedVisibility=document.querySelector('input[name="dcdsIdentityVisibility"]:checked')?.value||"private";
      // If the read-only age lookup failed, let the database validate the saved
      // request. RLS and the visibility trigger remain authoritative. Never send
      // the student back through age registration because a status read timed out.
      if(selectedVisibility==="pending_review"&&ageStatusLoaded&&!hasAgeRequest)
        throw new Error("No saved DCDS age-review request was found. Please retry the saved status check before requesting public visibility.");
      if(selectedVisibility==="public"&&!["public","cohort"].includes(profile?.visibility||""))throw new Error("A DCDS administrator must approve your public profile before it becomes visible.");
      const approvedVisibility=selectedVisibility==="public"&&profile?.visibility==="cohort"?"cohort":selectedVisibility;
      const payload={
        user_id:user.id,display_name:name,username,headline:profile?.headline||"",
        bio:$("dcdsIdentityBio").value.trim(),skill_tags:tags($("dcdsIdentitySkills").value),
        interest_tags:selected,avatar_path:avatarPath,cover_path:coverPath,visibility:approvedVisibility,
        profile_completed_at:new Date().toISOString(),profile_onboarding_dismissed_at:null,
        show_courses:$("dcdsIdentityShowCourses").checked&&learning.courses.length>0,
        show_certificates:$("dcdsIdentityShowCertificates").checked&&learning.certificates.length>0,
        updated_at:new Date().toISOString()
      };
      let result;
      if(profile?.user_id){
        // An existing profile must use UPDATE. Upsert also evaluates the INSERT
        // policy, which intentionally rejects already-approved public profiles.
        result=await client.from("dcds_community_profiles")
          .update(payload).eq("user_id",user.id).select("user_id").maybeSingle();
        if(result.error)throw result.error;
        if(!result.data)throw new Error("Your existing DCDS profile could not be updated. Please reopen the profile and try again.");
      }else{
        // Only first-time profiles use INSERT. RLS allows private or pending_review;
        // public visibility is granted later by an authorised DCDS administrator.
        result=await client.from("dcds_community_profiles")
          .insert(payload).select("user_id").maybeSingle();
        if(result.error?.code==="23505"){
          // A second tab may have created the profile after this wizard loaded.
          result=await client.from("dcds_community_profiles")
            .update(payload).eq("user_id",user.id).select("user_id").maybeSingle();
        }
        if(result.error)throw result.error;
        if(!result.data)throw new Error("Your DCDS profile was not created. Please reopen the profile and try again.");
      }
      profile=payload;try{localStorage.removeItem("dcdsIdentitySnoozed:"+user.id);}catch(_){}
      $("dcdsIdentityModal").hidden=true;document.body.classList.remove("dcds-identity-modal-open");
      const banner=$("dcdsIdentityTitle");if(banner)banner.textContent="Your DCDS Identity is ready";
      const action=$("openDcdsIdentityOnboarding");if(action)action.textContent="Edit my DCDS Identity ↗";
      const confirmation=approvedVisibility==="pending_review"
        ?(ageStatusError
          ?"Your profile is saved. DCDS could not refresh the age-review status just now; public visibility remains protected until the server confirms eligibility and an administrator approves it. Your saved age review has not been reset."
          :ageVerified
            ?"Your profile is saved. Public visibility is awaiting DCDS administrator approval. After approval, only verified DCDS users in your age band can discover it."
            :"Your public-profile request is saved but remains unpublished until DCDS verifies your age and approves the profile.")
        :approvedVisibility==="public"?"Your profile is public inside DCDS for verified users in your age band.":"Your profile is saved privately.";
      const prompt=document.querySelector(".dcds-identity-prompt small");if(prompt)prompt.textContent=confirmation;
      if(oldAvatarPath&&oldAvatarPath!==avatarPath){
        try{await deleteIdentityImage(oldAvatarPath);}catch(error){console.warn("Old identity avatar cleanup needs review:",error);}
      }
      if(oldCoverPath&&oldCoverPath!==coverPath){
        try{await deleteIdentityImage(oldCoverPath);}catch(error){console.warn("Old identity cover cleanup needs review:",error);}
      }
    }catch(error){
      if(newAvatarPath&&newAvatarPath!==(profile?.avatar_path||null)){
        try{await deleteIdentityImage(newAvatarPath);}catch(cleanupError){console.warn("Unlinked DCDS identity avatar needs cleanup:",cleanupError);}
      }
      if(newCoverPath&&newCoverPath!==(profile?.cover_path||null)){
        try{await deleteIdentityImage(newCoverPath);}catch(cleanupError){console.warn("Unlinked DCDS identity cover needs cleanup:",cleanupError);}
      }
      notice(error.message||"Your profile could not be saved. Please try again.",true);
    }
    finally{busy=false;button.disabled=false;button.textContent="Save my DCDS Profile";}
  }
  window.addEventListener("dcds:student-ready",event=>{
    user=event.detail?.user||null;if(!user)return;
    open(false).catch(error=>console.warn("DCDS identity onboarding:",error));
  });
  const openButton=$("openDcdsIdentityOnboarding");
  if(openButton)openButton.addEventListener("click",()=>open(true).catch(error=>notice(error.message,true)));
  window.DCDSStudentIdentity={open:()=>open(true)};
})();
