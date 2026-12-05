import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const mobileDirectory = path.resolve(scriptDirectory, "..");
const androidDirectory = path.join(mobileDirectory, "android");
const javaDirectory = path.join(androidDirectory, "app", "src", "main", "java", "com", "dechampions", "dcds");
const pluginPath = path.join(javaDirectory, "CallAudioRouterPlugin.java");
const activityPath = path.join(javaDirectory, "MainActivity.java");
const manifestPath = path.join(androidDirectory, "app", "src", "main", "AndroidManifest.xml");

for (const file of [activityPath, manifestPath]) {
  try { await access(file); }
  catch { throw new Error("Android project is missing " + path.relative(mobileDirectory, file) + ". Run npx cap add android first."); }
}

await mkdir(javaDirectory, { recursive: true });
await writeFile(pluginPath, "package com.dechampions.dcds;\n\nimport android.content.Context;\nimport android.media.AudioDeviceInfo;\nimport android.media.AudioManager;\nimport android.os.Build;\n\nimport com.getcapacitor.JSObject;\nimport com.getcapacitor.Plugin;\nimport com.getcapacitor.PluginCall;\nimport com.getcapacitor.PluginMethod;\nimport com.getcapacitor.annotation.CapacitorPlugin;\n\nimport java.util.List;\n\n@CapacitorPlugin(name = \"CallAudioRouter\")\npublic class CallAudioRouterPlugin extends Plugin {\n    private AudioManager audioManager;\n    private boolean originalStateSaved = false;\n    private int originalMode = AudioManager.MODE_NORMAL;\n    private boolean originalSpeakerphone = false;\n    private AudioDeviceInfo originalCommunicationDevice = null;\n\n    private AudioManager audioManager() {\n        if (audioManager == null) {\n            audioManager = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);\n        }\n        return audioManager;\n    }\n\n    private void saveOriginalState(AudioManager manager) {\n        if (originalStateSaved) return;\n        originalMode = manager.getMode();\n        originalSpeakerphone = manager.isSpeakerphoneOn();\n        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {\n            originalCommunicationDevice = manager.getCommunicationDevice();\n        }\n        originalStateSaved = true;\n    }\n\n    private AudioDeviceInfo findCommunicationDevice(AudioManager manager, int type) {\n        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return null;\n        List<AudioDeviceInfo> devices = manager.getAvailableCommunicationDevices();\n        for (AudioDeviceInfo device : devices) {\n            if (device != null && device.isSink() && device.getType() == type) {\n                return device;\n            }\n        }\n        return null;\n    }\n\n    private JSObject state(AudioManager manager) {\n        JSObject result = new JSObject();\n        boolean speakerphone = false;\n        String route = \"System default\";\n        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {\n            AudioDeviceInfo current = manager.getCommunicationDevice();\n            if (current != null) {\n                speakerphone = current.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER;\n                route = current.getProductName() == null ? \"Phone audio\" : current.getProductName().toString();\n            } else {\n                route = \"System default\";\n            }\n        } else {\n            speakerphone = manager.isSpeakerphoneOn();\n            route = speakerphone ? \"Phone speaker\" : \"Normal call audio\";\n        }\n        result.put(\"speakerphoneEnabled\", speakerphone);\n        result.put(\"routeName\", route);\n        result.put(\"platform\", \"android\");\n        return result;\n    }\n\n    @PluginMethod\n    public void getState(PluginCall call) {\n        AudioManager manager = audioManager();\n        if (manager == null) {\n            call.reject(\"Android audio routing is not available on this device.\");\n            return;\n        }\n        call.resolve(state(manager));\n    }\n\n    @PluginMethod\n    public void setSpeakerphone(PluginCall call) {\n        Boolean enabled = call.getBoolean(\"enabled\");\n        if (enabled == null) {\n            call.reject(\"The enabled value must be true or false.\");\n            return;\n        }\n\n        AudioManager manager = audioManager();\n        if (manager == null) {\n            call.reject(\"Android audio routing is not available on this device.\");\n            return;\n        }\n\n        try {\n            saveOriginalState(manager);\n            manager.setMode(AudioManager.MODE_IN_COMMUNICATION);\n\n            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {\n                int targetType = enabled\n                    ? AudioDeviceInfo.TYPE_BUILTIN_SPEAKER\n                    : AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;\n                AudioDeviceInfo target = findCommunicationDevice(manager, targetType);\n\n                if (enabled && target == null) {\n                    call.reject(\"This Android device did not expose a built-in loudspeaker for call audio.\");\n                    return;\n                }\n\n                if (target != null) {\n                    boolean accepted = manager.setCommunicationDevice(target);\n                    if (!accepted) {\n                        call.reject(\"Android rejected the requested call audio route. Check connected audio devices and try again.\");\n                        return;\n                    }\n                } else {\n                    // Tablets and some speaker-only devices have no earpiece.\n                    // Clearing the communication route returns audio to Android's normal system route.\n                    manager.clearCommunicationDevice();\n                }\n            } else {\n                manager.setSpeakerphoneOn(enabled);\n                if (manager.isSpeakerphoneOn() != enabled) {\n                    call.reject(\"Android could not change the call speaker route on this device.\");\n                    return;\n                }\n            }\n\n            JSObject result = state(manager);\n            result.put(\"requestedSpeakerphone\", enabled);\n            call.resolve(result);\n        } catch (Exception error) {\n            call.reject(\"Could not change the Android call audio route: \" + error.getMessage(), error);\n        }\n    }\n\n    @PluginMethod\n    public void reset(PluginCall call) {\n        AudioManager manager = audioManager();\n        if (manager == null || !originalStateSaved) {\n            call.resolve(new JSObject().put(\"restored\", false));\n            return;\n        }\n\n        try {\n            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {\n                boolean restoredPreviousRoute = false;\n                if (originalCommunicationDevice != null) {\n                    for (AudioDeviceInfo available : manager.getAvailableCommunicationDevices()) {\n                        if (available.getId() == originalCommunicationDevice.getId()) {\n                            restoredPreviousRoute = manager.setCommunicationDevice(available);\n                            break;\n                        }\n                    }\n                }\n                if (!restoredPreviousRoute) {\n                    manager.clearCommunicationDevice();\n                }\n            } else {\n                manager.setSpeakerphoneOn(originalSpeakerphone);\n            }\n\n            manager.setMode(originalMode);\n            originalStateSaved = false;\n            originalCommunicationDevice = null;\n            JSObject result = new JSObject();\n            result.put(\"restored\", true);\n            call.resolve(result);\n        } catch (Exception error) {\n            call.reject(\"Could not restore the phone's previous audio route: \" + error.getMessage(), error);\n        }\n    }\n}\n", "utf8");

let activity = await readFile(activityPath, "utf8");
if (!activity.includes("import com.dechampions.dcds.CallAudioRouterPlugin;")) {
  activity = activity.replace(
    /(package\\s+com\\.dechampions\\.dcds\\s*;)/,
    "$1\\n\\nimport com.dechampions.dcds.CallAudioRouterPlugin;"
  );
}
if (!activity.includes("import android.os.Bundle;")) {
  activity = activity.replace(
    /import com\\.getcapacitor\\.BridgeActivity;/,
    "import android.os.Bundle;\\nimport com.getcapacitor.BridgeActivity;"
  );
}
if (!activity.includes("registerPlugin(CallAudioRouterPlugin.class)")) {
  if (/public\\s+void\\s+onCreate\\s*\\(/.test(activity)) {
    activity = activity.replace(
      /(public\\s+void\\s+onCreate\\s*\\(\\s*Bundle\\s+savedInstanceState\\s*\\)\\s*\\{)/,
      "$1\\n        registerPlugin(CallAudioRouterPlugin.class);"
    );
  } else {
    activity = activity.replace(
      /public\\s+class\\s+MainActivity\\s+extends\\s+BridgeActivity\\s*\\{\\s*\\}/,
      "public class MainActivity extends BridgeActivity {\\n    @Override\\n    public void onCreate(Bundle savedInstanceState) {\\n        registerPlugin(CallAudioRouterPlugin.class);\\n        super.onCreate(savedInstanceState);\\n    }\\n}"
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
  manifest = manifest.replace(/<application[\\s>]/, permission + "\\n    <application");
}
if (!manifest.includes(permission)) {
  throw new Error("Could not add MODIFY_AUDIO_SETTINGS permission to AndroidManifest.xml.");
}
await writeFile(manifestPath, manifest, "utf8");

console.log("Installed and registered the DCDS native Android CallAudioRouter plugin.");
console.log("AndroidManifest includes MODIFY_AUDIO_SETTINGS.");
