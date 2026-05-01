package com.betterbf.app;

import android.Manifest;
import android.content.SharedPreferences;
import android.os.Build;

import androidx.core.app.NotificationManagerCompat;
import androidx.work.Data;
import androidx.work.ExistingWorkPolicy;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONObject;

import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.TimeUnit;

@CapacitorPlugin(
        name = "BetterBfNotifications",
        permissions = @Permission(
                strings = { Manifest.permission.POST_NOTIFICATIONS },
                alias = BetterBfNotificationsPlugin.DISPLAY_PERMISSION))
public class BetterBfNotificationsPlugin extends Plugin {
    static final String DISPLAY_PERMISSION = "display";

    @Override
    public void load() {
        BetterBfNotificationConfig.ensureChannel(getContext());
    }

    @PluginMethod
    public void sync(PluginCall call) {
        JSArray notifications = call.getArray("notifications");
        if (notifications == null) {
            call.reject("notifications must be an array");
            return;
        }

        execute(() -> {
            try {
                int scheduled = syncWork(notifications);
                JSObject result = new JSObject();
                result.put("scheduled", scheduled);
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Failed to sync notifications", e);
            }
        });
    }

    @PluginMethod
    public void checkPermissions(PluginCall call) {
        resolvePermission(call);
    }

    @PluginMethod
    public void requestPermissions(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                || getPermissionState(DISPLAY_PERMISSION) == PermissionState.GRANTED) {
            resolvePermission(call);
            return;
        }

        requestPermissionForAlias(DISPLAY_PERMISSION, call, "permissionsCallback");
    }

    @PermissionCallback
    private void permissionsCallback(PluginCall call) {
        resolvePermission(call);
    }

    private int syncWork(JSArray notifications) throws Exception {
        WorkManager workManager = WorkManager.getInstance(getContext().getApplicationContext());
        SharedPreferences prefs = getContext().getSharedPreferences(
                BetterBfNotificationConfig.PREFS_NAME,
                android.content.Context.MODE_PRIVATE);
        Set<String> previousWorkNames = new HashSet<>(prefs.getStringSet(
                BetterBfNotificationConfig.PREF_WORK_NAMES,
                Collections.emptySet()));

        if (!BetterBfNotificationConfig.canPostNotifications(getContext())) {
            cancelWorkNames(workManager, previousWorkNames);
            saveWorkNames(prefs, Collections.emptySet());
            return 0;
        }

        long now = System.currentTimeMillis();
        int scheduled = 0;
        Set<String> nextWorkNames = new HashSet<>();
        for (int i = 0; i < notifications.length(); i++) {
            JSONObject notification = notifications.getJSONObject(i);
            int id = notification.optInt("id", 0);
            long at = notification.optLong("at", 0L);
            String title = notification.optString("title", "");
            String body = notification.optString("body", "");
            if (id <= 0 || at <= now || title.trim().isEmpty()) continue;

            String workName = BetterBfNotificationConfig.WORK_NAME_PREFIX + id;
            nextWorkNames.add(workName);

            long delayMs = at - now;
            Data data = new Data.Builder()
                    .putInt(BetterBfNotificationConfig.KEY_ID, id)
                    .putString(BetterBfNotificationConfig.KEY_TITLE, title)
                    .putString(BetterBfNotificationConfig.KEY_BODY, body)
                    .build();

            OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(BetterBfNotificationWorker.class)
                    .setInitialDelay(delayMs, TimeUnit.MILLISECONDS)
                    .setInputData(data)
                    .addTag(BetterBfNotificationConfig.WORK_TAG)
                    .build();

            workManager.enqueueUniqueWork(
                    workName,
                    ExistingWorkPolicy.REPLACE,
                    request);
            scheduled++;
        }

        previousWorkNames.removeAll(nextWorkNames);
        cancelWorkNames(workManager, previousWorkNames);
        saveWorkNames(prefs, nextWorkNames);

        return scheduled;
    }

    private void cancelWorkNames(WorkManager workManager, Set<String> workNames) {
        for (String workName : workNames) {
            workManager.cancelUniqueWork(workName);
        }
    }

    private void saveWorkNames(SharedPreferences prefs, Set<String> workNames) {
        prefs.edit()
                .putStringSet(BetterBfNotificationConfig.PREF_WORK_NAMES, new HashSet<>(workNames))
                .apply();
    }

    private void resolvePermission(PluginCall call) {
        JSObject result = new JSObject();
        result.put("display", getNotificationPermissionText());
        call.resolve(result);
    }

    private String getNotificationPermissionText() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            PermissionState permissionState = getPermissionState(DISPLAY_PERMISSION);
            if (permissionState != PermissionState.GRANTED) {
                return permissionState.toString();
            }
        }

        return NotificationManagerCompat.from(getContext()).areNotificationsEnabled()
                ? PermissionState.GRANTED.toString()
                : PermissionState.DENIED.toString();
    }
}
