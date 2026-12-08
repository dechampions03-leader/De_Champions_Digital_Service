package __APP_PACKAGE__.callaudio;

import android.app.Activity;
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

/**
 * Native Android routing for DCDS live voice/video calls.
 *
 * A normal browser page cannot choose Android's communication speaker route.
 * This plugin is registered only in the Capacitor Android application.
 */
@CapacitorPlugin(name = "CallAudioRouter")
public class CallAudioRouterPlugin extends Plugin {
    private Integer originalAudioMode = null;
    private Boolean originalLegacySpeakerphone = null;
    private AudioDeviceInfo originalCommunicationDevice = null;
    private Integer originalVolumeControlStream = null;
    private boolean originalStateCaptured = false;

    private AudioManager audioManager() {
        return (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
    }

    private void captureOriginalState(AudioManager manager) {
        if (originalStateCaptured || manager == null) {
            return;
        }
        originalAudioMode = manager.getMode();
        Activity activity = getActivity();
        if (activity != null) {
            originalVolumeControlStream = activity.getVolumeControlStream();
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            originalCommunicationDevice = manager.getCommunicationDevice();
        } else {
            originalLegacySpeakerphone = manager.isSpeakerphoneOn();
        }
        originalStateCaptured = true;
    }

    private AudioDeviceInfo findCommunicationDevice(AudioManager manager, int type) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return null;
        }
        List<AudioDeviceInfo> devices = manager.getAvailableCommunicationDevices();
        for (AudioDeviceInfo device : devices) {
            if (device != null && device.isSink() && device.getType() == type) {
                return device;
            }
        }
        return null;
    }

    private boolean isStillAvailable(AudioManager manager, AudioDeviceInfo expected) {
        if (expected == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return false;
        }
        for (AudioDeviceInfo device : manager.getAvailableCommunicationDevices()) {
            if (device != null && device.getId() == expected.getId()) {
                return true;
            }
        }
        return false;
    }

    private JSObject state(AudioManager manager) {
        JSObject result = new JSObject();
        boolean speakerphoneEnabled = false;
        boolean speakerphoneAvailable = false;
        String route = "system default";

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AudioDeviceInfo active = manager.getCommunicationDevice();
            speakerphoneEnabled = active != null
                && active.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER;
            speakerphoneAvailable = findCommunicationDevice(
                manager, AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
            ) != null;
            if (active != null) {
                CharSequence name = active.getProductName();
                route = name == null ? "communication device" : name.toString();
            }
        } else {
            speakerphoneEnabled = manager.isSpeakerphoneOn();
            speakerphoneAvailable = true;
            route = speakerphoneEnabled ? "phone loudspeaker" : "normal call output";
        }

        result.put("speakerphoneEnabled", speakerphoneEnabled);
        result.put("speakerphoneAvailable", speakerphoneAvailable);
        result.put("route", route);
        result.put("platform", "android");
        return result;
    }

    @PluginMethod
    public void getState(PluginCall call) {
        AudioManager manager = audioManager();
        if (manager == null) {
            call.unavailable("Android call audio routing is unavailable on this device.");
            return;
        }
        call.resolve(state(manager));
    }

    @PluginMethod
    public void setSpeakerphone(PluginCall call) {
        Boolean enabled = call.getBoolean("enabled");
        if (enabled == null) {
            call.reject("Choose whether the phone loudspeaker should be on or off.");
            return;
        }

        AudioManager manager = audioManager();
        if (manager == null) {
            call.unavailable("Android call audio routing is unavailable on this device.");
            return;
        }

        try {
            captureOriginalState(manager);
            manager.setMode(AudioManager.MODE_IN_COMMUNICATION);
            Activity activity = getActivity();
            if (activity != null) {
                // Route the device's physical volume keys to the active call stream
                // while DCDS is using Android's communication audio mode.
                activity.setVolumeControlStream(AudioManager.STREAM_VOICE_CALL);
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                AudioDeviceInfo target;
                if (enabled) {
                    target = findCommunicationDevice(
                        manager, AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                    );
                    if (target == null) {
                        call.reject("This Android device did not expose its built-in loudspeaker for calls.");
                        return;
                    }
                } else if (isStillAvailable(manager, originalCommunicationDevice)) {
                    target = originalCommunicationDevice;
                } else {
                    target = findCommunicationDevice(
                        manager, AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
                    );
                }

                boolean accepted;
                if (target != null) {
                    accepted = manager.setCommunicationDevice(target);
                } else {
                    manager.clearCommunicationDevice();
                    accepted = true;
                }
                if (!accepted) {
                    call.reject("Android rejected the requested call audio route. Check connected audio devices and try again.");
                    return;
                }
            } else {
                // Compatibility path for Android 7 through Android 11.
                manager.setSpeakerphoneOn(enabled);
            }

            JSObject result = state(manager);
            if (enabled && !Boolean.TRUE.equals(result.getBool("speakerphoneEnabled"))) {
                call.reject("Android did not confirm loudspeaker mode. The current audio route was left unchanged.");
                return;
            }
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Android could not change the call audio route: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void reset(PluginCall call) {
        try {
            restoreOriginalRoute();
            JSObject result = new JSObject();
            result.put("success", true);
            result.put("speakerphoneEnabled", false);
            result.put("platform", "android");
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Android could not restore the normal call audio route: " + error.getMessage(), error);
        }
    }

    private void restoreOriginalRoute() {
        AudioManager manager = audioManager();
        if (manager == null || !originalStateCaptured) {
            return;
        }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                if (isStillAvailable(manager, originalCommunicationDevice)) {
                    manager.setCommunicationDevice(originalCommunicationDevice);
                } else {
                    manager.clearCommunicationDevice();
                }
            } else if (originalLegacySpeakerphone != null) {
                manager.setSpeakerphoneOn(originalLegacySpeakerphone);
            }
        } finally {
            Activity activity = getActivity();
            if (activity != null && originalVolumeControlStream != null) {
                activity.setVolumeControlStream(originalVolumeControlStream);
            }
            if (originalAudioMode != null) {
                manager.setMode(originalAudioMode);
            }
            originalAudioMode = null;
            originalLegacySpeakerphone = null;
            originalCommunicationDevice = null;
            originalVolumeControlStream = null;
            originalStateCaptured = false;
        }
    }

    @Override
    protected void handleOnDestroy() {
        restoreOriginalRoute();
        super.handleOnDestroy();
    }
}
