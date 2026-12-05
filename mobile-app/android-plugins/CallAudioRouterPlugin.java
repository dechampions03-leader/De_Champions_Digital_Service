package com.dechampions.dcds;

import android.content.Context;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.List;

@CapacitorPlugin(name = "CallAudioRouter")
public class CallAudioRouterPlugin extends Plugin {
    private AudioManager audioManager;
    private boolean originalStateSaved = false;
    private int originalMode = AudioManager.MODE_NORMAL;
    private boolean originalSpeakerphone = false;
    private AudioDeviceInfo originalCommunicationDevice = null;

    private AudioManager audioManager() {
        if (audioManager == null) {
            audioManager = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        }
        return audioManager;
    }

    private void saveOriginalState(AudioManager manager) {
        if (originalStateSaved) return;
        originalMode = manager.getMode();
        originalSpeakerphone = manager.isSpeakerphoneOn();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            originalCommunicationDevice = manager.getCommunicationDevice();
        }
        originalStateSaved = true;
    }

    private AudioDeviceInfo findCommunicationDevice(AudioManager manager, int type) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return null;
        List<AudioDeviceInfo> devices = manager.getAvailableCommunicationDevices();
        for (AudioDeviceInfo device : devices) {
            if (device != null && device.isSink() && device.getType() == type) {
                return device;
            }
        }
        return null;
    }

    private JSObject state(AudioManager manager) {
        JSObject result = new JSObject();
        boolean speakerphone = false;
        String route = "System default";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AudioDeviceInfo current = manager.getCommunicationDevice();
            if (current != null) {
                speakerphone = current.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER;
                route = current.getProductName() == null ? "Phone audio" : current.getProductName().toString();
            } else {
                route = "System default";
            }
        } else {
            speakerphone = manager.isSpeakerphoneOn();
            route = speakerphone ? "Phone speaker" : "Normal call audio";
        }
        result.put("speakerphoneEnabled", speakerphone);
        result.put("routeName", route);
        result.put("platform", "android");
        return result;
    }

    @PluginMethod
    public void getState(PluginCall call) {
        AudioManager manager = audioManager();
        if (manager == null) {
            call.reject("Android audio routing is not available on this device.");
            return;
        }
        call.resolve(state(manager));
    }

    @PluginMethod
    public void setSpeakerphone(PluginCall call) {
        Boolean enabled = call.getBoolean("enabled");
        if (enabled == null) {
            call.reject("The enabled value must be true or false.");
            return;
        }

        AudioManager manager = audioManager();
        if (manager == null) {
            call.reject("Android audio routing is not available on this device.");
            return;
        }

        try {
            saveOriginalState(manager);
            manager.setMode(AudioManager.MODE_IN_COMMUNICATION);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                int targetType = enabled
                    ? AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                    : AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;
                AudioDeviceInfo target = findCommunicationDevice(manager, targetType);

                if (enabled && target == null) {
                    call.reject("This Android device did not expose a built-in loudspeaker for call audio.");
                    return;
                }

                if (target != null) {
                    boolean accepted = manager.setCommunicationDevice(target);
                    if (!accepted) {
                        call.reject("Android rejected the requested call audio route. Check connected audio devices and try again.");
                        return;
                    }
                } else {
                    // Tablets and some speaker-only devices have no earpiece.
                    // Clearing the communication route returns audio to Android's normal system route.
                    manager.clearCommunicationDevice();
                }
            } else {
                manager.setSpeakerphoneOn(enabled);
                if (manager.isSpeakerphoneOn() != enabled) {
                    call.reject("Android could not change the call speaker route on this device.");
                    return;
                }
            }

            JSObject result = state(manager);
            result.put("requestedSpeakerphone", enabled);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Could not change the Android call audio route: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void reset(PluginCall call) {
        AudioManager manager = audioManager();
        if (manager == null || !originalStateSaved) {
            call.resolve(new JSObject().put("restored", false));
            return;
        }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                boolean restoredPreviousRoute = false;
                if (originalCommunicationDevice != null) {
                    for (AudioDeviceInfo available : manager.getAvailableCommunicationDevices()) {
                        if (available.getId() == originalCommunicationDevice.getId()) {
                            restoredPreviousRoute = manager.setCommunicationDevice(available);
                            break;
                        }
                    }
                }
                if (!restoredPreviousRoute) {
                    manager.clearCommunicationDevice();
                }
            } else {
                manager.setSpeakerphoneOn(originalSpeakerphone);
            }

            manager.setMode(originalMode);
            originalStateSaved = false;
            originalCommunicationDevice = null;
            JSObject result = new JSObject();
            result.put("restored", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Could not restore the phone's previous audio route: " + error.getMessage(), error);
        }
    }
}
