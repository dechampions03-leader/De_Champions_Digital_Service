(function (window) {
  "use strict";
  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
      return ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c];
    });
  }
  function validUuid(value) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ""));
  }
  function dateLabel(value) {
    if (!value) return "Date not recorded";
    var date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Date not recorded" :
      date.toLocaleDateString("en-NG", { year:"numeric", month:"long", day:"numeric" });
  }
  function open(certificate, studentName, courseTitle) {
    if (!certificate || certificate.status === "revoked") {
      window.alert("This certificate has been revoked and cannot be printed as a valid credential.");
      return;
    }
    var id = String(certificate.id || "");
    if (!validUuid(id)) {
      window.alert("This certificate is missing its verification reference. Refresh your student dashboard and try again.");
      return;
    }
    var verifyUrl = new URL("./verify-certificate.html?id=" + encodeURIComponent(id), window.location.href).href;
    var data = {
      student: esc(studentName || "DCDS Student"),
      course: esc(courseTitle || "DCDS Course"),
      number: esc(certificate.certificate_number || ""),
      date: esc(dateLabel(certificate.issued_at)),
      status: certificate.status === "admin_verified" ? "ADMIN VERIFIED" : "OFFICIALLY ISSUED",
      verifyUrl: esc(verifyUrl),
      verifyJson: JSON.stringify(verifyUrl),
      qrScriptJson: JSON.stringify(new URL("./assets/dcds-qr-generator.min.js?v=20261130-1", window.location.href).href)
    };
    var html = [
'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
'<title>DCDS Certificate — '+data.number+'</title>',
'<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
'<link href="https://fonts.googleapis.com/css2?family=Allura&family=DM+Sans:wght@400;500;600;700;800&family=Playfair+Display:wght@600;700;800&display=swap" rel="stylesheet">',
'<style>',
':root{--deep:#2b084d;--purple:#7628d8;--muted:#62586e}',
'*{box-sizing:border-box}',
'html,body{margin:0;min-height:100%;font-family:DM Sans,Arial,sans-serif;color:#2c2340}',
'body{padding:10px;background:linear-gradient(135deg,#f4eafa,#fff 48%,#f0e5f8);display:flex;justify-content:center;align-items:flex-start}',
'.toolbar{position:fixed;z-index:20;top:10px;right:12px}',
'.print-button{border:0;border-radius:11px;padding:10px 16px;background:linear-gradient(110deg,#8e31cf,#4d0878);color:#fff;font:800 12px DM Sans,Arial,sans-serif;cursor:pointer;box-shadow:0 7px 18px #32105f25}',
'.print-button:disabled{opacity:.6;cursor:wait}',
'.stage{width:min(1536px,calc(100vw - 20px));margin:42px auto 8px}',
'.certificate{width:100%;aspect-ratio:3/2;position:relative;isolation:isolate;overflow:hidden;container-type:inline-size;border:2px solid #6c239d;border-radius:4.1cqw;background:radial-gradient(ellipse at -3% 8%,rgba(158,100,209,.17) 0 9%,transparent 23%),radial-gradient(ellipse at 1% 24%,rgba(116,49,172,.10) 0 12%,transparent 25%),radial-gradient(ellipse at 104% 102%,rgba(174,126,219,.18) 0 10%,transparent 26%),radial-gradient(ellipse at 98% 84%,rgba(216,193,239,.20) 0 12%,transparent 27%),linear-gradient(135deg,#fff 0%,#fdfbff 54%,#f8f2fd 100%);box-shadow:0 22px 65px rgba(53,17,84,.14);-webkit-print-color-adjust:exact;print-color-adjust:exact}',
'.certificate:before{content:"";position:absolute;z-index:0;inset:1.05%;border:1px solid rgba(138,89,183,.24);border-radius:3.2cqw;pointer-events:none}',
'.certificate:after{content:"";position:absolute;z-index:0;inset:0;pointer-events:none;background:linear-gradient(132deg,transparent 0 10%,rgba(255,255,255,.52) 10.1% 10.5%,transparent 10.7% 100%),radial-gradient(ellipse at 0% 0%,rgba(129,75,177,.05),transparent 28%),radial-gradient(ellipse at 100% 100%,rgba(153,104,206,.06),transparent 32%)}',
'.brand{position:absolute;z-index:2;top:4.15%;left:31%;width:38%;height:11.2%;display:flex;align-items:center;justify-content:center;gap:1.45%;color:var(--deep)}',
'.brand-line{position:absolute;top:49%;width:17%;height:1px;background:linear-gradient(90deg,transparent,#9a78b8)}',
'.brand-line.left{right:100%;margin-right:2.4%}.brand-line.right{left:100%;margin-left:2.4%;background:linear-gradient(90deg,#9a78b8,transparent)}',
'.brand-mark{width:22%;height:100%;flex:0 0 22%;display:grid;place-items:center;border-radius:17%;background:linear-gradient(140deg,#b33cf0 0%,#7a10b6 56%,#4b0878 100%);color:#fff;font:700 2.05cqw Playfair Display,Georgia,serif;box-shadow:0 4px 10px rgba(77,8,120,.12)}',
'.brand-divider{width:1px;height:89%;background:#4b176b;flex:0 0 1px}',
'.brand-copy{min-width:0;text-align:left}.brand-copy strong{display:block;color:#28123e;font:800 1.82cqw/1.08 DM Sans,Arial,sans-serif;letter-spacing:.005em}',
'.brand-copy span{display:block;margin-top:.7cqw;color:#8135ad;font:800 .82cqw/1.2 DM Sans,Arial,sans-serif;letter-spacing:.16em;white-space:nowrap}',
'.title-block{position:absolute;z-index:1;left:12%;width:72%;top:17%;text-align:center}',
'.title-block h1{margin:0;color:#2d084f;font:700 5.05cqw/1.08 Playfair Display,Georgia,serif;letter-spacing:-.035em;white-space:nowrap}',
'.title-rule{width:16%;height:.42cqw;min-height:2px;border-radius:99px;margin:1.55cqw auto 0;background:linear-gradient(90deg,#a33ce0,#6f13b0)}',
'.intro{position:absolute;z-index:1;top:29.4%;left:20%;width:60%;margin:0;text-align:center;color:#51465f;font-size:1.92cqw;line-height:1.25}',
'.recipient{position:absolute;z-index:1;top:35%;left:17%;width:66%;text-align:center}',
'.student-name{margin:0 auto;padding:0 1cqw .55cqw;max-width:100%;border-bottom:1px solid #9b56c7;color:#2d084f;font:700 5.15cqw/1.1 Playfair Display,Georgia,serif;letter-spacing:-.025em;overflow-wrap:anywhere}',
'.completion-line{margin:1.05cqw 0 .7cqw;color:#62596c;font-size:1.75cqw;line-height:1.3}',
'.course-title{display:flex;align-items:center;justify-content:center;width:43%;min-height:7.15cqw;margin:.4cqw auto .8cqw;padding:.5cqw 2cqw;border-radius:999px;background:linear-gradient(105deg,#6d11a4,#8418bb 52%,#7020a6);color:#fff;font:700 3.55cqw/1.12 Playfair Display,Georgia,serif;box-shadow:0 4px 14px rgba(87,14,130,.10);overflow-wrap:anywhere}',
'.description{max-width:78%;margin:0 auto;color:#5f566b;font-size:1.72cqw;line-height:1.35}',
'.signatures{position:absolute;z-index:1;left:18%;width:64%;top:68.1%;display:grid;grid-template-columns:1fr 1fr;gap:10%;text-align:center}',
'.signer{min-width:0}.signature-mark{width:84%;height:5.1cqw;margin:0 auto -.32cqw;color:#32104f}.signature-mark svg{display:block;width:100%;height:100%;overflow:visible}.signature-mark path{fill:none;stroke:currentColor;stroke-width:2.15;stroke-linecap:round;stroke-linejoin:round}.signer-line{position:relative;z-index:1;width:84%;height:1px;margin:0 auto .55cqw;border-bottom:1px solid #6d3a91}',
'.signer strong{display:block;color:#3b155b;font:800 1.6cqw/1.2 DM Sans,Arial,sans-serif}.signer span{display:block;margin-top:.22cqw;color:#4f465c;font-size:1.33cqw;line-height:1.25}',
'.academy-ribbon{position:absolute;z-index:3;top:0;right:4.75%;width:13.15%;height:46.7%;display:flex;align-items:flex-start;justify-content:center;padding-top:10.5%;color:#fff;text-align:center;background:linear-gradient(150deg,#9325c0 0%,#7312a8 52%,#4e087f 100%);clip-path:polygon(0 0,100% 0,100% 82%,51% 100%,0 83%)}',
'.academy-ribbon:before{content:"";position:absolute;inset:0;background:linear-gradient(110deg,rgba(255,255,255,.08),transparent 42%,rgba(25,0,46,.12))}',
'.academy-inner{position:relative;z-index:1;display:flex;flex-direction:column;align-items:center}',
'.academy-cap{width:49%;aspect-ratio:1.18;display:grid;place-items:center}.academy-cap svg{width:100%;height:100%;display:block}',
'.academy-name{margin-top:1.1cqw;font:700 2.6cqw/1 Playfair Display,Georgia,serif;letter-spacing:.005em}',
'.academy-label{margin-top:.15cqw;font:800 1.65cqw/1.15 DM Sans,Arial,sans-serif;letter-spacing:.01em}',
'.academy-stars{margin-top:1.1cqw;color:#f4d98a;font-size:1.65cqw;letter-spacing:.42cqw;white-space:nowrap}',
'.footer-strip{position:absolute;z-index:4;left:6.25%;bottom:2.15%;width:87.5%;height:13.45%;display:grid;grid-template-columns:1.34fr 1fr 1fr .88fr;align-items:center;padding:.65cqw .7cqw;border:1px solid #b995d4;border-radius:2.1cqw;background:rgba(255,255,255,.78);box-shadow:0 4px 16px rgba(71,25,105,.04)}',
'.qr-cell{min-width:0;height:100%;display:flex;align-items:center;gap:1.1cqw;padding-right:.85cqw}',
'.qr-frame{width:34%;height:92%;flex:0 0 34%;padding:.35cqw;display:grid;place-items:center;border:2px solid #6a258f;border-radius:1.15cqw;background:#fff}',
'#certificateQr{width:100%;height:100%;display:grid;place-items:center;overflow:hidden}#certificateQr canvas,#certificateQr img{width:100%!important;height:100%!important;max-width:none;max-height:none;object-fit:contain;image-rendering:pixelated}#certificateQr table{width:100%;height:100%;border-collapse:collapse}#certificateQr td{padding:0}.qr-copy{min-width:0;text-align:left}',
'.qr-copy strong{display:block;color:#67268f;font-size:1.38cqw;font-weight:800;line-height:1.18}.qr-copy span{display:block;margin-top:.38cqw;color:#4f465d;font-size:1.05cqw;line-height:1.3}',
'.qr-copy a{display:inline-block;margin-top:.38cqw;color:#6b2593;font-size:.92cqw;font-weight:800;line-height:1.2;overflow-wrap:anywhere;text-decoration:none}',
'.meta-cell{min-width:0;height:67%;padding-left:1.6cqw;border-left:1px solid #b99bce;display:flex;align-items:center;gap:1.15cqw}',
'.meta-icon{width:2.9cqw;height:2.9cqw;flex:0 0 2.9cqw;color:#5c1d86}.meta-icon svg{width:100%;height:100%;display:block}',
'.meta-text{min-width:0}.meta-text label{display:block;color:#62566e;font-size:1.08cqw;line-height:1.2}.meta-text strong{display:block;margin-top:.33cqw;color:#32104f;font-size:1.25cqw;font-weight:800;line-height:1.23;overflow-wrap:anywhere}',
'.qr-error{position:absolute;z-index:8;left:50%;top:50%;transform:translate(-50%,-50%);width:min(82%,460px);padding:14px 16px;border:1px solid #dfc9ee;border-radius:12px;background:#fff;color:#511078;text-align:center;font:700 12px DM Sans,Arial,sans-serif;box-shadow:0 8px 30px #32105f20}',
'@media print{@page{size:297mm 198mm;margin:0}html,body{width:297mm!important;height:198mm!important;min-width:297mm!important;min-height:198mm!important;margin:0!important;padding:0!important;overflow:hidden!important;background:#fff!important}body{display:block!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}.toolbar{display:none!important}.stage{width:297mm!important;height:198mm!important;margin:0!important;padding:0!important;overflow:hidden!important}.certificate{width:297mm!important;height:198mm!important;min-width:0!important;aspect-ratio:auto!important;border:1.2mm solid #6c239d!important;border-radius:12mm!important;box-shadow:none!important}.certificate:before{border-radius:10mm!important}.brand-copy strong{font-size:5.1mm!important}.brand-copy span{font-size:2.3mm!important}.brand-mark{font-size:5.7mm!important}.title-block h1{font-size:15mm!important}.intro{font-size:5.7mm!important}.student-name{font-size:15mm!important}.completion-line{font-size:5.2mm!important}.course-title{font-size:10.5mm!important}.description{font-size:5.1mm!important}.signer strong{font-size:4.8mm!important}.signer span{font-size:4mm!important}.academy-name{font-size:7.6mm!important}.academy-label{font-size:4.8mm!important}.academy-stars{font-size:4.8mm!important}.footer-strip{border-radius:6mm!important}.qr-copy strong{font-size:4.1mm!important}.qr-copy span{font-size:3.1mm!important}.qr-copy a{font-size:2.8mm!important}.meta-text label{font-size:3.2mm!important}.meta-text strong{font-size:3.8mm!important}.meta-icon{width:8mm!important;height:8mm!important;flex-basis:8mm!important}}',
'</style></head><body>',
'<div class="toolbar"><button class="print-button" id="printCertificate" type="button" disabled>Preparing certificate verification…</button></div>',
'<div class="stage"><main class="certificate" aria-label="DCDS Academy Certificate of Completion">',
'<header class="brand"><span class="brand-line left"></span><div class="brand-mark">DCDS</div><span class="brand-divider"></span><div class="brand-copy"><strong>DE CHAMPIONS<br>DIGITAL SERVICES</strong><span>CREATE. LEARN. INNOVATE. EARN</span></div><span class="brand-line right"></span></header>',
'<section class="title-block"><h1>Certificate of Completion</h1><div class="title-rule"></div></section>',
'<p class="intro">This is to certify that</p>',
'<section class="recipient"><h2 class="student-name">__STUDENT__</h2><p class="completion-line">has successfully completed the learning requirements for</p><div class="course-title">__COURSE__</div><p class="description">and has demonstrated the knowledge, practical skills and creativity required to excel in this course.</p></section>',
'<section class="signatures" aria-label="Certificate authorisation"><div class="signer"><div class="signature-mark founder-mark" aria-label="Founder signature"><svg viewBox="0 0 300 64" role="img" aria-label="Founder handwritten signature"><path d="M 23 49 C 8 40 13 15 39 10 C 63 5 77 26 60 41 C 47 52 29 51 25 40 C 21 29 36 24 52 29 C 72 35 79 52 101 52 C 119 52 132 40 127 29 C 122 20 109 28 109 40 C 110 52 127 54 143 45 C 159 36 166 26 179 31 C 190 35 189 47 179 50 C 168 52 167 40 178 37 C 191 34 203 43 220 43 C 239 43 253 36 273 38"/><path d="M 48 59 C 88 63 119 61 151 57 C 184 53 215 55 245 52"/></svg></div><div class="signer-line"></div><strong>Jeremiah Chuks Godspower</strong><span>Founder &amp; Chief Executive</span></div><div class="signer"><div class="signature-mark dcds-mark" aria-label="Course instructor signature"><svg viewBox="0 0 300 64" role="img" aria-label="Course instructor handwritten signature"><path d="M 24 48 C 37 41 27 20 45 14 C 62 9 73 26 60 39 C 50 49 39 41 49 32 C 62 22 81 31 94 42 C 107 52 119 47 128 35 C 135 25 144 23 150 31 C 156 39 146 49 137 47 C 129 45 131 36 142 34 C 156 31 169 44 187 44 C 207 44 225 34 247 37 C 257 38 264 42 276 41"/><path d="M 75 58 C 113 61 149 59 183 55 C 211 52 237 53 264 50"/></svg></div><div class="signer-line"></div><strong>Course Instructor</strong><span>DCDS Academy</span></div></section>',
'<aside class="academy-ribbon" aria-label="DCDS Academy"><div class="academy-inner"><div class="academy-cap"><svg viewBox="0 0 150 120" role="img" aria-label="Graduation cap" fill="none"><path d="M5 35 75 4l70 31-70 31L5 35Z" fill="#fff"/><path d="M35 53v34c25 17 55 17 80 0V53L75 72 35 53Z" fill="#fff"/><path d="M143 39v43" stroke="#fff" stroke-width="5" stroke-linecap="round"/><circle cx="143" cy="87" r="7" fill="#fff"/></svg></div><div class="academy-name">DCDS</div><div class="academy-label">ACADEMY</div><div class="academy-stars">★ ★ ★</div></div></aside>',
'<footer class="footer-strip"><div class="qr-cell"><div class="qr-frame"><div id="certificateQr" role="img" aria-label="Unique certificate verification QR code"></div></div><div class="qr-copy"><strong>Verify Certificate</strong><span>Scan the QR code or visit our portal to confirm.</span><a href="__VERIFY_URL__" target="_blank" rel="noopener">Open verification portal</a></div></div>',
'<div class="meta-cell"><div class="meta-icon" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><rect x="3" y="6" width="26" height="22" rx="3" stroke="currentColor" stroke-width="2"/><path d="M10 3v6M22 3v6M3 12h26" stroke="currentColor" stroke-width="2"/><path d="M9 17h4v4H9zM18 17h4v4h-4z" fill="currentColor"/></svg></div><div class="meta-text"><label>Certificate No.</label><strong>__NUMBER__</strong></div></div>',
'<div class="meta-cell"><div class="meta-icon" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><circle cx="16" cy="16" r="13" stroke="currentColor" stroke-width="2.5"/><path d="M16 8v9l6 4" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg></div><div class="meta-text"><label>Date Issued</label><strong>__DATE__</strong></div></div>',
'<div class="meta-cell"><div class="meta-icon" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><circle cx="16" cy="16" r="13" stroke="currentColor" stroke-width="2.5"/><path d="m9 16 5 5 9-10" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></div><div class="meta-text"><label>Certificate Status</label><strong>__STATUS__</strong></div></div></footer>',
'<div class="qr-error" id="qrError" hidden></div></main></div>',
'<script>(function(){var url=__VERIFY_JSON__;var qrScriptUrl=__QR_SCRIPT_JSON__;var button=document.getElementById("printCertificate");var qrHost=document.getElementById("certificateQr");var error=document.getElementById("qrError");var ready=false;var libraryPromise=null;function fail(message){ready=false;button.disabled=false;button.textContent="Retry QR code";error.hidden=false;error.textContent=message;}function loadLibrary(){if(typeof window.QRCode==="function")return Promise.resolve();if(!libraryPromise){libraryPromise=new Promise(function(resolve,reject){var script=document.createElement("script");script.src=qrScriptUrl;script.async=true;script.onload=function(){if(typeof window.QRCode==="function")resolve();else{libraryPromise=null;reject(new Error("QR library loaded without its generator."));}};script.onerror=function(){script.remove();libraryPromise=null;reject(new Error("The locally hosted QR generator could not be loaded."));};document.head.appendChild(script);});}return libraryPromise;}async function prepare(){ready=false;button.disabled=true;button.textContent="Preparing verification code…";error.hidden=true;qrHost.innerHTML="";try{await loadLibrary();new window.QRCode(qrHost,{text:url,width:240,height:240,colorDark:"#32104f",colorLight:"#ffffff",correctLevel:window.QRCode.CorrectLevel.H});await new Promise(function(resolve){window.setTimeout(resolve,60);});var drawing=qrHost.querySelector("canvas,img,table");if(!drawing)throw new Error("The QR generator did not produce a scannable image.");ready=true;button.disabled=false;button.textContent="Print / Save as PDF";}catch(err){console.error("DCDS certificate QR generation failed:",err);fail("The QR code could not be prepared. Check your connection, then tap Retry QR code. The certificate will not print without a real verification code.");}}window.addEventListener("load",prepare,{once:true});button.addEventListener("click",async function(){if(!ready){prepare();return;}button.disabled=true;button.textContent="Opening print options…";if(document.fonts&&document.fonts.ready)await document.fonts.ready;window.print();button.disabled=false;button.textContent="Print / Save as PDF";});})();<\/script>',
'</body></html>'
    ].join("");
    html = html
      .replace("__STUDENT__", data.student)
      .replace("__COURSE__", data.course)
      .replace("__NUMBER__", data.number)
      .replace("__DATE__", data.date)
      .replace("__STATUS__", data.status)
      .replace("__VERIFY_URL__", data.verifyUrl)
      .replace("__VERIFY_JSON__", data.verifyJson)
      .replace("__QR_SCRIPT_JSON__", data.qrScriptJson);
    openCertificateViewer(html, data.number);
  }

  function openCertificateViewer(html, certificateNumber) {
    var old = document.getElementById("dcds-certificate-viewer");
    if (old) old.remove();
    if (!document.getElementById("dcds-certificate-viewer-styles")) {
      var style = document.createElement("style");
      style.id = "dcds-certificate-viewer-styles";
      style.textContent = [
        "#dcds-certificate-viewer{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;gap:10px;padding:12px;background:rgba(22,7,39,.97);color:#fff;font-family:'DM Sans',Arial,sans-serif}",
        "#dcds-certificate-viewer *{box-sizing:border-box}",
        "#dcds-certificate-viewer .viewer-toolbar{width:min(1536px,100%);margin:0 auto;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}",
        "#dcds-certificate-viewer .viewer-brand{font-size:12px;font-weight:800;letter-spacing:.08em;color:#f3eaff}",
        "#dcds-certificate-viewer .viewer-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
        "#dcds-certificate-viewer button{font:800 12px 'DM Sans',Arial,sans-serif;cursor:pointer}",
        "#dcds-certificate-viewer .download-wrap{position:relative}",
        "#dcds-certificate-viewer .download-trigger{min-height:42px;padding:0 16px;border:1px solid #b88ae0;border-radius:12px;background:linear-gradient(110deg,#9635d6,#50107d);color:#fff;box-shadow:0 7px 18px #0002}",
        "#dcds-certificate-viewer .close-trigger{width:42px;height:42px;border:1px solid #62427d;border-radius:12px;background:#2d1743;color:#fff;font-size:23px;line-height:1}",
        "#dcds-certificate-viewer .download-menu{position:absolute;z-index:5;top:calc(100% + 8px);right:0;width:min(280px,calc(100vw - 16px));max-width:calc(100vw - 16px);padding:7px;border:1px solid #e1d1f1;border-radius:14px;background:#fff;box-shadow:0 18px 42px #0004}",
        "#dcds-certificate-viewer .download-menu[hidden]{display:none!important}",
        "#dcds-certificate-viewer .format-option{display:flex;width:100%;align-items:center;justify-content:space-between;min-height:42px;padding:0 12px;border:0;border-radius:9px;background:#fff;color:#351052;text-align:left}",
        "#dcds-certificate-viewer .format-option:hover{background:#f3e9fb}",
        "#dcds-certificate-viewer .format-option small{font-size:10px;font-weight:600;color:#8b789c}",
        "#dcds-certificate-viewer .viewer-status{max-width:48vw;color:#dfccef;font-size:11px;line-height:1.4;text-align:right}",
        "#dcds-certificate-viewer .viewer-frame-wrap{width:min(1536px,100%);min-height:0;flex:1;margin:0 auto;overflow:hidden;border:1px solid #51336a;border-radius:16px;background:#f6effb}",
        "#dcds-certificate-viewer iframe{display:block;width:100%;height:100%;min-height:300px;border:0;background:#f6effb}",
        "@media(max-width:560px){#dcds-certificate-viewer{padding:8px;gap:8px;padding-top:max(8px,env(safe-area-inset-top,8px));padding-bottom:max(8px,env(safe-area-inset-bottom,8px))}#dcds-certificate-viewer .viewer-brand{display:none}#dcds-certificate-viewer .viewer-toolbar{justify-content:flex-end}#dcds-certificate-viewer .viewer-status{max-width:100%;width:100%;order:3;text-align:left}#dcds-certificate-viewer .viewer-frame-wrap{border-radius:10px;overscroll-behavior:contain}#dcds-certificate-viewer .download-menu{position:fixed;top:calc(env(safe-area-inset-top,0px) + 58px);left:8px;right:auto;width:min(280px,calc(100vw - 16px));max-width:calc(100vw - 16px);max-height:calc(100vh - 80px);overflow-y:auto}#dcds-certificate-viewer .download-trigger{min-height:40px}#dcds-certificate-viewer .close-trigger{width:40px;height:40px}}"
      ].join("\n");
      document.head.appendChild(style);
    }

    var overlay = document.createElement("div");
    overlay.id = "dcds-certificate-viewer";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "DCDS certificate preview and downloads");
    overlay.innerHTML = [
      '<div class="viewer-toolbar">',
      '<div class="viewer-brand">DCDS ACADEMY · CERTIFICATE PREVIEW</div>',
      '<div class="viewer-actions">',
      '<span class="viewer-status" id="dcds-certificate-status">Preparing your verified certificate…</span>',
      '<div class="download-wrap">',
      '<button type="button" class="download-trigger" id="dcds-download-trigger" aria-haspopup="true" aria-expanded="false">Download Certificate ▾</button>',
      '<div class="download-menu" id="dcds-download-menu" role="menu" hidden>',
      '<button type="button" class="format-option" data-format="pdf" role="menuitem"><span>Download PDF</span><small>Landscape document</small></button>',
      '<button type="button" class="format-option" data-format="svg" role="menuitem"><span>Download SVG</span><small>Scalable artwork</small></button>',
      '<button type="button" class="format-option" data-format="png" role="menuitem"><span>Download PNG</span><small>High-resolution image</small></button>',
      '<button type="button" class="format-option" data-format="jpg" role="menuitem"><span>Download JPG</span><small>High-quality image</small></button>',
      '<button type="button" class="format-option" data-format="webp" role="menuitem"><span>Download WebP</span><small>Smaller image file</small></button>',
      '</div></div>',
      '<button type="button" class="close-trigger" id="dcds-certificate-close" aria-label="Close certificate preview">×</button>',
      '</div></div>',
      '<div class="viewer-frame-wrap"><iframe id="dcds-certificate-frame" title="DCDS Academy Certificate Preview"></iframe></div>'
    ].join("");

    var previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.body.appendChild(overlay);

    var frame = overlay.querySelector("#dcds-certificate-frame");
    var trigger = overlay.querySelector("#dcds-download-trigger");
    var menu = overlay.querySelector("#dcds-download-menu");
    var status = overlay.querySelector("#dcds-certificate-status");
    var baseTag = '<base href="' + esc(window.location.href) + '">';
    var hiddenToolbar = '<style>.toolbar{display:none!important}body{padding:4px!important}.stage{width:100%!important;max-width:none!important;margin:4px auto!important}.certificate{width:100%!important}</style>';
    var srcdoc = html.replace("</head>", baseTag + hiddenToolbar + "</head>");

    function closeViewer() {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      overlay.remove();
    }
    function onKeyDown(event) {
      if (event.key === "Escape") closeViewer();
    }
    overlay.querySelector("#dcds-certificate-close").addEventListener("click", closeViewer);
    document.addEventListener("keydown", onKeyDown);
    overlay.addEventListener("click", function(event) {
      if (event.target === overlay) closeViewer();
    });
    trigger.addEventListener("click", function() {
      var opening = menu.hidden;
      menu.hidden = !opening;
      trigger.setAttribute("aria-expanded", opening ? "true" : "false");
    });
    document.addEventListener("click", function closeMenu(event) {
      if (!overlay.isConnected) {
        document.removeEventListener("click", closeMenu);
        return;
      }
      if (!event.target.closest("#dcds-certificate-viewer .download-wrap")) {
        menu.hidden = true;
        trigger.setAttribute("aria-expanded", "false");
      }
    });

    function waitForQr() {
      return new Promise(function(resolve, reject) {
        var started = Date.now();
        function check() {
          if (!overlay.isConnected) { reject(new Error("Certificate preview was closed.")); return; }
          var child = frame.contentDocument;
          var button = child && child.getElementById("printCertificate");
          if (button && !button.disabled && button.textContent.trim() === "Print / Save as PDF") {
            resolve(child);
            return;
          }
          if (button && button.textContent.trim() === "Retry QR code") {
            reject(new Error("The QR code could not be prepared. Reopen the certificate and retry."));
            return;
          }
          if (Date.now() - started > 18000) {
            reject(new Error("The certificate is taking too long to prepare. Please close it and open it again."));
            return;
          }
          window.setTimeout(check, 120);
        }
        check();
      });
    }

    function makeCertificateSvg(child) {
      var certificate = child.querySelector(".certificate");
      if (!certificate) throw new Error("The certificate artwork could not be found.");
      var clone = certificate.cloneNode(true);
      var sourceQr = child.getElementById("certificateQr");
      var clonedQr = clone.querySelector("#certificateQr");
      var qrCanvas = sourceQr && sourceQr.querySelector("canvas");
      var qrImage = sourceQr && sourceQr.querySelector("img");
      if (qrCanvas && qrCanvas.width && qrCanvas.height) {
        var img = child.createElement("img");
        img.setAttribute("src", qrCanvas.toDataURL("image/png"));
        img.setAttribute("alt", "Certificate verification QR code");
        clonedQr.replaceChildren(img);
      } else if (qrImage && qrImage.src) {
        var imageClone = child.createElement("img");
        imageClone.setAttribute("src", qrImage.src);
        imageClone.setAttribute("alt", "Certificate verification QR code");
        clonedQr.replaceChildren(imageClone);
      } else {
        throw new Error("The scannable verification QR code is not ready.");
      }
      var styleText = Array.from(child.querySelectorAll("style")).map(function(node) {
        return node.textContent || "";
      }).join("\n");
      var fontImport = "";
      var exportOverrides = ".certificate{width:1536px!important;height:1024px!important;aspect-ratio:auto!important;max-width:none!important}.qr-frame img{display:block;width:100%;height:100%;object-fit:contain}.qr-error{display:none!important}";
      var serialized = new XMLSerializer().serializeToString(clone);
      var svg = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xhtml="http://www.w3.org/1999/xhtml" width="1536" height="1024" viewBox="0 0 1536 1024">' +
        '<foreignObject x="0" y="0" width="1536" height="1024">' +
        '<div xmlns="http://www.w3.org/1999/xhtml" style="width:1536px;height:1024px;overflow:hidden">' +
        '<style><![CDATA[' + fontImport + "\n" + styleText + "\n" + exportOverrides + ']]></style>' +
        serialized +
        '</div></foreignObject></svg>';
      return svg;
    }

    function svgToCanvas(svgText) {
      return new Promise(function(resolve, reject) {
        var blob = new Blob([svgText], {type:"image/svg+xml;charset=utf-8"});
        var objectUrl = URL.createObjectURL(blob);
        var image = new Image();
        image.onload = function() {
          var canvas = document.createElement("canvas");
          canvas.width = 3072;
          canvas.height = 2048;
          var context = canvas.getContext("2d");
          if (!context) { URL.revokeObjectURL(objectUrl); reject(new Error("Image export is not available in this browser.")); return; }
          context.fillStyle = "#ffffff";
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          URL.revokeObjectURL(objectUrl);
          resolve(canvas);
        };
        image.onerror = function() {
          URL.revokeObjectURL(objectUrl);
          reject(new Error("This browser could not render the SVG export. Try SVG or PDF directly."));
        };
        image.src = objectUrl;
      });
    }

    function pdfFromJpeg(dataUrl, width, height) {
      var base64 = dataUrl.split(",")[1];
      var binary = atob(base64);
      var jpeg = new Uint8Array(binary.length);
      for (var i = 0; i < binary.length; i++) jpeg[i] = binary.charCodeAt(i);
      var encoder = new TextEncoder();
      var chunks = [];
      var length = 0;
      function pushBytes(bytes) { chunks.push(bytes); length += bytes.length; }
      function pushText(value) { pushBytes(encoder.encode(value)); }
      var offsets = [0];
      pushText("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
      function startObject(number) { offsets[number] = length; pushText(number + " 0 obj\n"); }
      function endObject() { pushText("\nendobj\n"); }
      startObject(1); pushText("<< /Type /Catalog /Pages 2 0 R >>"); endObject();
      startObject(2); pushText("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"); endObject();
      startObject(3); pushText("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 900 600] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>"); endObject();
      startObject(4);
      pushText("<< /Type /XObject /Subtype /Image /Width " + width + " /Height " + height + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + jpeg.length + " >>\nstream\n");
      pushBytes(jpeg);
      pushText("\nendstream");
      endObject();
      var stream = "q\n900 0 0 600 0 0 cm\n/Im0 Do\nQ";
      startObject(5); pushText("<< /Length " + encoder.encode(stream).length + " >>\nstream\n" + stream + "\nendstream"); endObject();
      var xrefOffset = length;
      pushText("xref\n0 6\n0000000000 65535 f \n");
      for (var objectNumber = 1; objectNumber <= 5; objectNumber++) {
        pushText(String(offsets[objectNumber]).padStart(10, "0") + " 00000 n \n");
      }
      pushText("trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + xrefOffset + "\n%%EOF");
      return new Blob(chunks, {type:"application/pdf"});
    }

    function saveBlob(blob, extension) {
      var safeNumber = String(certificateNumber || "certificate").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
      var anchor = document.createElement("a");
      var url = URL.createObjectURL(blob);
      anchor.href = url;
      anchor.download = "DCDS-Certificate-" + (safeNumber || "certificate") + "." + extension;
      anchor.style.display = "none";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(function() { URL.revokeObjectURL(url); }, 30000);
    }

    async function exportFormat(format, button) {
      menu.hidden = true;
      trigger.setAttribute("aria-expanded", "false");
      button.disabled = true;
      status.textContent = "Preparing " + format.toUpperCase() + "…";
      try {
        var child = await waitForQr();
        if (child.fonts && child.fonts.ready) await child.fonts.ready;
        var svgText = makeCertificateSvg(child);
        if (format === "svg") {
          saveBlob(new Blob([svgText], {type:"image/svg+xml;charset=utf-8"}), "svg");
        } else {
          var canvas = await svgToCanvas(svgText);
          if (format === "pdf") {
            var jpeg = canvas.toDataURL("image/jpeg", 0.97);
            saveBlob(pdfFromJpeg(jpeg, canvas.width, canvas.height), "pdf");
          } else {
            var mime = format === "jpg" ? "image/jpeg" : format === "webp" ? "image/webp" : "image/png";
            var extension = format === "jpg" ? "jpg" : format;
            var quality = format === "png" ? undefined : 0.96;
            var dataUrl = canvas.toDataURL(mime, quality);
            var response = await fetch(dataUrl);
            saveBlob(await response.blob(), extension);
          }
        }
        status.textContent = "Your " + format.toUpperCase() + " certificate has been downloaded.";
      } catch (error) {
        console.error("DCDS certificate export failed:", error);
        status.textContent = error && error.message ? error.message : "The export could not be completed. Please try again.";
      } finally {
        button.disabled = false;
      }
    }

    menu.querySelectorAll("[data-format]").forEach(function(button) {
      button.addEventListener("click", function() {
        exportFormat(button.dataset.format, button);
      });
    });

    frame.srcdoc = srcdoc;
    status.textContent = "Loading your certificate and unique QR verification code…";
  }
  window.DCDSCertificateRenderer = { open: open };
})(window);