package edu.hubu.qinyuan;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.view.Window;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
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

@CapacitorPlugin(
    name = "IslandReminder",
    permissions = {
        @Permission(
            strings = { Manifest.permission.POST_NOTIFICATIONS },
            alias = "notifications"
        )
    }
)
public class IslandReminderPlugin extends Plugin {
    public static final String CHANNEL_ID = "hubu_island_live_channel";
    public static final int ISLAND_NOTIFICATION_ID = 202611;

    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (getPermissionState("notifications") != PermissionState.GRANTED) {
                requestPermissionForAlias("notifications", call, "notificationsPermsCallback");
                return;
            }
        }
        resolvePermissionResult(call);
    }

    @PermissionCallback
    private void notificationsPermsCallback(PluginCall call) {
        resolvePermissionResult(call);
    }

    private void resolvePermissionResult(PluginCall call) {
        Context ctx = getContext();
        boolean notifGranted = hasNotificationPermission(ctx);
        boolean overlayGranted = SystemIslandService.canDrawOverlay(ctx);
        JSObject ret = new JSObject();
        ret.put("granted", notifGranted || overlayGranted);
        ret.put("notificationsGranted", notifGranted);
        ret.put("overlayGranted", overlayGranted);
        call.resolve(ret);
    }

    @PluginMethod
    public void checkPermissionsStatus(PluginCall call) {
        Context ctx = getContext();
        boolean notifGranted = hasNotificationPermission(ctx);
        boolean overlayGranted = SystemIslandService.canDrawOverlay(ctx);
        boolean exactAlarm = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            exactAlarm = am != null && am.canScheduleExactAlarms();
        }
        JSObject ret = new JSObject();
        ret.put("notificationsGranted", notifGranted);
        ret.put("overlayGranted", overlayGranted);
        ret.put("canScheduleExact", exactAlarm);
        call.resolve(ret);
    }

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                Intent intent = new Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + ctx.getPackageName())
                );
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
            } catch (Exception e) {
                try {
                    Intent fallback = new Intent(
                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:" + ctx.getPackageName())
                    );
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(fallback);
                } catch (Exception ignored) {}
            }
        }
        JSObject ret = new JSObject();
        ret.put("opened", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void setStatusBarAppearance(PluginCall call) {
        final boolean isDarkSurface = call.getBoolean("isDarkSurface", false);
        if (getActivity() != null) {
            getActivity().runOnUiThread(() -> {
                Window window = getActivity().getWindow();
                if (window != null) {
                    View decor = window.getDecorView();
                    WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
                    if (controller != null) {
                        controller.setAppearanceLightStatusBars(!isDarkSurface);
                        controller.setAppearanceLightNavigationBars(!isDarkSurface);
                    }
                }
            });
        }
        call.resolve();
    }

    @PluginMethod
    public void showLiveNotification(PluginCall call) {
        String courseName = call.getString("courseName", "");
        String location = call.getString("location", "");
        String teacher = call.getString("teacher", "");
        String startTime = call.getString("startTime", "");
        String endTime = call.getString("endTime", "");
        boolean isOngoing = call.getBoolean("isOngoing", false);
        long targetEpochMs = call.getLong("targetEpochMs", call.getLong("targetTimestamp", 0L));

        String title = call.getString("title", "");
        if (title == null || title.isEmpty()) {
            title = (courseName != null && !courseName.isEmpty()) ? courseName : "智慧琴园课程提醒";
        }
        String subtitle = call.getString("subtitle", "");
        if (subtitle == null || subtitle.isEmpty()) {
            StringBuilder sb = new StringBuilder();
            if (location != null && !location.isEmpty()) sb.append("@").append(location);
            if (startTime != null && !startTime.isEmpty()) {
                if (sb.length() > 0) sb.append(" · ");
                sb.append(startTime);
                if (endTime != null && !endTime.isEmpty()) sb.append("-").append(endTime);
            }
            if (teacher != null && !teacher.isEmpty()) {
                if (sb.length() > 0) sb.append(" · ");
                sb.append(teacher);
            }
            subtitle = sb.toString();
        }
        String badge = call.getString("badge", isOngoing ? "正在上课" : "即将上课");

        dispatchLiveNotification(getContext(), title, subtitle, badge, isOngoing, targetEpochMs);
        JSObject ret = new JSObject();
        ret.put("shown", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void clearLiveNotification(PluginCall call) {
        Context ctx = getContext();
        Intent stopIntent = new Intent(ctx, SystemIslandService.class);
        stopIntent.setAction(SystemIslandService.ACTION_DISMISS);
        try {
            ctx.startService(stopIntent);
        } catch (Throwable ignored) {}
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.cancel(ISLAND_NOTIFICATION_ID);
        }
        call.resolve();
    }

    @PluginMethod
    public void scheduleDayReminders(PluginCall call) {
        JSArray items = call.getArray("items");
        if (items == null) {
            items = call.getArray("reminders");
        }
        Context ctx = getContext();
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null || items == null) {
            JSObject res = new JSObject();
            res.put("scheduled", 0);
            call.resolve(res);
            return;
        }

        // 先清理旧预约（最多 24 个槽位）
        for (int i = 0; i < 24; i++) {
            Intent cancelIntent = new Intent(ctx, ClassReminderReceiver.class);
            PendingIntent pi = PendingIntent.getBroadcast(
                ctx,
                3000 + i,
                cancelIntent,
                PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE
            );
            if (pi != null) {
                am.cancel(pi);
                pi.cancel();
            }
        }

        int scheduledCount = 0;
        long now = System.currentTimeMillis();
        for (int i = 0; i < items.length() && i < 24; i++) {
            try {
                JSONObject obj = items.getJSONObject(i);
                long triggerAtMs = obj.has("triggerAtMillis")
                    ? obj.getLong("triggerAtMillis")
                    : obj.getLong("triggerAtMs");
                if (triggerAtMs <= now + 5000L) {
                    continue;
                }
                Intent intent = new Intent(ctx, ClassReminderReceiver.class);
                intent.putExtra("title", obj.optString("title", obj.optString("courseName", "即将上课")));
                intent.putExtra("subtitle", obj.optString("subtitle", ""));
                intent.putExtra("badge", obj.optString("badge", "课前提醒"));
                intent.putExtra("courseName", obj.optString("courseName", ""));
                intent.putExtra("location", obj.optString("location", ""));
                intent.putExtra("teacher", obj.optString("teacher", ""));
                intent.putExtra("startTime", obj.optString("startTime", ""));
                intent.putExtra("endTime", obj.optString("endTime", ""));
                intent.putExtra(
                    "targetEpochMs",
                    obj.has("targetEpochMs")
                        ? obj.optLong("targetEpochMs", 0L)
                        : obj.optLong("targetTimestamp", 0L)
                );

                PendingIntent pi = PendingIntent.getBroadcast(
                    ctx,
                    3000 + scheduledCount,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );

                boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && canExact) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                } else {
                    am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                }
                scheduledCount++;
            } catch (Exception ignored) {
                // 跳过单条解析失败项
            }
        }

        JSObject res = new JSObject();
        res.put("scheduled", scheduledCount);
        call.resolve(res);
    }

    public static boolean hasNotificationPermission(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return true;
        }
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
            == PackageManager.PERMISSION_GRANTED;
    }

    public static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID);
        if (existing == null) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "智慧琴园系统灵动岛提醒",
                NotificationManager.IMPORTANCE_HIGH
            );
            ch.setDescription("课前系统级灵动岛胶囊、通知实时活动与下课倒计时");
            ch.setShowBadge(false);
            ch.enableVibration(true);
            nm.createNotificationChannel(ch);
        }
    }

    public static void dispatchLiveNotification(
        Context ctx,
        String title,
        String subtitle,
        String badge,
        boolean isOngoing,
        long targetEpochMs
    ) {
        ensureChannel(ctx);

        // 优先尝试拉起 SystemIslandService（挂载系统级桌面悬浮胶囊 + Promoted 前台通知）
        Intent svc = new Intent(ctx, SystemIslandService.class);
        svc.setAction(SystemIslandService.ACTION_SHOW);
        svc.putExtra("title", title);
        svc.putExtra("subtitle", subtitle);
        svc.putExtra("badge", badge);
        svc.putExtra("isOngoing", isOngoing);
        svc.putExtra("targetEpochMs", targetEpochMs);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.startForegroundService(svc);
            } else {
                ctx.startService(svc);
            }
            return;
        } catch (Throwable ignored) {
            // 若受限于后台启动约束，降级直接发送通知栏 + 多厂商流体云扩展通知
        }

        dispatchNotificationOnly(ctx, title, subtitle, badge, isOngoing, targetEpochMs);
    }

    public static void dispatchNotificationOnly(
        Context ctx,
        String title,
        String subtitle,
        String badge,
        boolean isOngoing,
        long targetEpochMs
    ) {
        ensureChannel(ctx);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (!hasNotificationPermission(ctx)) return;
        Notification notification = buildIslandNotification(
            ctx, title, subtitle, badge, isOngoing, targetEpochMs
        );
        nm.notify(ISLAND_NOTIFICATION_ID, notification);
    }

    public static Notification buildIslandNotification(
        Context ctx,
        String title,
        String subtitle,
        String badge,
        boolean isOngoing,
        long targetEpochMs
    ) {
        ensureChannel(ctx);

        Intent launchIntent = new Intent(ctx, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentPending = PendingIntent.getActivity(
            ctx,
            100,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent dismissIntent = new Intent(ctx, SystemIslandService.class);
        dismissIntent.setAction(SystemIslandService.ACTION_DISMISS);
        PendingIntent dismissPending = PendingIntent.getService(
            ctx,
            101,
            dismissIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String displayTitle = (badge != null && !badge.isEmpty()) ? ("[" + badge + "] " + title) : title;

        Bundle oemExtras = new Bundle();
        // Android 16 Promoted Live Updates 标准标记
        oemExtras.putBoolean("android.requestPromotedOngoing", true);
        // 小米 HyperOS / MIUI 焦点通知与灵动岛基础参数
        try {
            JSONObject focusBase = new JSONObject();
            focusBase.put("title", displayTitle);
            focusBase.put("content", subtitle);
            focusBase.put("type", 2);
            JSONObject focusRoot = new JSONObject();
            focusRoot.put("param_v2", new JSONObject().put("baseInfo", focusBase));
            oemExtras.putString("miui.focus.param", focusRoot.toString());
        } catch (Exception ignored) {}
        // OPPO / ColorOS 流体云实时状态标记
        oemExtras.putBoolean("notification.live.enable", true);
        oemExtras.putString("notification.live.shortCriticalText", badge != null ? badge : "课程");

        NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(displayTitle)
            .setContentText(subtitle)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(subtitle))
            .setColor(0xFF0B7050)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_EVENT)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(contentPending)
            .addAction(0, "收起灵动岛", dismissPending)
            .addExtras(oemExtras);

        if (targetEpochMs > System.currentTimeMillis()) {
            builder.setWhen(targetEpochMs)
                .setShowWhen(true)
                .setUsesChronometer(true);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                builder.setChronometerCountDown(true);
            }
        } else {
            builder.setWhen(System.currentTimeMillis()).setShowWhen(true);
        }

        if (Build.VERSION.SDK_INT >= 36) {
            try {
                builder.getExtras().putCharSequence("android.shortCriticalText", badge);
            } catch (Throwable ignored) {}
        }

        return builder.build();
    }
}
