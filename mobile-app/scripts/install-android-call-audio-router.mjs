import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const mobileDirectory = path.resolve(scriptDirectory, "..");
const androidDirectory = path.join(mobileDirectory, "android");
const config = JSON.parse(
  await readFile(path.join(mobileDirectory, "capacitor.config.json"), "utf8")
);

const appId = String(config.appId || "");
assert.match(appId, /^[a-zA-Z][a-zA-Z0-9]*(\.[a-zA-Z][a-zA-Z0-9]*)+$/, "Invalid Capacitor application ID");

async function findFiles(directory, filename, matches = []) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return matches;
  }
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await findFiles(fullPath, filename, matches);
    } else if (entry.isFile() && entry.name === filename) {
      matches.push(fullPath);
    }
  }
  return matches;
}

const mainActivities = await findFiles(androidDirectory, "MainActivity.java");
assert.equal(mainActivities.length, 1, "Expected exactly one generated Android MainActivity.java");

const mainActivityPath = mainActivities[0];
const appPackage = appId;
const pluginPackage = appPackage + ".callaudio";
const pluginSource = await readFile(
  path.join(mobileDirectory, "native-plugins", "android", "CallAudioRouterPlugin.java"),
  "utf8"
);
const generatedPluginSource = pluginSource.replace(
  "package __APP_PACKAGE__.callaudio;",
  "package " + pluginPackage + ";"
);
assert.ok(!generatedPluginSource.includes("__APP_PACKAGE__"), "Android plugin package placeholder was not replaced");

const pluginDirectory = path.join(androidDirectory, "app", "src", "main", "java", ...pluginPackage.split("."));
await mkdir(pluginDirectory, { recursive: true });
await writeFile(
  path.join(pluginDirectory, "CallAudioRouterPlugin.java"),
  generatedPluginSource,
  "utf8"
);

let mainActivity = await readFile(mainActivityPath, "utf8");
const requiredImports = [
  "import android.os.Bundle;",
  "import " + pluginPackage + ".CallAudioRouterPlugin;"
];
const missingImports = requiredImports.filter(line => !mainActivity.includes(line));
if (missingImports.length) {
  const packageEnd = mainActivity.indexOf(";");
  assert.ok(packageEnd >= 0, "MainActivity.java is missing its package declaration");
  mainActivity = mainActivity.slice(0, packageEnd + 1)
    + "\\n\\n" + missingImports.join("\\n") + mainActivity.slice(packageEnd + 1);
}

if (!mainActivity.includes("registerPlugin(CallAudioRouterPlugin.class);")) {
  const superOnCreate = "super.onCreate(savedInstanceState);";
  if (mainActivity.includes(superOnCreate)) {
    mainActivity = mainActivity.replace(
      superOnCreate,
      "registerPlugin(CallAudioRouterPlugin.class);\\n        " + superOnCreate
    );
  } else {
    const classDeclaration = /public\\s+class\\s+MainActivity\\s+extends\\s+BridgeActivity\\s*\\{/;
    assert.ok(classDeclaration.test(mainActivity), "MainActivity.java does not extend Capacitor BridgeActivity");
    mainActivity = mainActivity.replace(
      classDeclaration,
      match => match + "\\n    @Override\\n    public void onCreate(Bundle savedInstanceState) {\\n"
        + "        registerPlugin(CallAudioRouterPlugin.class);\\n"
        + "        super.onCreate(savedInstanceState);\\n"
        + "    }\\n"
    );
  }
}
await writeFile(mainActivityPath, mainActivity, "utf8");

const manifestPath = path.join(androidDirectory, "app", "src", "main", "AndroidManifest.xml");
let manifest = await readFile(manifestPath, "utf8");
const requiredPermissions = [
  "android.permission.MODIFY_AUDIO_SETTINGS",
  "android.permission.RECORD_AUDIO"
];
for (const permission of requiredPermissions) {
  const permissionElement = '<uses-permission android:name="' + permission + '" />';
  if (!manifest.includes(permission)) {
    const applicationStart = manifest.indexOf("<application");
    assert.ok(applicationStart >= 0, "AndroidManifest.xml is missing its application element");
    manifest = manifest.slice(0, applicationStart) + "    " + permissionElement + "\n    " + manifest.slice(applicationStart);
  }
}
await writeFile(manifestPath, manifest, "utf8");

console.log("Installed the DCDS CallAudioRouter native plugin.");
console.log("Registered Android package: " + pluginPackage);
console.log("Updated: " + path.relative(androidDirectory, mainActivityPath));
