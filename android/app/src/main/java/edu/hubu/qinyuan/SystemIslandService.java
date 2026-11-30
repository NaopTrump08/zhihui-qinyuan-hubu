package edu.hubu.qinyuan;

import android.app.Notification;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/**
 * 课前/课中实时提醒的前台服务。
 * 只挂系统常驻通知（倒计时、Android 16 推广型 Ongoing、厂商焦点通知），
 * 不创建 TYPE_APPLICATION_OVERLAY 悬浮窗。
 */
public class SystemIslandService extends Service {
    public static final String ACTION_SHOW = "edu.hubu.qinyuan.ISLAND_SHOW";
    public static final String ACTION_DISMISS = "edu.hubu.qinyuan.ISLAND_DISMISS";

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_DISMISS.equals(intent.getAction())) {
            stopForegroundCompat();
            stopSelf();
            return START_NOT_STICKY;
        }

        String title = "智慧琴园课程提醒";
        String subtitle = "";
        String badge = "课前提醒";
        boolean ongoing = false;
        long targetEpochMs = 0L;
        if (intent != null) {
            title = safeStr(intent.getStringExtra("title"), title);
            subtitle = safeStr(intent.getStringExtra("subtitle"), "");
            badge = safeStr(intent.getStringExtra("badge"), badge);
            ongoing = intent.getBooleanExtra("isOngoing", false);
            targetEpochMs = intent.getLongExtra("targetEpochMs", 0L);
        }

        Notification notification = IslandReminderPlugin.buildIslandNotification(
            this,
            title,
            subtitle,
            badge,
            ongoing,
            targetEpochMs
        );

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    IslandReminderPlugin.ISLAND_NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                );
            } else {
                startForeground(IslandReminderPlugin.ISLAND_NOTIFICATION_ID, notification);
            }
        } catch (Throwable ignored) {
            IslandReminderPlugin.dispatchNotificationOnly(
                this,
                title,
                subtitle,
                badge,
                ongoing,
                targetEpochMs
            );
            stopSelf();
        }

        return START_NOT_STICKY;
    }

    private void stopForegroundCompat() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
    }

    private static String safeStr(String value, String fallback) {
        return value != null ? value : fallback;
    }
}
