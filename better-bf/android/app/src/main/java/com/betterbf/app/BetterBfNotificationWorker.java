package com.betterbf.app;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

public class BetterBfNotificationWorker extends Worker {
    public BetterBfNotificationWorker(
            @NonNull Context context,
            @NonNull WorkerParameters workerParameters) {
        super(context, workerParameters);
    }

    @NonNull
    @Override
    @SuppressWarnings("MissingPermission")
    public Result doWork() {
        Context context = getApplicationContext();
        if (!BetterBfNotificationConfig.canPostNotifications(context)) {
            return Result.success();
        }

        int id = getInputData().getInt(BetterBfNotificationConfig.KEY_ID, 0);
        String title = getInputData().getString(BetterBfNotificationConfig.KEY_TITLE);
        String body = getInputData().getString(BetterBfNotificationConfig.KEY_BODY);
        if (id <= 0 || title == null || title.trim().isEmpty()) {
            return Result.success();
        }
        if (body == null) body = "";

        BetterBfNotificationConfig.ensureChannel(context);

        Notification notification = new NotificationCompat.Builder(
                context,
                BetterBfNotificationConfig.CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_notification)
                .setColor(BetterBfNotificationConfig.COLOR)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setContentIntent(openAppIntent(context, id))
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setAutoCancel(true)
                .build();

        NotificationManager manager =
                (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) {
            manager.notify(id, notification);
        }

        return Result.success();
    }

    private PendingIntent openAppIntent(Context context, int id) {
        Intent intent = new Intent(context, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP
                        | Intent.FLAG_ACTIVITY_NEW_TASK);

        return PendingIntent.getActivity(
                context,
                id,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
