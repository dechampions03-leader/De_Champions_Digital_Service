import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const mobileDirectory = path.resolve(scriptDirectory, "..");
const androidDirectory = path.join(mobileDirectory, "android");
const sourcePluginPath = path.join(mobileDirectory, "android-plugins", "CallAudioRouterPlugin.java");
const javaDirectory = path.join(androidDirectory, "app", "src", "main", "java", "com", "dechampions", "dcds");
const pluginPath = path.join(javaDirectory, "CallAudioRouterPlugin.java");
const activityPath = path.join(javaDirectory, "MainActivity.java");
const manifestPath = path.join(androidDirectory, "app", "src", "main", "AndroidManifest.xml");

for (const file of [activityPath, manifestPath, sourcePluginPath]) {
  try { await access(file); }
  catch { throw new Error("Required file is missing: " + path.relative(mobileDirectory, file) + ". Generate the Android project with npx cap add android first."); }
}

await mkdir(javaDirectory, { recursive: true });
const pluginSource = await readFile(sourcePluginPath, "utf8");
if (!pluginSource.includes('@CapacitorPlugin(name = "CallAudioRouter")')) {
  throw new Error("The DCDS native call audio plugin source is missing its Capacitor registration annotation.");
}
await writeFile(pluginPath, pluginSource, "utf8");

let activity = await readFile(activityPath, "utf8");
if (!activity.includes("package com.dechampions.dcds;")) {
  throw new Error("Generated MainActivity package does not match com.dechampions.dcds.");
}
if (!activity.includes("import com.dechampions.dcds.CallAudioRouterPlugin;")) {
  activity = activity.replace(
    "package com.dechampions.dcds;",
    "package com.dechampions.dcds;\n\nimport com.dechampions.dcds.CallAudioRouterPlugin;"
  );
}
if (!activity.includes("import android.os.Bundle;")) {
  activity = activity.replace(
    "import com.getcapacitor.BridgeActivity;",
    "import android.os.Bundle;\nimport com.getcapacitor.BridgeActivity;"
  );
}
if (!activity.includes("registerPlugin(CallAudioRouterPlugin.class)")) {
  const onCreate = /(public\s+void\s+onCreate\s*\(\s*Bundle\s+savedInstanceState\s*\)\s*\{)/;
  if (onCreate.test(activity)) {
    activity = activity.replace(onCreate, "$1\n        registerPlugin(CallAudioRouterPlugin.class);");
  } else {
    const mainClass = /(public\s+class\s+MainActivity\s+extends\s+BridgeActivity\s*\{)/;
    if (!mainClass.test(activity)) {
      throw new Error("Could not find the generated MainActivity class to register CallAudioRouterPlugin.");
    }
    activity = activity.replace(
      mainClass,
      "$1\n    @Override\n    public void onCreate(Bundle savedInstanceState) {\n        registerPlugin(CallAudioRouterPlugin.class);\n        super.onCreate(savedInstanceState);\n    }"
    );
  }
}
if (!activity.includes("registerPlugin(CallAudioRouterPlugin.class)")) {
  throw new Error("Could not register CallAudioRouterPlugin in generated MainActivity.java.");
}
await writeFile(activityPath, activity, "utf8");

let manifest = await readFile(manifestPath, "utf8");
const permission = '<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />';
if (!manifest.includes(permission)) {
  manifest = manifest.replace(/<application(?=[\s>])/, permission + "\n    <application");
}
if (!manifest.includes(permission)) {
  throw new Error("Could not add MODIFY_AUDIO_SETTINGS permission to AndroidManifest.xml.");
}
await writeFile(manifestPath, manifest, "utf8");

console.log("Installed and registered the DCDS native Android CallAudioRouter plugin.");
console.log("AndroidManifest includes MODIFY_AUDIO_SETTINGS.");
