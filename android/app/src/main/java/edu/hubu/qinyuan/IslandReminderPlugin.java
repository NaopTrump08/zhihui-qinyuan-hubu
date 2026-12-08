package edu.hubu.qinyuan;

import android.Manifest;
import android.app.AlarmManager;
import android.app.DownloadManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.View;
import android.view.Window;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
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
import java.io.File;
import java.io.FileOutputStream;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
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
        boolean overlayGranted = hasOverlayPermission(ctx);
        JSObject ret = new JSObject();
        ret.put("granted", notifGranted);
        ret.put("notificationsGranted", notifGranted);
        ret.put("overlayGranted", overlayGranted);
        call.resolve(ret);
    }

    @PluginMethod
    public void checkPermissionsStatus(PluginCall call) {
        Context ctx = getContext();
        boolean notifGranted = hasNotificationPermission(ctx);
        boolean overlayGranted = hasOverlayPermission(ctx);
        boolean coexistenceGranted = IslandCoexistenceListener.isListenerEnabled(ctx);
        boolean xiaomiFocus = hasXiaomiFocusPermission(ctx);
        boolean exactAlarm = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            exactAlarm = am != null && am.canScheduleExactAlarms();
        }
        boolean ignoringBattery = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            ignoringBattery = pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
        }
        String manufacturer = Build.MANUFACTURER != null ? Build.MANUFACTURER : "";
        String brand = Build.BRAND != null ? Build.BRAND : "";
        JSObject ret = new JSObject();
        ret.put("notificationsGranted", notifGranted);
        ret.put("overlayGranted", overlayGranted);
        ret.put("coexistenceListenerGranted", coexistenceGranted);
        ret.put("xiaomiFocusGranted", xiaomiFocus);
        ret.put("canScheduleExact", exactAlarm);
        ret.put("ignoringBatteryOptimizations", ignoringBattery);
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        ret.put("androidRelease", Build.VERSION.RELEASE != null ? Build.VERSION.RELEASE : "");
        ret.put("supportsPromotedLiveUpdates", Build.VERSION.SDK_INT >= 36);
        ret.put("canPostPromotedNotifications", canPostPromotedNotifications(ctx));
        ret.put("manufacturer", manufacturer);
        ret.put("brand", brand);
        ret.put("islandBrandName", resolveBrandIslandLabel(manufacturer, brand));
        call.resolve(ret);
    }

    private static String resolveBrandIslandLabel(String manufacturer, String brand) {
        String key = ((manufacturer != null ? manufacturer : "") + " " + (brand != null ? brand : "")).toLowerCase();
        if (key.contains("vivo") || key.contains("iqoo")) return "原子岛";
        if (key.contains("xiaomi") || key.contains("redmi") || key.contains("poco")) return "超级岛 / 焦点通知";
        if (key.contains("oppo") || key.contains("oneplus") || key.contains("realme")) return "流体云";
        if (key.contains("honor")) return "灵动胶囊";
        if (key.contains("huawei")) return "实况窗";
        if (key.contains("meizu")) return "实况通知";
        if (key.contains("samsung")) return "Now Bar 实况";
        return "实况灵动岛";
    }

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        Context ctx = getContext();
        boolean opened = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                Intent intent = new Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + ctx.getPackageName())
                );
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
                opened = true;
            } catch (Throwable ignored) {}
        }
        if (!opened) {
            try {
                Intent miui = new Intent("miui.intent.action.APP_PERM_EDITOR");
                miui.putExtra("extra_pkgname", ctx.getPackageName());
                miui.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(miui);
                opened = true;
            } catch (Throwable ignored) {}
        }
        if (!opened) {
            try {
                Intent details = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                details.setData(Uri.parse("package:" + ctx.getPackageName()));
                details.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(details);
                opened = true;
            } catch (Throwable ignored) {}
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    @PluginMethod
    public void openNotificationListenerSettings(PluginCall call) {
        Context ctx = getContext();
        boolean opened = false;
        try {
            Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            opened = true;
        } catch (Throwable ignored) {}
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    @PluginMethod
    public void downloadAndInstallApk(PluginCall call) {
        final Context appCtx = getContext().getApplicationContext();
        String url = call.getString(
            "url",
            "https://github.com/NaopTrump08/zhihui-qinyuan-hubu/releases/latest/download/zhihui-qinyuan-latest.apk"
        );
        String rawName = call.getString("fileName", "zhihui-qinyuan-latest.apk");
        String versionLabel = call.getString("versionLabel", "最新版");

        if (url == null || (!url.startsWith("https://") && !url.startsWith("http://"))) {
            url = "https://github.com/NaopTrump08/zhihui-qinyuan-hubu/releases/latest/download/zhihui-qinyuan-latest.apk";
        }
        final String safeName = (rawName != null && rawName.endsWith(".apk"))
            ? rawName.replaceAll("[^a-zA-Z0-9._-]", "_")
            : "zhihui-qinyuan-latest.apk";

        boolean started = false;
        String method = "download_manager";

        try {
            DownloadManager dm = (DownloadManager) appCtx.getSystemService(Context.DOWNLOAD_SERVICE);
            File dlDir = appCtx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (dm != null && dlDir != null) {
                if (!dlDir.exists()) {
                    dlDir.mkdirs();
                }
                final File targetFile = new File(dlDir, safeName);
                if (targetFile.exists()) {
                    targetFile.delete();
                }

                DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                req.setTitle("智慧琴园 " + versionLabel + " 更新包");
                req.setDescription("正在自动下载最新版安装包，完成后自动安装");
                req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                req.setMimeType("application/vnd.android.package-archive");
                req.setAllowedOverMetered(true);
                req.setAllowedOverRoaming(true);
                req.setDestinationInExternalFilesDir(appCtx, Environment.DIRECTORY_DOWNLOADS, safeName);

                final long downloadId = dm.enqueue(req);
                started = true;

                BroadcastReceiver receiver = new BroadcastReceiver() {
                    @Override
                    public void onReceive(Context context, Intent intent) {
                        long completedId = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
                        if (completedId != downloadId) return;
                        try {
                            appCtx.unregisterReceiver(this);
                        } catch (Throwable ignored) {}

                        boolean ok = false;
                        try {
                            DownloadManager.Query q = new DownloadManager.Query().setFilterById(downloadId);
                            try (Cursor c = dm.query(q)) {
                                if (c != null && c.moveToFirst()) {
                                    int statusIdx = c.getColumnIndex(DownloadManager.COLUMN_STATUS);
                                    if (statusIdx >= 0 && c.getInt(statusIdx) == DownloadManager.STATUS_SUCCESSFUL) {
                                        ok = true;
                                    }
                                }
                            }
                        } catch (Throwable ignored) {}

                        if (ok && targetFile.exists()) {
                            launchApkInstaller(appCtx, targetFile);
                        }
                    }
                };
                IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    appCtx.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED);
                } else {
                    appCtx.registerReceiver(receiver, filter);
                }
            }
        } catch (Throwable ignored) {
            started = false;
        }

        if (!started) {
            // 兜底：直接用系统浏览器打开 .apk 直链（直接触发下载而非打开网页）
            method = "browser_direct";
            try {
                Intent browser = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                browser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                appCtx.startActivity(browser);
                started = true;
            } catch (Throwable ignored) {}
        }

        JSObject ret = new JSObject();
        ret.put("started", started);
        ret.put("method", method);
        call.resolve(ret);
    }

    private static void launchApkInstaller(Context ctx, File apkFile) {
        try {
            Uri apkUri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", apkFile);
            Intent install = new Intent(Intent.ACTION_VIEW);
            install.setDataAndType(apkUri, "application/vnd.android.package-archive");
            install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(install);
        } catch (Throwable ignored) {}
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        Context ctx = getContext();
        String url = call.getString("url", "");
        boolean opened = false;
        if (url != null && (url.startsWith("https://") || url.startsWith("http://"))) {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
                opened = true;
            } catch (Throwable ignored) {}
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    @PluginMethod
    public void openNotificationChannelSettings(PluginCall call) {
        Context ctx = getContext();
        boolean opened = false;
        if (Build.VERSION.SDK_INT >= 36) {
            String[] promoActions = new String[]{
                "android.settings.APP_NOTIFICATION_PROMOTION_SETTINGS",
                "android.settings.MANAGE_APP_PROMOTED_NOTIFICATIONS"
            };
            for (String act : promoActions) {
                try {
                    Intent promo = new Intent(act);
                    promo.putExtra("android.provider.extra.APP_PACKAGE", ctx.getPackageName());
                    if ("android.settings.MANAGE_APP_PROMOTED_NOTIFICATIONS".equals(act)) {
                        promo.setData(Uri.fromParts("package", ctx.getPackageName(), null));
                    }
                    promo.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    if (promo.resolveActivity(ctx.getPackageManager()) != null) {
                        ctx.startActivity(promo);
                        opened = true;
                        break;
                    }
                } catch (Throwable ignored) {}
            }
        }

        if (!opened) {
            try {
                Intent intent = new Intent();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    intent.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                    intent.putExtra(Settings.EXTRA_APP_PACKAGE, ctx.getPackageName());
                } else {
                    intent.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    intent.setData(Uri.parse("package:" + ctx.getPackageName()));
                }
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
                opened = true;
            } catch (Exception ignored) {}
        }

        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    @PluginMethod
    public void openCalendarIcs(PluginCall call) {
        Context ctx = getContext();
        String icsContent = call.getString("icsContent", "");
        if (icsContent == null || icsContent.trim().isEmpty()) {
            JSObject err = new JSObject();
            err.put("opened", false);
            call.resolve(err);
            return;
        }
        boolean opened = false;
        try {
            File outFile = new File(ctx.getCacheDir(), "zhihui-qinyuan-schedule.ics");
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(icsContent.getBytes(StandardCharsets.UTF_8));
            }
            Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", outFile);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "text/calendar");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            if (intent.resolveActivity(ctx.getPackageManager()) != null) {
                ctx.startActivity(intent);
                opened = true;
            } else {
                Intent chooser = Intent.createChooser(intent, "选择系统日历导入课表（联动原子岛 / 超级岛 / 流体云 / 灵动胶囊）");
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(chooser);
                opened = true;
            }
        } catch (Throwable ignored) {}
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestIgnoreBatteryOptimizations(PluginCall call) {
        Context ctx = getContext();
        boolean opened = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                Intent intent = new Intent(
                    Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:" + ctx.getPackageName())
                );
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
                opened = true;
            } catch (Exception e) {
                try {
                    Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(fallback);
                    opened = true;
                } catch (Exception ignored) {}
            }
        }
        JSObject ret = new JSObject();
        ret.put("opened", opened);
        call.resolve(ret);
    }

    @PluginMethod
    public void syncIslandDaemon(PluginCall call) {
        Context ctx = getContext();
        boolean enabled = call.getBoolean("enabled", true);
        int leadMinutes = call.getInt("leadMinutes", 15);
        boolean showOngoingCountdown = call.getBoolean("showOngoingCountdown", true);
        boolean alwaysShowTodayBar = call.getBoolean("alwaysShowTodayBar", true);
        boolean autoYieldToOtherIslands = call.getBoolean("autoYieldToOtherIslands", true);
        int islandOffsetXDp = call.getInt("islandOffsetXDp", 0);
        int islandOffsetYDp = call.getInt("islandOffsetYDp", 0);
        String islandMode = call.getString("islandMode", "floating-island");
        String semesterStartMonday = call.getString("semesterStartMonday", "2026-09-07");
        int maxWeeks = call.getInt("maxWeeks", 20);
        int currentWeek = call.getInt("currentWeek", 1);
        JSArray bellSchedule = call.getArray("bellSchedule");
        JSArray courses = call.getArray("courses");

        SharedPreferences prefs = ctx.getSharedPreferences(
            SystemIslandService.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        SharedPreferences.Editor ed = prefs.edit();
        ed.putBoolean("enabled", enabled);
        ed.putInt("leadMinutes", Math.max(1, leadMinutes));
        ed.putBoolean("showOngoingCountdown", showOngoingCountdown);
        ed.putBoolean("alwaysShowTodayBar", alwaysShowTodayBar);
        ed.putBoolean("autoYieldToOtherIslands", autoYieldToOtherIslands);
        ed.putInt("islandOffsetXDp", Math.max(-80, Math.min(80, islandOffsetXDp)));
        ed.putInt("islandOffsetYDp", Math.max(-24, Math.min(40, islandOffsetYDp)));
        ed.putString("islandMode", SystemIslandService.normalizeIslandMode(islandMode));
        ed.putString("semesterStartMonday", semesterStartMonday != null ? semesterStartMonday : "");
        ed.putInt("maxWeeks", Math.max(1, maxWeeks));
        ed.putInt("currentWeek", Math.max(1, currentWeek));
        if (bellSchedule != null) {
            ed.putString("bellScheduleJson", bellSchedule.toString());
        }
        if (courses != null) {
            ed.putString("coursesJson", courses.toString());
        }
        if (enabled) {
            // 同步新设置时清空旧跳过记录，确保即时刷新
            ed.remove("dismissedKey");
        }
        ed.apply();

        if (enabled) {
            SystemIslandService.startOrEvaluate(ctx, "daemon_sync");
        } else {
            SystemIslandService.stopServiceAndCancelAlarms(ctx);
        }

        JSObject ret = new JSObject();
        ret.put("synced", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void triggerPreview(PluginCall call) {
        Context ctx = getContext();
        int durationSec = call.getInt("durationSeconds", 180);
        JSONObject previewObj = new JSONObject();
        try {
            previewObj.put("courseName", call.getString("courseName", "高等数学 A(上)"));
            previewObj.put("location", call.getString("location", "教三 302"));
            previewObj.put("teacher", call.getString("teacher", ""));
            previewObj.put("startSection", call.getInt("startSection", 1));
            previewObj.put("endSection", call.getInt("endSection", 2));
            previewObj.put("startTime", call.getString("startTime", "08:00"));
            previewObj.put("endTime", call.getString("endTime", "09:40"));
            previewObj.put("isOngoing", call.getBoolean("isOngoing", false));
            previewObj.put("startEpochMs", call.getLong("startEpochMs", 0L));
            long targetTs = call.getLong("targetTimestamp", System.currentTimeMillis() + 15 * 60_000L);
            previewObj.put("targetTimestamp", targetTs);
        } catch (Exception ignored) {}

        SharedPreferences prefs = ctx.getSharedPreferences(
            SystemIslandService.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        prefs.edit()
            .putBoolean("enabled", true)
            .putString("previewJson", previewObj.toString())
            .putLong("previewUntilMs", System.currentTimeMillis() + Math.max(30, durationSec) * 1000L)
            .remove("dismissedKey")
            .apply();

        SystemIslandService.startOrEvaluate(ctx, "preview");

        JSObject ret = new JSObject();
        ret.put("shown", true);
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
        SystemIslandService.stopServiceAndCancelAlarms(ctx);
        call.resolve();
    }

    @PluginMethod
    public void scheduleDayReminders(PluginCall call) {
        // 兼容旧 JS 调用：新架构已由 syncIslandDaemon + SystemIslandService 自主调度全周闹钟
        JSArray items = call.getArray("items");
        if (items == null) {
            items = call.getArray("reminders");
        }
        Context ctx = getContext();
        SystemIslandService.startOrEvaluate(ctx, "legacy_schedule");
        JSObject res = new JSObject();
        res.put("scheduled", items != null ? items.length() : 0);
        call.resolve(res);
    }

    public static boolean hasNotificationPermission(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return true;
        }
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
            == PackageManager.PERMISSION_GRANTED;
    }

    public static boolean hasOverlayPermission(Context ctx) {
        return FloatingIslandOverlay.canDrawOverlays(ctx);
    }

    public static boolean hasXiaomiFocusPermission(Context ctx) {
        if (ctx == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false;
        try {
            Uri uri = Uri.parse("content://miui.statusbar.notification.public");
            Bundle extras = new Bundle();
            extras.putString("package", ctx.getPackageName());
            Bundle res = ctx.getContentResolver().call(uri, "canShowFocus", null, extras);
            return res != null && res.getBoolean("canShowFocus", false);
        } catch (Throwable ignored) {
            return false;
        }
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
            ch.setDescription("系统原子岛、实况胶囊、状态栏实时倒计时与课前提醒");
            ch.setShowBadge(false);
            ch.enableVibration(true);
            nm.createNotificationChannel(ch);
        } else {
            existing.setName("智慧琴园系统灵动岛提醒");
            existing.setDescription("系统原子岛、实况胶囊、状态栏实时倒计时与课前提醒");
            nm.createNotificationChannel(existing);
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
        } catch (Throwable ignored) {}

        dispatchNotificationOnly(ctx, title, subtitle, badge, isOngoing, targetEpochMs, badge, false);
    }

    public static void dispatchNotificationOnly(
        Context ctx,
        String title,
        String subtitle,
        String badge,
        boolean isOngoing,
        long targetEpochMs
    ) {
        dispatchNotificationOnly(ctx, title, subtitle, badge, isOngoing, targetEpochMs, badge, false);
    }

    public static void dispatchNotificationOnly(
        Context ctx,
        String title,
        String subtitle,
        String badge,
        boolean isOngoing,
        long targetEpochMs,
        String shortChip,
        boolean silentUpdate
    ) {
        ensureChannel(ctx);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (!hasNotificationPermission(ctx)) return;
        Notification notification = buildIslandNotification(
            ctx, title, subtitle, badge, isOngoing, targetEpochMs, shortChip, silentUpdate
        );
        nm.notify(ISLAND_NOTIFICATION_ID, notification);
    }

    public static Bundle buildOemExtras(
        Context ctx,
        String displayTitle,
        String subtitle,
        String badge,
        String shortChip,
        boolean silentUpdate,
        PendingIntent contentPending
    ) {
        Bundle oemExtras = new Bundle();
        String safeChip = (shortChip != null && !shortChip.isEmpty())
            ? shortChip
            : (badge != null ? badge : "课程");

        // 1. Android 16+ / ColorOS 16+ Promoted Live Updates
        oemExtras.putBoolean("android.requestPromotedOngoing", true);
        oemExtras.putCharSequence("android.shortCriticalText", safeChip);

        // 2. vivo OriginOS 原子岛 / 超级通知扩展：同时写入嵌套 notification.superx Bundle 与顶层兼容键
        Bundle superxBase = new Bundle();
        superxBase.putString("notification.superx.baseInfos.title", displayTitle);
        superxBase.putString("notification.superx.baseInfos.content", subtitle);
        superxBase.putString("notification.superx.baseInfos.subInfo", safeChip);
        superxBase.putString("title", displayTitle);
        superxBase.putString("content", subtitle);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                Icon appIcon = Icon.createWithResource(ctx, R.mipmap.ic_launcher);
                superxBase.putParcelable("notification.superx.baseInfos.icon", appIcon);
                superxBase.putParcelable("icon", appIcon);
            } catch (Throwable ignored) {}
        }

        Bundle superxBundle = new Bundle();
        superxBundle.putInt("notification.superx.operation", silentUpdate ? 1 : 0);
        superxBundle.putBoolean("notification.superx.showNotify", true);
        superxBundle.putInt("notification.superx.template", 1);
        superxBundle.putString("notification.superx.scene", "TIMER");
        if (contentPending != null) {
            superxBundle.putParcelable("notification.superx.clickResp", contentPending);
            oemExtras.putParcelable("notification.superx.clickResp", contentPending);
        }
        superxBundle.putBundle("notification.superx.baseInfos", superxBase);

        oemExtras.putBundle("notification.superx", superxBundle);
        oemExtras.putInt("notification.superx.operation", silentUpdate ? 1 : 0);
        oemExtras.putBoolean("notification.superx.showNotify", true);
        oemExtras.putInt("notification.superx.template", 1);
        oemExtras.putString("notification.superx.scene", "TIMER");
        oemExtras.putBundle("notification.superx.baseInfos", superxBase);

        // 3. 小米 HyperOS 焦点通知 & 超级岛完整协议 (miui.focus.param + param_island)
        try {
            JSONObject focusBase = new JSONObject();
            focusBase.put("title", displayTitle);
            focusBase.put("content", subtitle);
            focusBase.put("type", 2);

            JSONObject smallLeftText = new JSONObject();
            smallLeftText.put("title", badge != null ? badge : "课程");
            JSONObject smallRightText = new JSONObject();
            smallRightText.put("title", safeChip);
            JSONObject smallArea = new JSONObject();
            smallArea.put("combinePicInfo", smallLeftText);
            smallArea.put("picInfo", smallRightText);

            JSONObject bigRightText = new JSONObject();
            bigRightText.put("title", safeChip);
            bigRightText.put("content", subtitle);
            JSONObject bigLeftText = new JSONObject();
            bigLeftText.put("title", displayTitle);
            JSONObject bigArea = new JSONObject();
            bigArea.put("imageTextInfoLeft", bigLeftText);
            bigArea.put("textInfo", bigRightText);

            JSONObject paramIsland = new JSONObject();
            paramIsland.put("islandProperty", 1);
            paramIsland.put("smallIslandArea", smallArea);
            paramIsland.put("bigIslandArea", bigArea);

            JSONObject paramV2 = new JSONObject();
            paramV2.put("protocol", 1);
            paramV2.put("enableFloat", !silentUpdate);
            paramV2.put("updatable", true);
            paramV2.put("ticker", safeChip + " · " + displayTitle);
            paramV2.put("baseInfo", focusBase);
            paramV2.put("param_island", paramIsland);

            JSONObject focusRoot = new JSONObject();
            focusRoot.put("param_v2", paramV2);
            oemExtras.putString("miui.focus.param", focusRoot.toString());

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Bundle pics = new Bundle();
                pics.putParcelable("miui.focus.pic_ticker", Icon.createWithResource(ctx, R.mipmap.ic_launcher));
                oemExtras.putBundle("miui.focus.pics", pics);
            }
        } catch (Exception ignored) {}

        // 4. OPPO ColorOS 流体云 / 荣耀胶囊扩展
        oemExtras.putBoolean("notification.live.enable", true);
        oemExtras.putString("notification.live.shortCriticalText", safeChip);
        oemExtras.putString("oppo_notification_template_type", "capsule");
        oemExtras.putBoolean("is_fluid_cloud", true);

        // 5. 魅族 Flyme AIOS 实况通知 / 灵动胶囊协议
        oemExtras.putBoolean("is_live", true);
        oemExtras.putInt("live_type", 1);
        oemExtras.putInt("notification_live_operation", silentUpdate ? 1 : 0);
        Bundle flymeCapsule = new Bundle();
        flymeCapsule.putInt("capsule_status", 1);
        flymeCapsule.putInt("capsule_type", 1);
        flymeCapsule.putString("capsule_content", safeChip);
        flymeCapsule.putInt("capsule_bg_color", 0xFF0B7050);
        flymeCapsule.putInt("capsule_content_color", 0xFFFFFFFF);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                flymeCapsule.putParcelable(
                    "capsule_icon",
                    Icon.createWithResource(ctx, R.drawable.ic_stat_qinyuan)
                );
            } catch (Throwable ignored) {}
        }
        oemExtras.putBundle("notification_capsule", flymeCapsule);
        Bundle flymeLive = new Bundle();
        flymeLive.putBoolean("is_live", true);
        flymeLive.putString("title", displayTitle);
        flymeLive.putString("content", subtitle);
        flymeLive.putString("capsule_title", safeChip);
        oemExtras.putBundle("flyme.live", flymeLive);

        return oemExtras;
    }

    public static boolean canPostPromotedNotifications(Context ctx) {
        if (ctx == null || Build.VERSION.SDK_INT < 36) {
            return false;
        }
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return false;
            Method m = NotificationManager.class.getMethod("canPostPromotedNotifications");
            Object res = m.invoke(nm);
            return res instanceof Boolean && (Boolean) res;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static String clampCriticalChip(String chip, String fallback) {
        String s = (chip != null && !chip.trim().isEmpty()) ? chip.trim() : fallback;
        if (s == null) return "上课";
        return s.length() > 7 ? s.substring(0, 7) : s;
    }

    private static void applyAndroid16LiveUpdate(
        Notification.Builder builder,
        String shortChip,
        int progressPercent,
        String bigTextFallback
    ) {
        boolean styled = false;
        try {
            Method reqPromoted = Notification.Builder.class.getMethod("setRequestPromotedOngoing", boolean.class);
            reqPromoted.invoke(builder, true);
        } catch (Throwable ignored) {}

        String critical = clampCriticalChip(shortChip, "即将上课");
        try {
            Method setCrit = Notification.Builder.class.getMethod("setShortCriticalText", String.class);
            setCrit.invoke(builder, critical);
        } catch (Throwable e1) {
            try {
                Method setCritCs = Notification.Builder.class.getMethod("setShortCriticalText", CharSequence.class);
                setCritCs.invoke(builder, critical);
            } catch (Throwable ignored) {}
        }

        try {
            Class<?> progressStyleCls = Class.forName("android.app.Notification$ProgressStyle");
            Object progressStyle = progressStyleCls.getDeclaredConstructor().newInstance();
            Method setStyled = progressStyleCls.getMethod("setStyledByProgress", boolean.class);
            setStyled.invoke(progressStyle, true);
            Method setProg = progressStyleCls.getMethod("setProgress", int.class);
            setProg.invoke(progressStyle, Math.max(0, Math.min(100, progressPercent)));
            Method setStyle = Notification.Builder.class.getMethod("setStyle", Notification.Style.class);
            setStyle.invoke(builder, progressStyle);
            styled = true;
        } catch (Throwable ignored) {}

        if (!styled) {
            builder.setStyle(new Notification.BigTextStyle().bigText(bigTextFallback));
        }
    }

    public static Notification buildIslandNotification(
        Context ctx,
        String title,
        String subtitle,
        String badge,
        boolean isOngoing,
        long targetEpochMs
    ) {
        return buildIslandNotification(
            ctx, title, subtitle, badge, isOngoing, targetEpochMs, badge, false, isOngoing ? 50 : 25
        );
    }

    public static Notification buildIslandNotification(
        Context ctx,
        String title,
        String subtitle,
        String badge,
        boolean isOngoing,
        long targetEpochMs,
        String shortChip,
        boolean silentUpdate
    ) {
        return buildIslandNotification(
            ctx, title, subtitle, badge, isOngoing, targetEpochMs, shortChip, silentUpdate, isOngoing ? 50 : 25
        );
    }

    public static Notification buildIslandNotification(
        Context ctx,
        String title,
        String subtitle,
        String badge,
        boolean isOngoing,
        long targetEpochMs,
        String shortChip,
        boolean silentUpdate,
        int progressPercent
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

        String safeChip = (shortChip != null && !shortChip.isEmpty()) ? shortChip : "";
        String compactTitle = !safeChip.isEmpty() ? (safeChip + " · " + title) : title;
        String subBadge = (badge != null && !badge.isEmpty()) ? badge : (isOngoing ? "正在上课" : "即将上课");
        String oemDisplayTitle = "[" + subBadge + "] " + title;
        Bundle oemExtras = buildOemExtras(
            ctx, oemDisplayTitle, subtitle, subBadge, safeChip.isEmpty() ? subBadge : safeChip, silentUpdate, contentPending
        );

        // Android 16+ (API 36+, OriginOS 6 / HyperOS 3 / ColorOS 16): 原生 Promoted Live Updates + ProgressStyle
        if (Build.VERSION.SDK_INT >= 36) {
            Notification.Builder b36 = new Notification.Builder(ctx, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_qinyuan)
                .setLargeIcon(BitmapFactory.decodeResource(ctx.getResources(), R.mipmap.ic_launcher))
                .setContentTitle(compactTitle)
                .setContentText(subtitle)
                .setSubText(subBadge)
                .setColor(0xFF0B7050)
                .setCategory(Notification.CATEGORY_PROGRESS)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setGroupSummary(false)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentIntent(contentPending)
                .setDeleteIntent(dismissPending)
                .setExtras(oemExtras);

            if (targetEpochMs > System.currentTimeMillis()) {
                b36.setWhen(targetEpochMs)
                    .setShowWhen(true)
                    .setUsesChronometer(true)
                    .setChronometerCountDown(true);
            } else {
                b36.setWhen(System.currentTimeMillis()).setShowWhen(true);
            }

            Notification.Action openAct = new Notification.Action.Builder(
                Icon.createWithResource(ctx, R.drawable.ic_island_open),
                "打开课表",
                contentPending
            ).build();
            Notification.Action closeAct = new Notification.Action.Builder(
                Icon.createWithResource(ctx, R.drawable.ic_island_close),
                "本节收起",
                dismissPending
            ).build();
            b36.addAction(openAct);
            b36.addAction(closeAct);

            applyAndroid16LiveUpdate(b36, safeChip.isEmpty() ? subBadge : safeChip, progressPercent, subtitle);
            return b36.build();
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_qinyuan)
            .setLargeIcon(BitmapFactory.decodeResource(ctx.getResources(), R.mipmap.ic_launcher))
            .setContentTitle(compactTitle)
            .setContentText(subtitle)
            .setSubText(subBadge)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(subtitle))
            .setColor(0xFF0B7050)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(silentUpdate)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(contentPending)
            .setDeleteIntent(dismissPending)
            .addAction(R.drawable.ic_island_open, "打开课表", contentPending)
            .addAction(R.drawable.ic_island_close, "本节收起", dismissPending)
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

        return builder.build();
    }
}
