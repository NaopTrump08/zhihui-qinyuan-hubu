package edu.hubu.qinyuan;

import android.app.Notification;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.text.TextUtils;

/**
 * 灵动岛共存自动避让监听器（本地只读检测，不采集、不存储、不上传任何通知内容）。
 * 用于检测其他应用（音乐播放器、通话、小米超级岛/焦点通知、外卖、打车、导航、计时器、录音等）
 * 是否正在占用顶部灵动岛，一旦检测到立即通知 SystemIslandService 收起避让；
 * 待其他应用退出灵动岛后再自动恢复显示智慧琴园课程岛。
 */
public class IslandCoexistenceListener extends NotificationListenerService {
    private static volatile boolean otherAppIslandActive = false;
    private static volatile boolean listenerConnected = false;

    public static boolean isOtherAppIslandActive() {
        return listenerConnected && otherAppIslandActive;
    }

    public static boolean isListenerEnabled(Context ctx) {
        if (ctx == null) return false;
        try {
            String flat = Settings.Secure.getString(
                ctx.getContentResolver(),
                "enabled_notification_listeners"
            );
            if (TextUtils.isEmpty(flat)) return false;
            ComponentName cn = new ComponentName(ctx, IslandCoexistenceListener.class);
            String full = cn.flattenToString();
            String shortName = cn.flattenToShortString();
            return flat.contains(full) || flat.contains(shortName);
        } catch (Throwable ignored) {
            return false;
        }
    }

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        listenerConnected = true;
        reevaluateActiveNotifications();
    }

    @Override
    public void onListenerDisconnected() {
        super.onListenerDisconnected();
        listenerConnected = false;
        otherAppIslandActive = false;
        notifyServiceCoexistenceChanged();
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        super.onNotificationPosted(sbn);
        reevaluateActiveNotifications();
    }

    @Override
    public void onNotificationRemoved(StatusBarNotification sbn) {
        super.onNotificationRemoved(sbn);
        reevaluateActiveNotifications();
    }

    private void reevaluateActiveNotifications() {
        boolean detected = false;
        try {
            StatusBarNotification[] list = getActiveNotifications();
            String myPkg = getPackageName();
            if (list != null) {
                for (StatusBarNotification sbn : list) {
                    if (sbn == null) continue;
                    if (myPkg.equals(sbn.getPackageName())) continue;
                    Notification n = sbn.getNotification();
                    if (n == null) continue;
                    if (isIslandLikeNotification(n, sbn)) {
                        detected = true;
                        break;
                    }
                }
            }
        } catch (Throwable ignored) {}

        if (detected != otherAppIslandActive) {
            otherAppIslandActive = detected;
            notifyServiceCoexistenceChanged();
        }
    }

    private boolean isIslandLikeNotification(Notification n, StatusBarNotification sbn) {
        // 1. 媒体播放 / 通话 / 导航 / 计时器 / 闹钟等系统上岛类通知
        String cat = n.category;
        if (Notification.CATEGORY_CALL.equals(cat)
            || Notification.CATEGORY_TRANSPORT.equals(cat)
            || Notification.CATEGORY_NAVIGATION.equals(cat)
            || Notification.CATEGORY_STOPWATCH.equals(cat)
            || Notification.CATEGORY_ALARM.equals(cat)) {
            return true;
        }

        Bundle extras = n.extras;
        if (extras != null) {
            // 2. 携带 MediaSession（听歌软件、播客、有声书）
            if (extras.containsKey(Notification.EXTRA_MEDIA_SESSION)) {
                return true;
            }
            // 3. 小米澎湃 HyperOS 超级岛 / 焦点通知
            if (extras.containsKey("miui.focus.param")
                || extras.containsKey("miui.focus.param.custom")
                || extras.containsKey("miui.focus.ticker")) {
                return true;
            }
            // 4. Android 16 实况通知 / vivo 原子岛 / OPPO 流体云 / 魅族实况胶囊
            if (extras.getBoolean("android.requestPromotedOngoing", false)
                || !TextUtils.isEmpty(extras.getCharSequence("android.shortCriticalText"))
                || extras.containsKey("notification.superx")
                || extras.getBoolean("notification.superx.showNotify", false)
                || extras.getBoolean("is_fluid_cloud", false)
                || extras.getBoolean("notification.live.enable", false)
                || extras.getBoolean("is_live", false)
                || extras.containsKey("flyme.live")) {
                return true;
            }
        }

        // 5. 正在进行中的倒计时/计时器类常驻通知（如系统时钟计时、录音机、热点共享）
        if (sbn.isOngoing() && extras != null) {
            boolean usesChrono = extras.getBoolean(Notification.EXTRA_SHOW_CHRONOMETER, false);
            if (usesChrono && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                String pkg = sbn.getPackageName() != null ? sbn.getPackageName().toLowerCase() : "";
                if (pkg.contains("clock")
                    || pkg.contains("deskclock")
                    || pkg.contains("soundrecorder")
                    || pkg.contains("recorder")
                    || pkg.contains("screenrecorder")
                    || pkg.contains("incallui")
                    || pkg.contains("telecom")) {
                    return true;
                }
            }
        }
        return false;
    }

    private void notifyServiceCoexistenceChanged() {
        try {
            Intent intent = new Intent(this, SystemIslandService.class);
            intent.setAction(SystemIslandService.ACTION_COEXISTENCE_CHANGED);
            startService(intent);
        } catch (Throwable ignored) {}
    }
}
