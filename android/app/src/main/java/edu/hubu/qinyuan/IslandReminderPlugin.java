package edu.hubu.qinyuan;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.View;
import android.view.Window;
import android.widget.Toast;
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
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.lang.reflect.Method;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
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
    private static final String UPDATE_PROGRESS_CHANNEL_ID = "hubu_app_update_progress_channel";
    private static final String UPDATE_READY_CHANNEL_ID = "hubu_app_update_ready_channel";
    private static final int UPDATE_NOTIFICATION_ID = 202688;
    private static final String DEFAULT_DIRECT_APK_URL =
        "https://github.com/NaopTrump08/zhihui-qinyuan-hubu/releases/latest/download/zhihui-qinyuan-latest.apk";
    private static final ExecutorService UPDATE_EXECUTOR = Executors.newSingleThreadExecutor();
    private static final AtomicBoolean APK_DOWNLOAD_IN_PROGRESS = new AtomicBoolean(false);
    private static volatile File pendingInstallApkFile = null;
    private static volatile String pendingInstallVersionLabel = "最新版";
    private static volatile File lastDownloadedApkFile = null;

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
    }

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
        JSObject ret = new JSObject();
        ret.put("granted", notifGranted);
        ret.put("notificationsGranted", notifGranted);
        call.resolve(ret);
    }

    @PluginMethod
    public void checkPermissionsStatus(PluginCall call) {
        Context ctx = getContext();
        boolean notifGranted = hasNotificationPermission(ctx);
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
    public void downloadAndInstallApk(PluginCall call) {
        final Context appCtx = getContext().getApplicationContext();
        String primaryUrl = call.getString("url", DEFAULT_DIRECT_APK_URL);
        String rawName = call.getString("fileName", "zhihui-qinyuan-latest.apk");
        final String versionLabel = call.getString("versionLabel", "最新版");

        if (primaryUrl == null || (!primaryUrl.startsWith("https://") && !primaryUrl.startsWith("http://"))) {
            primaryUrl = DEFAULT_DIRECT_APK_URL;
        }
        final String safeName = (rawName != null && rawName.endsWith(".apk"))
            ? rawName.replaceAll("[^a-zA-Z0-9._-]", "_")
            : "zhihui-qinyuan-latest.apk";

        final List<String> candidateUrls = new ArrayList<>();
        JSArray urlsArr = call.getArray("urls");
        if (urlsArr != null) {
            for (int i = 0; i < urlsArr.length(); i++) {
                try {
                    String candidate = urlsArr.getString(i);
                    if (
                        candidate != null
                        && (candidate.startsWith("https://") || candidate.startsWith("http://"))
                        && !candidateUrls.contains(candidate)
                    ) {
                        candidateUrls.add(candidate);
                    }
                } catch (Throwable ignored) {}
            }
        }
        if (candidateUrls.isEmpty()) {
            if (primaryUrl.startsWith("https://github.com/")) {
                candidateUrls.add("https://edgeone.gh-proxy.com/" + primaryUrl);
                candidateUrls.add("https://ghfast.top/" + primaryUrl);
                candidateUrls.add("https://gh-proxy.com/" + primaryUrl);
                candidateUrls.add("https://hk.gh-proxy.com/" + primaryUrl);
            }
            candidateUrls.add(primaryUrl);
        }

        File dlDir = appCtx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (dlDir == null) {
            dlDir = new File(appCtx.getCacheDir(), "apk_updates");
        }
        if (!dlDir.exists()) {
            dlDir.mkdirs();
        }
        final File targetFile = new File(dlDir, safeName);

        // 若当前已正在下载同一更新包，不重复启动线程
        if (APK_DOWNLOAD_IN_PROGRESS.get()) {
            JSObject ret = new JSObject();
            ret.put("started", true);
            ret.put("method", "in_app_stream");
            ret.put("alreadyDownloading", true);
            call.resolve(ret);
            return;
        }

        // 若该版本完整 APK 已在本地缓存，直接拉起安装无需重新消耗流量
        if (
            targetFile.exists()
            && lastDownloadedApkFile != null
            && targetFile.getAbsolutePath().equals(lastDownloadedApkFile.getAbsolutePath())
            && isValidApkFile(targetFile)
        ) {
            boolean needPerm = launchApkInstaller(getActivity(), appCtx, targetFile, versionLabel);
            emitApkProgress(
                needPerm ? "permission_required" : "ready",
                100,
                targetFile.length(),
                targetFile.length(),
                "本地缓存",
                needPerm ? "请开启安装未知应用权限，返回后自动安装" : "已拉起系统安装界面"
            );
            JSObject ret = new JSObject();
            ret.put("started", true);
            ret.put("method", needPerm ? "permission_required" : "cached_install");
            call.resolve(ret);
            return;
        }

        APK_DOWNLOAD_IN_PROGRESS.set(true);
        JSObject ret = new JSObject();
        ret.put("started", true);
        ret.put("method", "in_app_stream");
        call.resolve(ret);

        final File partFile = new File(dlDir, safeName + ".part");
        UPDATE_EXECUTOR.execute(() -> {
            ensureUpdateNotificationChannels(appCtx);
            boolean downloadedOk = false;
            String lastError = "网络连接超时";
            String usedMirrorLabel = "国内加速线路";

            try {
                emitApkProgress(
                    "downloading",
                    0,
                    0,
                    0,
                    "智能测速",
                    "正在并发测速选择当前网络最快线路…"
                );
                showUpdateProgressNotification(appCtx, versionLabel, "智能测速选线", 0, true);
                List<String> orderedUrls = rankMirrorsByLiveProbe(candidateUrls);

                for (int idx = 0; idx < orderedUrls.size(); idx++) {
                    String currentUrl = orderedUrls.get(idx);
                    usedMirrorLabel = resolveMirrorLabel(currentUrl, idx);
                    emitApkProgress(
                        idx == 0 ? "downloading" : "mirror_switch",
                        0,
                        0,
                        0,
                        usedMirrorLabel,
                        idx == 0
                            ? "已优选" + usedMirrorLabel + "，开始下载…"
                            : "已自动切换至" + usedMirrorLabel + "…"
                    );
                    showUpdateProgressNotification(appCtx, versionLabel, usedMirrorLabel, 0, true);

                    try {
                        downloadSingleMirrorApk(
                            appCtx,
                            currentUrl,
                            partFile,
                            versionLabel,
                            usedMirrorLabel
                        );
                        if (isValidApkFile(partFile)) {
                            if (targetFile.exists()) {
                                targetFile.delete();
                            }
                            if (!partFile.renameTo(targetFile)) {
                                copyFileBytes(partFile, targetFile);
                                partFile.delete();
                            }
                            if (isValidApkFile(targetFile)) {
                                downloadedOk = true;
                                break;
                            }
                        }
                        lastError = "安装包校验失败，已切换备用线路";
                    } catch (Throwable mirrorErr) {
                        String msg = mirrorErr.getMessage();
                        lastError = (msg != null && !msg.trim().isEmpty()) ? msg : mirrorErr.getClass().getSimpleName();
                    } finally {
                        if (partFile.exists()) {
                            partFile.delete();
                        }
                    }
                }

                if (downloadedOk && targetFile.exists()) {
                    lastDownloadedApkFile = targetFile;
                    pendingInstallApkFile = targetFile;
                    pendingInstallVersionLabel = versionLabel;

                    showUpdateReadyNotification(appCtx, targetFile, versionLabel);
                    boolean needPerm = launchApkInstaller(getActivity(), appCtx, targetFile, versionLabel);
                    emitApkProgress(
                        needPerm ? "permission_required" : "ready",
                        100,
                        targetFile.length(),
                        targetFile.length(),
                        usedMirrorLabel,
                        needPerm
                            ? "已下载完成，请允许安装未知应用，返回后将自动继续安装"
                            : "下载完成，正在拉起系统安装界面"
                    );
                } else {
                    cancelUpdateNotification(appCtx);
                    emitApkProgress(
                        "failed",
                        0,
                        0,
                        0,
                        usedMirrorLabel,
                        "下载失败（" + lastError + "），请切换网络后重试"
                    );
                    showMainToast(appCtx, "更新包下载失败，请检查网络后重试");
                }
            } finally {
                APK_DOWNLOAD_IN_PROGRESS.set(false);
            }
        });
    }

    @PluginMethod
    public void installDownloadedApk(PluginCall call) {
        Context appCtx = getContext().getApplicationContext();
        File file = pendingInstallApkFile != null ? pendingInstallApkFile : lastDownloadedApkFile;
        boolean launched = false;
        boolean needPerm = false;
        if (file != null && file.exists() && isValidApkFile(file)) {
            needPerm = launchApkInstaller(getActivity(), appCtx, file, pendingInstallVersionLabel);
            launched = true;
        }
        JSObject ret = new JSObject();
        ret.put("launched", launched);
        ret.put("permissionRequired", needPerm);
        call.resolve(ret);
    }

    public static void resumePendingApkInstall(Activity activity) {
        if (activity == null || activity.isFinishing()) return;
        File file = pendingInstallApkFile;
        if (file == null || !file.exists() || !isValidApkFile(file)) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !activity.getPackageManager().canRequestPackageInstalls()) {
            return;
        }
        pendingInstallApkFile = null;
        startInstallIntent(activity, activity.getApplicationContext(), file);
    }

    private void downloadSingleMirrorApk(
        Context appCtx,
        String startUrl,
        File destPartFile,
        String versionLabel,
        String mirrorLabel
    ) throws IOException {
        if (destPartFile.exists()) {
            destPartFile.delete();
        }
        HttpURLConnection conn = openFollowingRedirects(startUrl, 6);
        try {
            int code = conn.getResponseCode();
            if (code != HttpURLConnection.HTTP_OK) {
                throw new IOException("HTTP " + code);
            }
            long totalBytes = conn.getContentLengthLong();
            long downloaded = 0L;
            long lastEmitAt = 0L;
            int lastPct = -1;

            try (
                InputStream in = new BufferedInputStream(conn.getInputStream(), 16384);
                FileOutputStream out = new FileOutputStream(destPartFile)
            ) {
                byte[] buf = new byte[16384];
                byte[] headerBytes = new byte[4];
                int headerFilled = 0;
                int n;
                boolean magicChecked = false;
                while ((n = in.read(buf)) != -1) {
                    if (!magicChecked) {
                        int need = Math.min(4 - headerFilled, n);
                        System.arraycopy(buf, 0, headerBytes, headerFilled, need);
                        headerFilled += need;
                        if (headerFilled == 4) {
                            if (
                                headerBytes[0] != 0x50
                                || headerBytes[1] != 0x4B
                                || headerBytes[2] != 0x03
                                || headerBytes[3] != 0x04
                            ) {
                                throw new IOException("镜像返回非 APK 文件");
                            }
                            magicChecked = true;
                        }
                    }
                    out.write(buf, 0, n);
                    downloaded += n;

                    int pct = totalBytes > 0
                        ? (int) Math.min(99L, (downloaded * 100L) / totalBytes)
                        : -1;
                    long now = System.currentTimeMillis();
                    if (now - lastEmitAt >= 280L || (pct >= 0 && pct - lastPct >= 5)) {
                        lastEmitAt = now;
                        lastPct = pct;
                        showUpdateProgressNotification(appCtx, versionLabel, mirrorLabel, Math.max(0, pct), pct < 0);
                        emitApkProgress(
                            "downloading",
                            Math.max(0, pct),
                            downloaded,
                            Math.max(0L, totalBytes),
                            mirrorLabel,
                            pct >= 0
                                ? "正在下载 " + versionLabel + " · " + pct + "%（" + mirrorLabel + "）"
                                : "正在下载 " + versionLabel + "（" + mirrorLabel + "）…"
                        );
                    }
                }
                out.flush();
            }

            if (downloaded < 500_000L) {
                throw new IOException("下载文件不完整");
            }
            if (totalBytes > 0L && downloaded < totalBytes) {
                throw new IOException("下载连接中断");
            }
        } finally {
            conn.disconnect();
        }
    }

    private static HttpURLConnection openFollowingRedirects(
        String initialUrl,
        int maxRedirects,
        int connectTimeoutMs,
        int readTimeoutMs,
        String rangeHeader
    ) throws IOException {
        String current = initialUrl;
        for (int hop = 0; hop <= maxRedirects; hop++) {
            URL url = new URL(current);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(connectTimeoutMs);
            conn.setReadTimeout(readTimeoutMs);
            conn.setRequestProperty(
                "User-Agent",
                "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
            );
            conn.setRequestProperty("Accept", "application/vnd.android.package-archive,application/octet-stream,*/*");
            conn.setRequestProperty("Accept-Encoding", "identity");
            if (rangeHeader != null && !rangeHeader.isEmpty()) {
                conn.setRequestProperty("Range", rangeHeader);
            }
            int code = conn.getResponseCode();
            if (
                code == HttpURLConnection.HTTP_MOVED_PERM
                || code == HttpURLConnection.HTTP_MOVED_TEMP
                || code == HttpURLConnection.HTTP_SEE_OTHER
                || code == 307
                || code == 308
            ) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.trim().isEmpty()) {
                    throw new IOException("重定向地址为空");
                }
                current = new URL(url, loc).toString();
                continue;
            }
            return conn;
        }
        throw new IOException("重定向次数过多");
    }

    private static HttpURLConnection openFollowingRedirects(String initialUrl, int maxRedirects) throws IOException {
        return openFollowingRedirects(initialUrl, maxRedirects, 7000, 15000, null);
    }

    private static final class MirrorProbeResult {
        final String url;
        final long latencyMs;
        final boolean reachable;

        MirrorProbeResult(String url, long latencyMs, boolean reachable) {
            this.url = url;
            this.latencyMs = latencyMs;
            this.reachable = reachable;
        }
    }

    /**
     * 并发探测所有候选下载线路（含腾讯 EdgeOne、国内加速镜像及 GitHub 官方原链），
     * 按本机当前网络真实响应耗时排序，避免在被运营商/校园网拦截的单个节点上白白卡死。
     */
    private static List<String> rankMirrorsByLiveProbe(List<String> candidates) {
        if (candidates == null || candidates.size() <= 1) {
            return candidates != null ? new ArrayList<>(candidates) : new ArrayList<>();
        }
        final int n = Math.min(candidates.size(), 6);
        final List<MirrorProbeResult> results = Collections.synchronizedList(new ArrayList<>());
        final CountDownLatch latch = new CountDownLatch(n);
        final ExecutorService pool = Executors.newFixedThreadPool(n);

        for (int i = 0; i < n; i++) {
            final String targetUrl = candidates.get(i);
            pool.execute(() -> {
                long start = System.currentTimeMillis();
                boolean ok = false;
                HttpURLConnection conn = null;
                try {
                    conn = openFollowingRedirects(targetUrl, 5, 3500, 3500, "bytes=0-3");
                    int code = conn.getResponseCode();
                    if (code == HttpURLConnection.HTTP_PARTIAL || code == HttpURLConnection.HTTP_OK) {
                        byte[] head = new byte[4];
                        int filled = 0;
                        try (InputStream in = conn.getInputStream()) {
                            while (filled < 4) {
                                int r = in.read(head, filled, 4 - filled);
                                if (r == -1) break;
                                filled += r;
                            }
                        }
                        if (
                            filled == 4
                            && head[0] == 0x50
                            && head[1] == 0x4B
                            && head[2] == 0x03
                            && head[3] == 0x04
                        ) {
                            ok = true;
                        }
                    }
                } catch (Throwable ignored) {
                    ok = false;
                } finally {
                    if (conn != null) conn.disconnect();
                    long elapsed = System.currentTimeMillis() - start;
                    results.add(new MirrorProbeResult(targetUrl, elapsed, ok));
                    latch.countDown();
                }
            });
        }

        try {
            latch.await(4200L, TimeUnit.MILLISECONDS);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        } finally {
            pool.shutdownNow();
        }

        List<MirrorProbeResult> fast = new ArrayList<>();
        synchronized (results) {
            for (MirrorProbeResult r : results) {
                if (r.reachable) fast.add(r);
            }
        }
        Collections.sort(fast, Comparator.comparingLong(a -> a.latencyMs));

        List<String> ordered = new ArrayList<>();
        for (MirrorProbeResult r : fast) {
            if (!ordered.contains(r.url)) ordered.add(r.url);
        }
        for (String u : candidates) {
            if (!ordered.contains(u)) ordered.add(u);
        }
        return ordered;
    }

    private static String resolveMirrorLabel(String url, int index) {
        if (url.contains("edgeone.gh-proxy.com")) return "腾讯 EdgeOne 加速";
        if (url.contains("hk.gh-proxy.com")) return "香港高速线路";
        if (url.contains("ghfast.top")) return "国内加速线路 1";
        if (url.contains("gh-proxy.com")) return "国内加速线路 2";
        if (url.contains("github.com")) return "GitHub 官方原链";
        return "更新线路 " + (index + 1);
    }

    private static boolean isValidApkFile(File file) {
        if (file == null || !file.exists() || file.length() < 500_000L) return false;
        byte[] head = new byte[4];
        try (FileInputStream fis = new FileInputStream(file)) {
            if (fis.read(head) != 4) return false;
            return head[0] == 0x50 && head[1] == 0x4B && head[2] == 0x03 && head[3] == 0x04;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static void copyFileBytes(File src, File dst) throws IOException {
        try (FileInputStream in = new FileInputStream(src); FileOutputStream out = new FileOutputStream(dst)) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            out.flush();
        }
    }

    private void emitApkProgress(
        String state,
        int percent,
        long downloadedBytes,
        long totalBytes,
        String mirrorLabel,
        String message
    ) {
        try {
            JSObject data = new JSObject();
            data.put("state", state);
            data.put("percent", percent);
            data.put("downloadedBytes", downloadedBytes);
            data.put("totalBytes", totalBytes);
            data.put("mirrorLabel", mirrorLabel);
            data.put("message", message);
            notifyListeners("apkDownloadProgress", data);
        } catch (Throwable ignored) {}
    }

    private static void ensureUpdateNotificationChannels(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (nm.getNotificationChannel(UPDATE_PROGRESS_CHANNEL_ID) == null) {
            NotificationChannel ch = new NotificationChannel(
                UPDATE_PROGRESS_CHANNEL_ID,
                "应用更新下载进度",
                NotificationManager.IMPORTANCE_LOW
            );
            ch.setShowBadge(false);
            ch.setSound(null, null);
            nm.createNotificationChannel(ch);
        }
        if (nm.getNotificationChannel(UPDATE_READY_CHANNEL_ID) == null) {
            NotificationChannel ch = new NotificationChannel(
                UPDATE_READY_CHANNEL_ID,
                "应用更新安装提示",
                NotificationManager.IMPORTANCE_HIGH
            );
            ch.setShowBadge(true);
            nm.createNotificationChannel(ch);
        }
    }

    private static void showUpdateProgressNotification(
        Context ctx,
        String versionLabel,
        String mirrorLabel,
        int percent,
        boolean indeterminate
    ) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            String text = indeterminate
                ? "正在通过" + mirrorLabel + "获取安装包…"
                : mirrorLabel + " · 已下载 " + percent + "%";
            Notification notif = new NotificationCompat.Builder(ctx, UPDATE_PROGRESS_CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("正在下载智慧琴园 " + versionLabel)
                .setContentText(text)
                .setOnlyAlertOnce(true)
                .setOngoing(true)
                .setProgress(100, percent, indeterminate)
                .build();
            nm.notify(UPDATE_NOTIFICATION_ID, notif);
        } catch (Throwable ignored) {}
    }

    private static void showUpdateReadyNotification(Context ctx, File apkFile, String versionLabel) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            Intent install = buildInstallIntent(ctx, apkFile);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                flags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent pi = PendingIntent.getActivity(ctx, 9802, install, flags);
            Notification notif = new NotificationCompat.Builder(ctx, UPDATE_READY_CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("智慧琴园 " + versionLabel + " 已下载完成")
                .setContentText("点击此处立即安装覆盖升级")
                .setAutoCancel(true)
                .setOngoing(false)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setContentIntent(pi)
                .build();
            nm.notify(UPDATE_NOTIFICATION_ID, notif);
        } catch (Throwable ignored) {}
    }

    private static void cancelUpdateNotification(Context ctx) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(UPDATE_NOTIFICATION_ID);
        } catch (Throwable ignored) {}
    }

    private static void showMainToast(Context ctx, String msg) {
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                Toast.makeText(ctx.getApplicationContext(), msg, Toast.LENGTH_LONG).show();
            } catch (Throwable ignored) {}
        });
    }

    private static Intent buildInstallIntent(Context ctx, File apkFile) {
        Uri apkUri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", apkFile);
        Intent install = new Intent(Intent.ACTION_VIEW);
        install.setDataAndType(apkUri, "application/vnd.android.package-archive");
        install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        return install;
    }

    private static void startInstallIntent(Activity activity, Context appCtx, File apkFile) {
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                Intent install = buildInstallIntent(appCtx, apkFile);
                if (activity != null && !activity.isFinishing()) {
                    activity.startActivity(install);
                } else {
                    appCtx.startActivity(install);
                }
            } catch (Throwable ignored) {
                showMainToast(appCtx, "安装包已下载完成，请点击状态栏通知进行安装");
            }
        });
    }

    /**
     * @return true 表示缺少「安装未知应用」权限并已跳转到系统授权页，等待用户返回后自动续装
     */
    private static boolean launchApkInstaller(Activity activity, Context appCtx, File apkFile, String versionLabel) {
        try {
            if (
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !appCtx.getPackageManager().canRequestPackageInstalls()
            ) {
                pendingInstallApkFile = apkFile;
                pendingInstallVersionLabel = versionLabel;
                showMainToast(appCtx, "安装包已就绪，请先开启「允许来自此来源的应用」，返回后将自动安装");
                new Handler(Looper.getMainLooper()).post(() -> {
                    try {
                        Intent perm = new Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + appCtx.getPackageName())
                        );
                        perm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        if (activity != null && !activity.isFinishing()) {
                            activity.startActivity(perm);
                        } else {
                            appCtx.startActivity(perm);
                        }
                    } catch (Throwable ignored) {}
                });
                return true;
            }
            pendingInstallApkFile = null;
            startInstallIntent(activity, appCtx, apkFile);
            return false;
        } catch (Throwable ignored) {
            return false;
        }
    }

    @PluginMethod
    public void openExactAlarmSettings(PluginCall call) {
        Context ctx = getContext();
        boolean opened = false;
        if (ctx != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                Intent intent = new Intent(
                    Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                    Uri.parse("package:" + ctx.getPackageName())
                );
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
        ed.putBoolean("alwaysShowTodayBar", false);
        ed.putString("islandMode", "system-native");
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

    private static Bitmap loadLauncherBitmap(Context ctx) {
        try {
            Bitmap bmp = BitmapFactory.decodeResource(ctx.getResources(), R.mipmap.ic_launcher);
            if (bmp != null) return bmp;
            Drawable d = ContextCompat.getDrawable(ctx, R.mipmap.ic_launcher);
            if (d == null) return null;
            int w = Math.max(96, d.getIntrinsicWidth());
            int h = Math.max(96, d.getIntrinsicHeight());
            Bitmap out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            Canvas c = new Canvas(out);
            d.setBounds(0, 0, w, h);
            d.draw(c);
            return out;
        } catch (Throwable ignored) {
            return null;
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
        Bitmap largeLauncherIcon = loadLauncherBitmap(ctx);
        if (Build.VERSION.SDK_INT >= 36) {
            Notification.Builder b36 = new Notification.Builder(ctx, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_qinyuan)
                .setLargeIcon(largeLauncherIcon)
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
            .setLargeIcon(largeLauncherIcon)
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
