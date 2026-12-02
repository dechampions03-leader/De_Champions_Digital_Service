/* DCDS Student Identity onboarding — one profile per existing Supabase Auth account. */
(function(){
  "use strict";
  const API="https://dcds-public-media.dechampions03.workers.dev";
  const IS_PAGES_PREVIEW=window.location.hostname.toLowerCase().endsWith(".pages.dev");
  const GENERAL_COURSE_ID="a1030000-0000-4000-8000-000000000001";
  const interests=["Graphic design","AI creativity","Video editing","Digital marketing","Programming","Content creation","Whiteboard animation","Digital business","Photography","Writing and storytelling","UI/UX design","Data and productivity"];
  let user=null,profile=null,step=0,learning={courses:[],certificates:[]},busy=false,usernameState="idle",communityAccessActive=false,selectedPhoto=null,photoPreviewUrl=null;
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
          <div class="dcds-identity-photo-row"><img id="dcdsIdentityAvatar" alt="Profile preview" src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs="><label class="dcds-identity-file">Add profile picture<input id="dcdsIdentityPhoto" type="file" accept="image/jpeg,image/png,image/webp"></label><small>Optional · JPEG, PNG or WebP · up to 3 MB</small></div>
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
          <div class="dcds-identity-journey-block"><strong>Courses enrolled in</strong><div id="dcdsIdentityCourses" class="dcds-identity-journey-list">Loading your courses…</div><label class="dcds-identity-check"><input type="checkbox" id="dcdsIdentityShowCourses"> Let approved members in my age cohort see my enrolled courses</label></div>
          <div class="dcds-identity-journey-block"><strong>Certificates earned</strong><div id="dcdsIdentityCertificates" class="dcds-identity-journey-list">Loading your certificates…</div><label class="dcds-identity-check"><input type="checkbox" id="dcdsIdentityShowCertificates"> Let approved members in my age cohort see my earned certificates</label></div>
          <div class="dcds-identity-journey-block"><strong>Achievements and community contributions</strong><p>Approved project and achievement posts, plus DCDS-issued recognition, can appear on your profile after community approval.</p></div>
        </div>
        <div id="dcdsIdentityStepFour" class="dcds-identity-step" hidden>
          <h3>Your privacy, your choice</h3><p>Your profile starts private. You decide whether to request visibility to approved students in your DCDS age cohort.</p>
          <label class="dcds-identity-privacy-option"><input type="radio" name="dcdsIdentityVisibility" value="private" checked><span><strong>Private profile</strong><small>Only you and authorised DCDS administrators can view it.</small></span></label>
          <label class="dcds-identity-privacy-option"><input type="radio" id="dcdsIdentityRequestVisibility" name="dcdsIdentityVisibility" value="pending_review"><span><strong>Request cohort visibility</strong><small id="dcdsIdentityRequestVisibilityHint">DCDS must review and approve your profile before other students in your own age cohort can see it.</small></span></label>
          <div id="dcdsIdentityCommunityGate" class="dcds-identity-community-gate" hidden>
            <strong>Why is this choice locked?</strong>
            <p id="dcdsIdentityCommunityGateCopy">Cohort visibility is available only after your DCDS Community age review and membership are approved.</p>
            <a class="dcds-identity-community-link" href="./student-community.html">Open Student Community ↗</a>
            <small>DCDS profiles are never open public profiles. Visibility is limited to approved members of your own age cohort.</small>
          </div>
          <label id="dcdsIdentityApprovedVisibility" class="dcds-identity-privacy-option" hidden><input type="radio" name="dcdsIdentityVisibility" value="cohort"><span><strong>Keep my approved cohort profile visible</strong><small>Your profile remains visible only to approved members of your DCDS age cohort.</small></span></label>
          <div class="dcds-identity-privacy-note"><strong>Safety by design</strong><br>Exact date of birth, gender, email, phone and home address are not collected for this profile. Your existing DCDS age-safety review remains separate and private. Teen profiles are never published as open public internet profiles.</div>
          <p class="dcds-identity-url-note">Your unique profile address will be created from your username. It becomes viewable inside the approved DCDS age cohort only after approval.</p>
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
    $("dcdsIdentityUsername").addEventListener("blur",checkUsername);
    $("dcdsIdentityUsername").addEventListener("input",()=>{usernameState="idle";$("dcdsIdentityUsernameHint").textContent="3–30 characters: lowercase letters, numbers and underscores.";});
    $("dcdsIdentityPhoto").addEventListener("change",previewPhoto);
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
        ?"Photo preview only: secure photo uploads are not connected to this test environment yet. Your profile can still be saved without the photo."
        :"Profile picture ready.");
    }catch(error){
      selectedPhoto=null;input.value="";
      if(photoPreviewUrl){URL.revokeObjectURL(photoPreviewUrl);photoPreviewUrl=null;}
      notice("Your phone did not allow DCDS to read that image. Please choose it again from Gallery or Files, or continue without a profile picture.",true);
      console.warn("DCDS profile image could not be copied from the device picker:",error);
    }
  }
  async function uploadAvatar(photo){
    // The shared private-media Worker currently authenticates against Production Supabase
    // and does not allow Pages preview origins. Never send a Development session to it.
    // Keep preview images local and save the test profile without an avatar.
    if(IS_PAGES_PREVIEW)return profile?.avatar_path||null;
    if(!photo)return profile?.avatar_path||null;
    const bytes=photo.bytes;
    const valid=photo.type==="image/jpeg"?bytes[0]===255&&bytes[1]===216:
      photo.type==="image/png"?bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71:
      bytes[0]===82&&bytes[1]===73&&bytes[2]===70&&bytes[3]===70&&bytes[8]===87&&bytes[9]===69&&bytes[10]===66&&bytes[11]===80;
    if(!valid)throw new Error("The selected image file could not be verified.");
    const session=await client.auth.getSession();const token=session.data?.session?.access_token;if(!token)throw new Error("Your DCDS session expired. Please sign in again.");
    const ext=photo.type==="image/jpeg"?"jpg":photo.type==="image/png"?"png":"webp";
    const key=user.id+"/identity-"+(crypto.randomUUID?crypto.randomUUID():Date.now())+"."+ext;
    const body=new Blob([bytes],{type:photo.type});
    const response=await fetch(API+"/private/upload",{method:"POST",headers:{"Authorization":"Bearer "+token,"Content-Type":photo.type,"X-Object-Key":key,"X-File-Size":String(photo.size)},body});
    let result={};try{result=await response.json();}catch(_){}
    if(!response.ok||result.success!==true||Number(result.size)!==photo.size)throw new Error(result.error||"Cloudflare could not verify your profile photo.");
    return key;
  }
  async function open(force){
    if(!user)return;
    modalMarkup();
    const result=await client.from("dcds_community_profiles").select("user_id,display_name,username,headline,bio,skill_tags,interest_tags,avatar_path,visibility,profile_completed_at,profile_onboarding_dismissed_at,show_courses,show_certificates").eq("user_id",user.id).maybeSingle();
    if(result.error){console.warn("DCDS identity profile check:",result.error);return;}
    profile=result.data;
    const accessResult=await client.from("dcds_community_access").select("user_id").eq("user_id",user.id).eq("status","active").maybeSingle();
    communityAccessActive=!accessResult.error&&!!accessResult.data;
    $("dcdsIdentityRequestVisibility").disabled=!communityAccessActive;
    $("dcdsIdentityRequestVisibilityHint").textContent=communityAccessActive
      ?"DCDS must review and approve your profile before other students in your own age cohort can see it."
      :"Locked until your Community age review and membership are approved.";
    const communityGate=$("dcdsIdentityCommunityGate");
    if(communityGate){
      communityGate.hidden=communityAccessActive;
      let gateCopy="Complete your DCDS Community age review, then request Community membership. A DCDS administrator must approve that membership before this option unlocks.";
      try{
        const ageResult=await client.from("dcds_community_age_requests").select("age_band,status").eq("user_id",user.id).maybeSingle();
        if(!ageResult.error&&ageResult.data?.status==="pending"){
          gateCopy="Your "+(ageResult.data.age_band==="18_plus"?"18+":"13–17")+" Community age-band request is awaiting DCDS review. Once verified, request Community membership; an administrator must approve it before cohort visibility becomes available.";
        }else if(!ageResult.error&&ageResult.data?.status==="verified"){
          const requestResult=await client.from("dcds_community_access_requests").select("status").eq("user_id",user.id).maybeSingle();
          if(!requestResult.error&&requestResult.data?.status==="pending"){
            gateCopy="Your age review is verified, but your separate Community membership request is still awaiting DCDS approval. This choice unlocks after membership is approved.";
          }else{
            gateCopy="Your age review is verified. Open Student Community and submit the separate Community membership request. It must be approved before cohort visibility unlocks.";
          }
        }
      }catch(error){console.warn("DCDS Community visibility gate status:",error);}
      $("dcdsIdentityCommunityGateCopy").textContent=gateCopy;
    }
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
    const visibility=profile?.visibility==="cohort"?"cohort":profile?.visibility==="pending_review"?"pending_review":"private";
    const hasApprovedCohortVisibility=profile?.visibility==="cohort";
    $("dcdsIdentityApprovedVisibility").hidden=!hasApprovedCohortVisibility;
    document.querySelectorAll('input[name="dcdsIdentityVisibility"]').forEach(input=>{
      input.checked=input.value===visibility;
      if(input.value==="cohort"&&!hasApprovedCohortVisibility)input.checked=false;
    });
    if(profile?.avatar_path){
      try{
        const session=await client.auth.getSession();const token=session.data?.session?.access_token;
        if(token){const response=await fetch(API+"/private/media?key="+encodeURIComponent(profile.avatar_path),{headers:{"Authorization":"Bearer "+token},cache:"no-store"});if(response.ok)$("dcdsIdentityAvatar").src=URL.createObjectURL(await response.blob());}
      }catch(error){console.warn("DCDS identity photo preview:",error);}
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
    let newAvatarPath=null;
    try{
      const name=$("dcdsIdentityName").value.trim(),username=$("dcdsIdentityUsername").value.trim().toLowerCase();
      await checkUsername();
      if(usernameState!=="available")throw new Error("Choose a username that is available.");
      const oldAvatarPath=profile?.avatar_path||null;
      let avatarPath=await uploadAvatar(selectedPhoto);
      if(avatarPath&&avatarPath!==oldAvatarPath)newAvatarPath=avatarPath;
      const selected=[...$("dcdsIdentityInterests").querySelectorAll("input:checked")].map(x=>x.value);
      const selectedVisibility=document.querySelector('input[name="dcdsIdentityVisibility"]:checked')?.value||"private";
      if(selectedVisibility==="pending_review"&&!communityAccessActive)throw new Error("Your private profile is ready to save. Request cohort visibility after DCDS Community access is approved.");
      const approvedVisibility=profile?.visibility==="cohort"&&selectedVisibility==="cohort"?"cohort":selectedVisibility==="cohort"?"pending_review":selectedVisibility;
      const payload={
        user_id:user.id,display_name:name,username,headline:profile?.headline||"",
        bio:$("dcdsIdentityBio").value.trim(),skill_tags:tags($("dcdsIdentitySkills").value),
        interest_tags:selected,avatar_path:avatarPath,visibility:approvedVisibility,
        profile_completed_at:new Date().toISOString(),profile_onboarding_dismissed_at:null,
        show_courses:$("dcdsIdentityShowCourses").checked&&learning.courses.length>0,
        show_certificates:$("dcdsIdentityShowCertificates").checked&&learning.certificates.length>0,
        updated_at:new Date().toISOString()
      };
      const result=await client.from("dcds_community_profiles").upsert(payload,{onConflict:"user_id"});
      if(result.error)throw result.error;
      profile=payload;try{localStorage.removeItem("dcdsIdentitySnoozed:"+user.id);}catch(_){}
      $("dcdsIdentityModal").hidden=true;document.body.classList.remove("dcds-identity-modal-open");
      const banner=$("dcdsIdentityTitle");if(banner)banner.textContent="Your DCDS Identity is ready";
      const action=$("openDcdsIdentityOnboarding");if(action)action.textContent="Edit my DCDS Identity ↗";
      const confirmation=approvedVisibility==="pending_review"?"Your profile is saved. Cohort visibility is awaiting DCDS administrator approval.":"Your profile is saved privately. You can request cohort visibility whenever you are ready.";
      const prompt=document.querySelector(".dcds-identity-prompt small");if(prompt)prompt.textContent=confirmation;
      if(oldAvatarPath&&oldAvatarPath!==avatarPath){
        try{
          const session=await client.auth.getSession();
          const token=session.data?.session?.access_token;
          if(token){
            await fetch(API+"/private/object",{method:"DELETE",headers:{"Authorization":"Bearer "+token,"X-Object-Key":oldAvatarPath}});
            const legacy=await client.storage.from("dcds-community-avatars").remove([oldAvatarPath]);
            if(legacy.error)console.warn("Legacy identity avatar cleanup:",legacy.error);
          }
        }catch(error){console.warn("Old identity avatar cleanup needs review:",error);}
      }
    }catch(error){
      if(newAvatarPath&&newAvatarPath!==(profile?.avatar_path||null)){
        try{
          const session=await client.auth.getSession(),token=session.data?.session?.access_token;
          if(token)await fetch(API+"/private/object",{method:"DELETE",headers:{"Authorization":"Bearer "+token,"X-Object-Key":newAvatarPath}});
        }catch(cleanupError){console.warn("Unlinked DCDS identity avatar needs cleanup:",cleanupError);}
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
