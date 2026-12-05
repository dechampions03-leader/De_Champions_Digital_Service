import { cp, copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const mobileDirectory = path.resolve(scriptDirectory, "..");
const repositoryRoot = path.resolve(mobileDirectory, "..");
const outputDirectory = path.join(mobileDirectory, "www");

// This allowlist deliberately includes only public DCDS web pages and assets.
// Supabase functions, migrations, admin secrets, and repository configuration
// are never copied into the mobile application's web bundle.
const publicFiles = [
  "index.html",
  "app-shell.html",
  "dcds-celebration-calendar.css",
  "dcds-celebration-calendar.js",
  "ai-config/captcha-public-config.js",
  "student-dashboard.html",
  "student-community.html",
  "admin-community.html",
  "student-career-centre.html",
  "admin-career-centre.html",
  "creator-studio.html",
  "admin-creator-commerce.html",
  "student-skill-passport.html",
  "student-learning-hub.html",
  "airtime-data.html",
  "affiliate-dashboard.html",
  "founder.html",
  "student-career-centre.html",
  "admin-career-centre.html",
  "reality-lab.html",
  "admin-reality-lab.html",
  "admin-deyriva-learning-twin.html",
  "deyriva-learning-twin.html",
  "verify-certificate.html",
  "student-management.html",
  "admin-account-deletions.html",
  "privacy-policy.html",
  "delete-account.html",
  "admin-notifications.html",
  "admin-assessments.html",
  "assessments.html",
  "learn.html",
  "general-course.html",
  "ai-learning-assistant.html",
  "payment-return.html",
  "offline.html",
  "manifest-v4.webmanifest",
  "dcds-ai-knowledge-base.json",
  "sw.js"
];

await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });

for (const relativePath of publicFiles) {
  const sourcePath = path.join(repositoryRoot, relativePath);
  const destinationPath = path.join(outputDirectory, relativePath);
  await mkdir(path.dirname(destinationPath), { recursive: true });

  if (relativePath.endsWith(".html")) {
    let html = await readFile(sourcePath, "utf8");

    // Keep the website's PWA service worker unchanged, but prevent it from
    // registering inside the local Capacitor WebView (Android uses localhost).
    html = html.replaceAll(
      'location.protocol === "https:"',
      'location.protocol === "https:" && location.hostname !== "localhost"'
    );

    // Reuse the existing DCDS launch screen in index.html. It already animates
    // the icon, two-line brand name, tagline and footer before revealing the
    // homepage. Only extend its activation gate in the native bundle so a
    // Capacitor app receives the same intro as an installed standalone PWA.
    // No second splash layer is added and the public website source is untouched.
    if (relativePath === "index.html") {
      // Capacitor's JavaScript bridge belongs to the WebView's main page.
      // Avoid wrapping the native app in the website's iframe-based shell.
      const shellGuardPattern = /<script id="dcds-persistent-shell-guard">[\s\S]*?<\/script>/;
      if (!shellGuardPattern.test(html)) {
        throw new Error("index.html is missing the persistent-shell guard required for native routing.");
      }
      html = html.replace(shellGuardPattern, shellGuard => {
        const nativeGuard = shellGuard.replace(
          "if(window.top!==window.self)return;",
          "if(window.top!==window.self||window.__DCDS_NATIVE_APP__===true)return;"
        );
        if (nativeGuard === shellGuard) {
          throw new Error("Could not add the native bypass to the persistent-shell guard.");
        }
        return nativeGuard;
      });
      html = html.replace(
        '<script id="dcds-persistent-shell-guard">',
        '<script id="dcds-native-app-marker">window.__DCDS_NATIVE_APP__ = true;</script>\n<script id="dcds-persistent-shell-guard">'
      );

      const bootstrapPattern = /<script id="dcds-launch-bootstrap">[\s\S]*?<\/script>/;
      const bootstrapMarkup = `<script id="dcds-launch-bootstrap">
(() => {
  try {
    const standalone = window.matchMedia("(display-mode: standalone)").matches
      || window.navigator.standalone === true;
    const nativePlatform = window.__DCDS_NATIVE_APP__ === true
      || window.Capacitor?.isNativePlatform?.() === true
      || (location.hostname === "localhost" && location.protocol !== "https:");
    if (standalone || nativePlatform) {
      const sessionKey = "dcdsLaunchShownInAppSessionV1";
      let showLaunch = true;
      try {
        showLaunch = window.sessionStorage.getItem(sessionKey) !== "1";
        if (showLaunch) window.sessionStorage.setItem(sessionKey, "1");
      } catch (_) {
        // Keep the normal launch experience if WebView storage is unavailable.
        showLaunch = true;
      }

      if (showLaunch) {
        document.documentElement.classList.add("dcds-app-loading", "dcds-launch-active");
        window.__dcdsLaunchStartedAt = Date.now();
      }
    }
  } catch (_) {}
})();
</script>`;
      if (!bootstrapPattern.test(html)) {
        throw new Error("index.html is missing the existing DCDS launch bootstrap.");
      }
      html = html.replace(bootstrapPattern, bootstrapMarkup);
    }

    await writeFile(destinationPath, html, "utf8");
  } else {
    await copyFile(sourcePath, destinationPath);
  }
}

await cp(
  path.join(repositoryRoot, "assets"),
  path.join(outputDirectory, "assets"),
  { recursive: true }
);

console.log(`DCDS mobile web bundle prepared at: ${path.relative(repositoryRoot, outputDirectory)}`);
console.log(`Copied ${publicFiles.length} approved public files and the assets directory.`);
