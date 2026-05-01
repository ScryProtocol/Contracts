package com.betterbf.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

final class BetterBfNotificationConfig {
    static final String CHANNEL_ID = "better_bf_reminders";
    static final String CHANNEL_NAME = "Date reminders";
    static final String CHANNEL_DESCRIPTION = "Reminders for dates, prep, and weekly gestures.";

    static final String WORK_TAG = "better_bf_reminders";
    static final String WORK_NAME_PREFIX = "better_bf_notification_";

    static final String PREFS_NAME = "better_bf_notifications";
    static final String PREF_WORK_NAMES = "work_names";

    static final String KEY_ID = "id";
    static final String KEY_TITLE = "title";
    static final String KEY_BODY = "body";

    static final int COLOR = 0xFFE85D75;

    private BetterBfNotificationConfig() {}

    static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;

        NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;

        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                CHANNEL_NAME,
                NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription(CHANNEL_DESCRIPTION);
        manager.createNotificationChannel(channel);
    }

    static boolean canPostNotifications(Context context) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true;
        return ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
    }
}
