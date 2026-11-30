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
      qrScriptJson: JSON.stringify(new URL("./assets/dcds-qr-generator.min.js?v=20261130-1", window.location.href).href),
      founderSignature: "data:image/png;base64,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",
      instructorSignature: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAL4AAABECAYAAAA/fY/iAAANKUlEQVR42u2deZSVZR3HP8MwM4zIImIuoZWluGCiluZWYpolFpW5okUuWGISIebRPNY5KtYxzI56QguXcsHIUDQz3DA1xOW4BRioGMmSgigOMMwM9Mfv+3R/95l7h2Xm3vsO83zPuee+2733ve/7fX7P97c8z1u1b4+vkZDQ1dAtXYKERPyEhET8hIRE/ISERPyEhET8hIRE/ISERPyEhET8hIQsoXu6BP/HNsDWWq4FqoD3gT7AQqAxXaJE/M6EGmAd0FJg38nAgcCJwEc38D1vAhcDU4DmRJ3OjaouVqvTDzgTGAts347vOQp4JNEnWfwsYzvg+8AFQK8C+xuAe4EHgZnqGdbqvRroD3wW+A5wmD7zcCJ/sviVRnUBGVMLDBdZvxDtawZ+DfxlE4lbDQxVIwnYFlieaNT5sCVEdXq45a2B6+SITopIfzewpzT/2M2w1i3AfcARbtsFKUCQiF9J5/XjwKPASmCU27dSVr8KOAmY6/bVb2bvMkOObnCOk6ObiF92/2QwcJuIOMTtmwMcB/TWfoCeaiQBqzfjN4Ok+pfe+yYKJee2XNa9CdgJuAEYFu2fIvnxVhEntqOv29uJQsnil6uhThThPOknAztjocq3sGRUKXGo3p9OFEoWv1SO6xotfwO4J9r/V2AksFQ6vhHLtNaW8JwGOYd6SqJQIn4psAbYAXgI+LTbPg84AZit9SbJoGpgFVZqUCr4+O/MRKFE/FLgNOD30bZiiaOmyAHtCMQ5gq2AK7R8HxY1Skgav0OIhjT68xHpJ2GRmUdKLGViZ9rjerd8aaJPsvgdhRbgDOB30fa9nawBKykoF7YB3pPUGqFtC4GXE32Sxe8o3B+RfhJQF5G+3D7Ge1p+wG0/NlEnWfz2aOZ6LJG0PbAkOvYEshM1+TEwQMt3Aa9SuEYoC6hx/o73TVYluueQhSK1g8mPh78O7EvHJpw2F7VYOcRrblsqTEtSp90YG5H+GuBTGSE92AAWT/ovifTVGb2fda4nPQD4AbBXRv25Luvc/hS4LNLND2bs+kx1y38AZjknPItoBMYBv4i27wz8J9G9fMTviUVgmpyeB3icXMnwAlmnrMiHXlh8/gys/h5Z/ZFsXmFbKdEHS9bVitzzixz3ReDWRPfySZ21ztFajYUGlzvSzwQGZoj0NTrPL5OLLjVjI7DWyVBUZ0g2vC+DclVE+jXkl0svSFQvL/F9dGEXETwUkP0NG8q3NkPXownYNZJcB6gHWC8ytVD5GvxqNdLdsBLsMW7fZVj1qm+cM2idjEtSp8TOVqNI70uFJ2IDRoIFXU/rEFwl0C9yZo8ll6jKSgMNBK4iNy7An+8M8sPA33P3uilRvjzEb8Ri9J70v8EGf3snsVLSIY7FL3XLIzPobIeozceiBrpW13ktlgQMg3IekpGBNFKs5FKnr1v+BPmJqXFYCDPudpsz0PAXufUxwE0ZvF8twEci0r+oa74Cm/1hiDM6p7rjahPdS0v8Fc46veG2nw9cre62KUNEqtV57qhtlwO/yuj96g/8260/CHxdPdczWDIwYG/5VH2SxS+f1Kkjv2T3ZKc7mzLW8N8gN4vaA2S76nKxW74BuFCyZ350L/fAMuC9yI1NSFMgltjiAzzh5MzPsaGBWUv61Bcg/XEZvU+15IcrbwR+JIPyz4j0+0sK1ZDGC5TV4l+OzUcJlu28SMvbAssq6MSCDRnsJkLMc6R/BiuKyypuBT6p5dtk6Wdis0wEPAd8BXg3gz3rFm/xvw1couUlwOnk5q+ppPWp0qtB78sc6WcCnyN7WdmAsbLsYFGaq+VHedLfARwiWdNP21LcvozE92nxgXoPhKpkHHy9076eHA9gWdqsYoSIDvAhFqOPB8CciU2aFYIGy+VjJYtfYuIHy/Ko2zYc+CBD/7NFFnKO23aTLOkgLATY18mhUjr+G5KePbV8NHCz27c1cKVbv0K91yRaR2waN0L2JY3fDvSUfDiZXPx4NjZPZSVRp/+2RqTfH3g2Oma/AvJrPDYHPlQm/Fej69kTK+kohDEi+weOyP2x8oU3sHxETRsWvyXRvuMGojRgo3zAklYLyK/GrBQGKPoxZhM+E8b39iWXkygn+un6xVOaPwGcImIHnIglBT/jtu2JzRFajU2hGIZO9seyu0udA5ykTjswxJH+DnKVgJUk/ZGSXguLkP4drDR6uI71OKeM5x+KzWqwkOUlcrxj0p+AVbT+V+tflbGZHJEecjNTtIj0g4E/6z+/qvfTksVvv8VfgCVRvLUvB4LMCtgVGI1liAvhYuBPWOZzDRZerQUec444kgzzRb4B6rle6AAJ003yq1kaPEyAtRtWSHZu9Jl1crynO41/EbmoWSE06ze6i/iT1SsUQjyE0tcthTp/3Dkni+8w1JH+Ucpb990gMozCQqevFyH933Xzxqubr1ejGSzZEEj/R2wKkcOAV6ShZ2Pz+3xrA/5QqIpc7KJEdY44gfQNcp57YnN/PqsoTUz6RdjAkulY2PVK+SOXRCRHvxme9jJB2+5RJOvEDUiqWPvXYbVAHvVsgWivc7uTW76yjOd9LPBDRT7awgQsDh7+6zosLHgMuelClgPfxRJEL7fRqzU7y7iPJN7RWNLI47fqKRodQYOkOVWvoW2c8ztYTL5Bkua+aP9EEXSEGuso/aefSe9D/jSHATdj+Yo9tT5Q57GfrscO0fHXYLNLNMrANLIFhUjbS/xD3PKzZdDD493N9bhRksHPkX+6LF+9i3KslBWc7I57hPzH+8R4Wp8bIcs/dCN60UFY0dteiigdQ+GHzb0O/BKru/HRplVYhtYT+A5skMlgEX4acJ6c1jux4YWFcI/OvTf5ZQ/3b+B/jAEO0jX9MGn8fDyDlSesVBfZ1M5wWR0Wm17jdOgwbGD6zgWOHwfcjg0T9Jb3YApP6DpIMqYtDBNZL9vIc34Kyw+ctZHHv63zvV0S7Tk1WoDD5Xf4uUHfw57mMgMbAvmktt8kyXRqkd/5UPtmA2fLehfCfJ3PUwoGDMHCpQHL1HAXOue6yxP/JeniZbI89bLM7ekW60Tic4tImenqhqfrN33F4mJsHpxiWeLHaf0wuIBLsToj9B1vFjluMTaH5rRIGhWa4Nb7GVOxkoP5Tga9qd8KPsYyciOmAG6R5V2ha/uSayQbwjWSL6cU2DcHG6d7p+7XGueEN6mBzSrwuRcDb/Tq5tarI7+xW3RM7LhDLqPe7PyM9W57g5TE+Vkj/vXOMQulsM20nUAphHp14SPJzU8Za+zbsdFbS/QbQ8jPFt8ird4WFpGruw8X+ir5J6vIzz0cKWnVIILPwurfVxcgSsAAXYd6bNTZUn2vT5SFUOUrLjCwrkCw4XBZ9/CMgBrgH9gYYI8VkiTPk3syezHcpQa+RD1CnXqYbvpfa91/2k73NwvFewNpPcyyosTvSy5BEsjy2CZ8/gAsbn52kf3jFYJ8XjcpDPa+N9K/Z5E/52axhjdIlnApNj5g6ib4Qs0FfA4iaVdsWsEe5JcJP0b+0xM9PpAD+i65QSQrRM7Pk8vozlN4c7pr+N8s8H2vqXFPJ//RRd1lkZuK9LqNLrR5oHrf7YtEBb0Fb9Z7lfuNYha/pcA1DPurdB5vY6XtK7NE/OAETYgs77VqoaHb6oUNOD8Ke4zO7uTHzomcuAmSFCv1CnM/Huo0bugKD6Ryk8puDGrJPa2lFpvsaXSRY6/DZj9DMqVBpGiMeoP1TmJ4Ah6viFPoUaa449eTRmF1GPGDJRzN5g/XWycJM1lyIjjI2+mGLlXLH62WH3AvVpX4fie63m35AcNc6LIm0rotRaJxnvjrdHzoiRqjngk6vk6nOrLo7W1Y3Tvoe0pOfN+1byWLNZy2BzavkFadJbLPKaD3kd6skuV7OOohfiLJsopcBrdPxhvBQRR/dNA+ug4tzpiEqtemDVz77m69lyN8D1pP1FUK4nfk91eX6DxLInUKoR8Wj95BjeBdOXtzRei4gK1er2ZtDzf7aFpXKR6Bxdbjrtvr0qxhG4UC47zJSknABt30fnLAN6bALyZ+sJR1ZbT4nRalqjlfTuHnVAWsjsgaHKIGd3OuIj/2PBWLZxebfCrLg6mfKHCtX5B/0uIs+6Lo+rSFFkd273w3ltjKJ+J3ABrdTQ/Rof2weHtvd9xJWIVhZ3TQzlE0yeMpRcASKSuESs+PH7r3gPGyhIH0T8rJvZvOWSeyoxx3j2vp+DlDU7Smk1n8FsmifeX49XD7zsYKvkKUo1snvMETo/ULyQ/9JnQh4vvkUh02mPo8t38O9uQR/yCDzloV6McLHE/rJ7MndBGpU+1IPApLxXvSj8MqGpe46ERnxnlqxHsk0ndti9+CZV9vwIrbAt7CBnDM1fpWZGuWhs3FMnIlBQld2OJfLofVk/6nWIXiXKwMmS2E9AldzOL3FnFDVSHYnJTTouPmYaHLoIPrqdwUgwnJ4m+yZo/T1mvc+y5YsdS0Atp3d5E+ZG1Xp9uRUC78D+KTED5JhPtcAAAAAElFTkSuQmCC"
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
'.signer{min-width:0}.signature-mark{width:84%;height:4.1cqw;margin:0 auto;display:flex;align-items:center;justify-content:center}.signature-mark img{display:block;width:auto;height:100%;max-width:100%;object-fit:contain}.signer-line{position:relative;z-index:1;width:84%;height:1px;margin:0 auto .55cqw;border-bottom:1px solid #6d3a91}',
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
'<section class="signatures" aria-label="Certificate authorisation"><div class="signer"><div class="signature-mark founder-mark"><img src="__FOUNDER_SIGNATURE__" alt="Founder signature"></div><div class="signer-line"></div><strong>Jeremiah Chuks Godspower</strong><span>Founder &amp; Chief Executive</span></div><div class="signer"><div class="signature-mark dcds-mark"><img src="__INSTRUCTOR_SIGNATURE__" alt="Course instructor signature"></div><div class="signer-line"></div><strong>Course Instructor</strong><span>DCDS Academy</span></div></section>',
'<aside class="academy-ribbon" aria-label="DCDS Academy"><div class="academy-inner"><div class="academy-cap"><svg viewBox="0 0 150 120" role="img" aria-label="Graduation cap" fill="none"><path d="M5 35 75 4l70 31-70 31L5 35Z" fill="#fff"/><path d="M35 53v34c25 17 55 17 80 0V53L75 72 35 53Z" fill="#fff"/><path d="M143 39v43" stroke="#fff" stroke-width="5" stroke-linecap="round"/><circle cx="143" cy="87" r="7" fill="#fff"/></svg></div><div class="academy-name">DCDS</div><div class="academy-label">ACADEMY</div><div class="academy-stars">★ ★ ★</div></div></aside>',
'<footer class="footer-strip"><div class="qr-cell"><div class="qr-frame"><div id="certificateQr" role="img" aria-label="Unique certificate verification QR code"></div></div><div class="qr-copy"><strong>Verify Certificate</strong><span>Scan the QR code or visit our portal to confirm.</span><a href="__VERIFY_URL__" target="_blank" rel="noopener">Open verification portal</a></div></div>',
'<div class="meta-cell"><div class="meta-icon" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><rect x="3" y="6" width="26" height="22" rx="3" stroke="currentColor" stroke-width="2"/><path d="M10 3v6M22 3v6M3 12h26" stroke="currentColor" stroke-width="2"/><path d="M9 17h4v4H9zM18 17h4v4h-4z" fill="currentColor"/></svg></div><div class="meta-text"><label>Certificate No.</label><strong>__NUMBER__</strong></div></div>',
'<div class="meta-cell"><div class="meta-icon" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><circle cx="16" cy="16" r="13" stroke="currentColor" stroke-width="2.5"/><path d="M16 8v9l6 4" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg></div><div class="meta-text"><label>Date Issued</label><strong>__DATE__</strong></div></div>',
'<div class="meta-cell"><div class="meta-icon" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none"><circle cx="16" cy="16" r="13" stroke="currentColor" stroke-width="2.5"/><path d="M16 8v9l6 4" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg></div><div class="meta-text"><label>Training Duration</label><strong>40 Hours</strong></div></div></footer>',
'<div class="qr-error" id="qrError" hidden></div></main></div>',
'<script>(function(){var url=__VERIFY_JSON__,qrScriptUrl=__QR_SCRIPT_JSON__;var button=document.getElementById("printCertificate"),qrHost=document.getElementById("certificateQr"),error=document.getElementById("qrError"),ready=false,libraryPromise=null;function fail(message){ready=false;button.disabled=false;button.textContent="Retry QR code";error.hidden=false;error.textContent=message;}function loadLibrary(){if(typeof window.QRCode==="function")return Promise.resolve();if(!libraryPromise){libraryPromise=new Promise(function(resolve,reject){var script=document.createElement("script");script.src=qrScriptUrl;script.async=true;script.onload=function(){if(typeof window.QRCode==="function")resolve();else{libraryPromise=null;reject(new Error("QR generator did not initialise."));}};script.onerror=function(){script.remove();libraryPromise=null;reject(new Error("The local QR generator could not be loaded."));};document.head.appendChild(script);});}return libraryPromise;}function makeQrSvg(matrix){var ns="http://www.w3.org/2000/svg",count=matrix.getModuleCount(),parts=[],svg=document.createElementNS(ns,"svg");for(var y=0;y<count;y++)for(var x=0;x<count;x++)if(matrix.isDark(y,x))parts.push("M"+x+" "+y+"h1v1h-1z");svg.setAttribute("viewBox","0 0 "+count+" "+count);svg.setAttribute("role","img");svg.setAttribute("aria-label","Unique certificate verification QR code");svg.setAttribute("shape-rendering","crispEdges");var bg=document.createElementNS(ns,"rect");bg.setAttribute("width",String(count));bg.setAttribute("height",String(count));bg.setAttribute("fill","#fff");var path=document.createElementNS(ns,"path");path.setAttribute("d",parts.join(""));path.setAttribute("fill","#32104f");svg.appendChild(bg);svg.appendChild(path);return new XMLSerializer().serializeToString(svg);}async function prepare(){ready=false;button.disabled=true;button.textContent="Preparing verification code…";error.hidden=true;qrHost.innerHTML="";try{await loadLibrary();var canvasPrototype=window.HTMLCanvasElement&&window.HTMLCanvasElement.prototype,nativeToDataURL=canvasPrototype&&canvasPrototype.toDataURL,qrInstance;try{if(canvasPrototype&&nativeToDataURL)canvasPrototype.toDataURL=function(){return "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+nJpwAAAAASUVORK5CYII=";};qrInstance=new window.QRCode(qrHost,{text:url,width:240,height:240,colorDark:"#32104f",colorLight:"#ffffff",correctLevel:window.QRCode.CorrectLevel.H});}finally{if(canvasPrototype&&nativeToDataURL)canvasPrototype.toDataURL=nativeToDataURL;}if(!qrInstance||!qrInstance._oQRCode)throw new Error("QR matrix could not be created.");qrHost.innerHTML=makeQrSvg(qrInstance._oQRCode);await new Promise(function(resolve){window.setTimeout(resolve,40);});if(!qrHost.querySelector("svg"))throw new Error("The verification QR code is not ready.");ready=true;button.disabled=false;button.textContent="Print / Save as PDF";}catch(err){console.error("DCDS QR generation failed:",err);fail("The verification QR code could not be prepared. Refresh the certificate and try again.");}}window.addEventListener("load",prepare,{once:true});button.addEventListener("click",async function(){if(!ready){prepare();return;}button.disabled=true;button.textContent="Opening print options…";try{if(document.fonts&&document.fonts.ready)await document.fonts.ready;window.print();}finally{button.disabled=false;button.textContent="Print / Save as PDF";}});})();<\/script>','</body></html>'
    ].join("");
    html = html
      .replace("__STUDENT__", data.student)
      .replace("__COURSE__", data.course)
      .replace("__NUMBER__", data.number)
      .replace("__DATE__", data.date)
      .replace("__STATUS__", data.status)
      .replace("__VERIFY_URL__", data.verifyUrl)
      .replace("__VERIFY_JSON__", data.verifyJson)
      .replace("__QR_SCRIPT_JSON__", data.qrScriptJson)
      .replace("__FOUNDER_SIGNATURE__", data.founderSignature)
      .replace("__INSTRUCTOR_SIGNATURE__", data.instructorSignature);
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
    var hiddenToolbar = '<style>html,body{width:100%!important;height:100%!important;min-height:100%!important;margin:0!important;padding:0!important}body{display:flex!important;justify-content:center!important;align-items:center!important;overflow:auto!important}.toolbar{display:none!important}.stage{width:min(1536px,calc(100vw - 16px),calc((100vh - 16px)*1.5))!important;max-width:none!important;margin:0 auto!important}.certificate{width:100%!important;height:auto!important;aspect-ratio:3/2!important}</style>';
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
      var certificate=child.querySelector(".certificate");
      if(!certificate) throw new Error("The certificate artwork could not be found.");
      var clone=certificate.cloneNode(true);
      var sourceQr=child.getElementById("certificateQr");
      var clonedQr=clone.querySelector("#certificateQr");
      var qrSvg=sourceQr&&sourceQr.querySelector("svg");
      if(!qrSvg) throw new Error("The scannable verification QR code is not ready.");
      clonedQr.replaceChildren(qrSvg.cloneNode(true));
      var styleText=Array.from(child.querySelectorAll("style")).map(function(node){return node.textContent||"";}).join("\n");
      var exportOverrides=".certificate{width:1536px!important;height:1024px!important;aspect-ratio:auto!important;max-width:none!important}.qr-frame svg{display:block;width:100%;height:100%;object-fit:contain}.signature-mark img{display:block;width:auto;height:100%;max-width:100%;object-fit:contain}.qr-error{display:none!important}";
      var serialized=new XMLSerializer().serializeToString(clone);
      return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xhtml="http://www.w3.org/1999/xhtml" width="1536" height="1024" viewBox="0 0 1536 1024"><foreignObject x="0" y="0" width="1536" height="1024"><div xmlns="http://www.w3.org/1999/xhtml" style="width:1536px;height:1024px;overflow:hidden"><style><![CDATA['+styleText+"\n"+exportOverrides+']]></style>'+serialized+'</div></foreignObject></svg>';
    }

    function svgToCanvas(svgText) {
      return new Promise(function(resolve,reject){
        var blob=new Blob([svgText],{type:"image/svg+xml;charset=utf-8"});
        var objectUrl=URL.createObjectURL(blob);
        var image=new Image();
        image.onload=function(){
          var canvas=document.createElement("canvas");
          canvas.width=3072;canvas.height=2048;
          var context=canvas.getContext("2d");
          if(!context){URL.revokeObjectURL(objectUrl);reject(new Error("Image export is not available in this browser."));return;}
          context.fillStyle="#ffffff";context.fillRect(0,0,canvas.width,canvas.height);
          try{context.drawImage(image,0,0,canvas.width,canvas.height);}catch(drawError){URL.revokeObjectURL(objectUrl);reject(drawError);return;}
          URL.revokeObjectURL(objectUrl);
          resolve(canvas);
        };
        image.onerror=function(){URL.revokeObjectURL(objectUrl);reject(new Error("This browser could not render the self-contained certificate artwork."));};
        image.src=objectUrl;
      });
    }

    function canvasToBlob(canvas,mime,quality){
      return new Promise(function(resolve,reject){
        if(!canvas||typeof canvas.toBlob!=="function"){reject(new Error("This browser does not support direct image downloads."));return;}
        try{
          canvas.toBlob(function(blob){if(blob)resolve(blob);else reject(new Error("The browser could not encode this certificate image."));},mime,quality);
        }catch(error){reject(error);}
      });
    }

    function pdfFromJpegBytes(jpegBytes,width,height){
      var jpeg=jpegBytes instanceof Uint8Array?jpegBytes:new Uint8Array(jpegBytes);
      var encoder=new TextEncoder(),chunks=[],length=0;
      function pushBytes(bytes){chunks.push(bytes);length+=bytes.length;}
      function pushText(value){pushBytes(encoder.encode(value));}
      var offsets=[0];
      pushText("%PDF-1.4\n%DCDS\n");
      function startObject(number){offsets[number]=length;pushText(number+" 0 obj\n");}
      function endObject(){pushText("\nendobj\n");}
      startObject(1);pushText("<< /Type /Catalog /Pages 2 0 R >>");endObject();
      startObject(2);pushText("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");endObject();
      startObject(3);pushText("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 900 600] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>");endObject();
      startObject(4);pushText("<< /Type /XObject /Subtype /Image /Width "+width+" /Height "+height+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+jpeg.length+" >>\nstream\n");pushBytes(jpeg);pushText("\nendstream");endObject();
      var stream="q\n900 0 0 600 0 0 cm\n/Im0 Do\nQ";
      startObject(5);pushText("<< /Length "+encoder.encode(stream).length+" >>\nstream\n"+stream+"\nendstream");endObject();
      var xrefOffset=length;pushText("xref\n0 6\n0000000000 65535 f \n");
      for(var objectNumber=1;objectNumber<=5;objectNumber++)pushText(String(offsets[objectNumber]).padStart(10,"0")+" 00000 n \n");
      pushText("trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+xrefOffset+"\n%%EOF");
      return new Blob(chunks,{type:"application/pdf"});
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
            var jpegBlob = await canvasToBlob(canvas, "image/jpeg", 0.97);
            var jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
            saveBlob(pdfFromJpegBytes(jpegBytes, canvas.width, canvas.height), "pdf");
          } else {
            var mime = format === "jpg" ? "image/jpeg" : format === "webp" ? "image/webp" : "image/png";
            var extension = format === "jpg" ? "jpg" : format;
            var quality = format === "png" ? undefined : 0.96;
            saveBlob(await canvasToBlob(canvas, mime, quality), extension);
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