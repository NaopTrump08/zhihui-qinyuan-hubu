package edu.hubu.qinyuan;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.media.AudioManager;
import android.media.AudioPlaybackConfiguration;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.text.TextUtils;
import java.util.Calendar;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 智慧琴园 WakeUp 级 100% 真·系统级灵动岛后台守护服务。
 * 特点：
 * 1. 纯 Java 独立课表计算引擎：保存完整课表与作息后，退出/划掉 App 依然在后台按 30s 精度与精确闹钟自主刷新与切换课程。
 * 2. 零悬浮窗、零遮挡、全系统 UI 原生托管：
 *    - vivo OriginOS 原子岛 / 原子随身听媒体桥接（playbackSpeed = 1.0f 实时推进进度条，绝不抢音频焦点）
 *    - AudioManager 听歌自动感知避让：默认 system-hybrid 模式下检测到听歌立即让出原子岛给音乐，无缝切为系统实况通知栏
 *    - 多厂商系统级实况通知协议（Android 16 Promoted / vivo notification.superx / 小米澎湃焦点岛 / OPPO 流体云 / WakeUp 状态栏倒计时）
 * 3. START_STICKY + stopWithTask="false" + onTaskRemoved 自唤醒 + AlarmManager 精确跨时段唤醒。
 */
public class SystemIslandService extends Service {
    public static final String PREFS_NAME = "hubu_island_daemon_prefs";
    public static final String ACTION_EVALUATE = "edu.hubu.qinyuan.ISLAND_EVALUATE";
    public static final String ACTION_SHOW = "edu.hubu.qinyuan.ISLAND_SHOW";
    public static final String ACTION_DISMISS = "edu.hubu.qinyuan.ISLAND_DISMISS";
    public static final String ACTION_STOP_ALL = "edu.hubu.qinyuan.ISLAND_STOP_ALL";
    public static final String ACTION_COEXISTENCE_CHANGED = "edu.hubu.qinyuan.ISLAND_COEXISTENCE_CHANGED";

    private MediaSession mediaSession;
    private FloatingIslandOverlay floatingOverlay;
    private Bitmap cachedLogoBitmap;
    private AudioManager audioManager;
    private AudioManager.AudioPlaybackCallback audioCallback;
    private boolean lastMusicActive = false;

    private boolean inForeground = false;
    private String lastPostedKey = "";
    private IslandRenderModel currentModel = null;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            evaluateAndRender(true);
        }
    };

    private final Runnable musicRecheckRunnable = new Runnable() {
        @Override
        public void run() {
            boolean occupiedNow = isOtherAppOccupyingIsland();
            if (occupiedNow != lastMusicActive) {
                evaluateAndRender(true);
            }
        }
    };

    private static class IslandRenderModel {
        String slotKey;
        String title;
        String subtitle;
        String teacher;
        String badge;
        String compactTimeText;
        String shortChip;
        String timeRangeText;
        boolean isOngoing;
        boolean isPreview;
        int progressPercent;
        long targetEpochMs;
        long windowStartEpochMs;
        long windowEndEpochMs;
        long nextStateChangeMs;
        boolean silentUpdate;
        String islandMode;
    }

    private static class EvalOutcome {
        IslandRenderModel model;
        long nextWakeAlarmMs;
    }

    private static class CourseHit {
        String name;
        String location;
        String teacher;
        String startTime;
        String endTime;
        int startSection;
        int endSection;
        int dayOffset;
        long startEpochMs;
        long endEpochMs;
    }

    public static String normalizeIslandMode(String mode) {
        if ("floating-island".equals(mode)
            || "system-hybrid".equals(mode)
            || "origin-media".equals(mode)
            || "wakeup-classic".equals(mode)) {
            return mode;
        }
        return "floating-island";
    }

    /**
     * 安全拉起并评估后台灵动岛守护进程。
     */
    public static void startOrEvaluate(Context ctx, String reason) {
        if (ctx == null) return;
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean enabled = prefs.getBoolean("enabled", true);
        if (!enabled) {
            stopServiceAndCancelAlarms(ctx);
            return;
        }

        EvalOutcome preCheck = evaluateScheduleState(ctx);
        if (preCheck.nextWakeAlarmMs > System.currentTimeMillis() + 5000L) {
            scheduleNextAlarm(ctx, preCheck.nextWakeAlarmMs);
        }
        if (preCheck.model == null) {
            // 当前无需展示灵动岛：避免无谓调用 startForegroundService，若服务此前在运行则平滑退出
            Intent stopIntent = new Intent(ctx, SystemIslandService.class);
            stopIntent.setAction(ACTION_STOP_ALL);
            try {
                ctx.startService(stopIntent);
            } catch (Throwable ignored) {}
            return;
        }

        Intent svc = new Intent(ctx, SystemIslandService.class);
        svc.setAction(ACTION_EVALUATE);
        svc.putExtra("reason", reason != null ? reason : "evaluate");
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.startForegroundService(svc);
            } else {
                ctx.startService(svc);
            }
        } catch (Throwable ignored) {
            // 若极少数厂商后台限制无法直接 startForegroundService，降级投递多厂商实况通知
            IslandReminderPlugin.dispatchNotificationOnly(
                ctx,
                preCheck.model.title,
                preCheck.model.subtitle,
                preCheck.model.badge,
                preCheck.model.isOngoing,
                preCheck.model.targetEpochMs,
                preCheck.model.shortChip,
                true
            );
        }
    }

    public static void stopServiceAndCancelAlarms(Context ctx) {
        if (ctx == null) return;
        cancelWakeAlarm(ctx);
        Intent stopIntent = new Intent(ctx, SystemIslandService.class);
        stopIntent.setAction(ACTION_STOP_ALL);
        try {
            ctx.startService(stopIntent);
        } catch (Throwable ignored) {}
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.cancel(IslandReminderPlugin.ISLAND_NOTIFICATION_ID);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        floatingOverlay = new FloatingIslandOverlay(this, new FloatingIslandOverlay.Listener() {
            @Override
            public void onOpenApp() {
                Intent launch = new Intent(SystemIslandService.this, MainActivity.class);
                launch.addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                );
                try {
                    startActivity(launch);
                } catch (Throwable ignored) {}
            }

            @Override
            public void onDismissCurrent() {
                Intent dismiss = new Intent(SystemIslandService.this, SystemIslandService.class);
                dismiss.setAction(ACTION_DISMISS);
                try {
                    startService(dismiss);
                } catch (Throwable ignored) {
                    if (floatingOverlay != null) floatingOverlay.hide();
                }
            }
        });
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioManager != null) {
            audioCallback = new AudioManager.AudioPlaybackCallback() {
                @Override
                public void onPlaybackConfigChanged(List<AudioPlaybackConfiguration> configs) {
                    super.onPlaybackConfigChanged(configs);
                    handler.removeCallbacks(musicRecheckRunnable);
                    // 音乐开始时立即避让（180ms），切歌/暂停时延迟 1.4s 再恢复防闪烁
                    boolean activeNow = isOtherAppOccupyingIsland();
                    handler.postDelayed(musicRecheckRunnable, activeNow ? 180L : 1400L);
                }
            };
            try {
                audioManager.registerAudioPlaybackCallback(audioCallback, handler);
            } catch (Throwable ignored) {
                audioCallback = null;
            }
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_EVALUATE;

        if (ACTION_STOP_ALL.equals(action)) {
            shutdownCleanly();
            return START_NOT_STICKY;
        }

        if (ACTION_COEXISTENCE_CHANGED.equals(action)) {
            handler.removeCallbacks(musicRecheckRunnable);
            if (currentModel != null) {
                renderActiveModel(currentModel);
            } else {
                evaluateAndRender(true);
            }
            return START_STICKY;
        }

        if (ACTION_DISMISS.equals(action)) {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            long previewUntil = prefs.getLong("previewUntilMs", 0L);
            if (previewUntil > System.currentTimeMillis()) {
                prefs.edit().putLong("previewUntilMs", 0L).apply();
            } else if (currentModel != null && currentModel.slotKey != null) {
                prefs.edit().putString("dismissedKey", currentModel.slotKey).apply();
            } else {
                EvalOutcome current = evaluateScheduleState(this);
                if (current.model != null && current.model.slotKey != null) {
                    prefs.edit().putString("dismissedKey", current.model.slotKey).apply();
                }
            }
            lastPostedKey = "";
            evaluateAndRender(false);
            return START_STICKY;
        }

        if (ACTION_SHOW.equals(action) && intent != null) {
            long nowMs = System.currentTimeMillis();
            IslandRenderModel direct = new IslandRenderModel();
            direct.slotKey = "direct_" + nowMs;
            direct.title = safeStr(intent.getStringExtra("title"), "智慧琴园课程提醒");
            direct.subtitle = safeStr(intent.getStringExtra("subtitle"), "");
            direct.badge = safeStr(intent.getStringExtra("badge"), "课前提醒");
            direct.isOngoing = intent.getBooleanExtra("isOngoing", false);
            direct.targetEpochMs = intent.getLongExtra("targetEpochMs", nowMs + 15 * 60_000L);
            direct.windowEndEpochMs = direct.targetEpochMs > nowMs ? direct.targetEpochMs : (nowMs + 15 * 60_000L);
            direct.windowStartEpochMs = nowMs - 60_000L;
            direct.compactTimeText = formatCompactCountdown(direct.targetEpochMs, direct.isOngoing);
            direct.shortChip = safeStr(intent.getStringExtra("shortChip"), direct.compactTimeText);
            direct.progressPercent = 40;
            direct.islandMode = normalizeIslandMode(
                getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).getString("islandMode", "system-hybrid")
            );
            renderActiveModel(direct);
            scheduleNextAlarm(this, nowMs + 60_000L);
            return START_STICKY;
        }

        evaluateAndRender(false);
        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        super.onTaskRemoved(rootIntent);
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean("enabled", true)) {
            return;
        }
        // 在用户划掉最近任务卡片后 1.2 秒投递自唤醒，防止国产系统误杀后台系统级灵动岛
        AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
        if (am != null) {
            Intent revive = new Intent(this, ClassReminderReceiver.class);
            revive.setAction(ClassReminderReceiver.ACTION_REVIVE);
            PendingIntent pi = PendingIntent.getBroadcast(
                this,
                3901,
                revive,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            long triggerAt = SystemClock.elapsedRealtime() + 1200L;
            try {
                boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && canExact) {
                    am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
                } else {
                    am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
                }
            } catch (Throwable ignored) {}
        }
        evaluateAndRender(true);
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(ticker);
        handler.removeCallbacks(musicRecheckRunnable);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioManager != null && audioCallback != null) {
            try {
                audioManager.unregisterAudioPlaybackCallback(audioCallback);
            } catch (Throwable ignored) {}
            audioCallback = null;
        }
        releaseMediaSession();
        if (floatingOverlay != null) {
            floatingOverlay.hide();
        }
        super.onDestroy();
    }

    private void shutdownCleanly() {
        handler.removeCallbacks(ticker);
        handler.removeCallbacks(musicRecheckRunnable);
        releaseMediaSession();
        if (floatingOverlay != null) {
            floatingOverlay.hide();
        }
        stopForegroundCompat();
        stopSelf();
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (currentModel != null) {
            renderActiveModel(currentModel);
        }
    }

    private boolean isExternalMusicPlaying() {
        if (audioManager == null) {
            audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        }
        if (audioManager == null) return false;
        try {
            if (audioManager.isMusicActive()) return true;
            int audioMode = audioManager.getMode();
            if (audioMode == AudioManager.MODE_IN_CALL
                || audioMode == AudioManager.MODE_IN_COMMUNICATION
                || audioMode == AudioManager.MODE_RINGTONE) {
                return true;
            }
        } catch (Throwable ignored) {}
        return false;
    }

    private boolean isOtherAppOccupyingIsland() {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean autoYield = prefs.getBoolean("autoYieldToOtherIslands", true);
        if (!autoYield) return false;
        if (getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE) {
            return true;
        }
        if (isExternalMusicPlaying()) return true;
        return IslandCoexistenceListener.isOtherAppIslandActive();
    }

    private void evaluateAndRender(boolean fromTicker) {
        handler.removeCallbacks(ticker);
        EvalOutcome outcome = evaluateScheduleState(this);

        if (outcome.nextWakeAlarmMs > System.currentTimeMillis() + 5000L) {
            scheduleNextAlarm(this, outcome.nextWakeAlarmMs);
        }

        if (outcome.model == null) {
            if (!fromTicker && !inForeground && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                // 兜底满足 Android startForegroundService 5 秒 SLA，避免退场时抛异常
                Notification stub = IslandReminderPlugin.buildIslandNotification(
                    this, "智慧琴园", "课程提醒待命中", "待机", false, 0L, "待机", true
                );
                int stubType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                    ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                    : 0;
                startForegroundSafely(stub, stubType);
            }
            releaseMediaSession();
            if (floatingOverlay != null) {
                floatingOverlay.hide();
            }
            stopForegroundCompat();
            lastPostedKey = "";
            currentModel = null;
            stopSelf();
            return;
        }

        boolean slotChanged = !TextUtils.equals(lastPostedKey, outcome.model.slotKey);
        outcome.model.silentUpdate = fromTicker || !slotChanged;
        lastPostedKey = outcome.model.slotKey;

        renderActiveModel(outcome.model);

        long delayMs = 30_000L;
        if (outcome.model.nextStateChangeMs > System.currentTimeMillis()) {
            long untilChange = outcome.model.nextStateChangeMs - System.currentTimeMillis() + 500L;
            if (untilChange > 1000L && untilChange < delayMs) {
                delayMs = untilChange;
            }
        }
        handler.postDelayed(ticker, delayMs);
    }

    private void renderActiveModel(IslandRenderModel model) {
        currentModel = model;
        String mode = normalizeIslandMode(model.islandMode);
        lastMusicActive = isOtherAppOccupyingIsland();

        // Android 16 实况通知 / 原子岛（system-hybrid）必须使用非 MediaStyle 的 ProgressStyle/BigText 实况通道，
        // 因为 MediaStyle 会被系统从状态栏实况胶囊（Promoted Live Updates）和部分厂商原子岛降级排除。
        // 仅当用户显式选择 origin-media 时才使用媒体随身听卡片。
        boolean useMediaIsland = "origin-media".equals(mode);

        Notification notification;
        int fgsType = 0;

        if (useMediaIsland) {
            updateMediaSessionState(model);
            notification = buildMediaIslandNotification(model);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                fgsType = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
            }
        } else {
            releaseMediaSession();
            notification = IslandReminderPlugin.buildIslandNotification(
                this,
                model.title,
                model.subtitle,
                model.badge,
                model.isOngoing,
                model.targetEpochMs,
                model.shortChip,
                model.silentUpdate,
                model.progressPercent
            );
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                fgsType = ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE;
            }
        }

        startForegroundSafely(notification, fgsType);

        // 独立顶部悬浮灵动岛：
        // - 在 floating-island（默认）下，只要授予悬浮窗权限就 100% 独立弹出顶部胶囊；
        // - 在 system-hybrid 下，若未获厂商白名单/Android 16 实况授权但已授予悬浮窗权限，也自动以独立悬浮胶囊兜底上岛！
        boolean canOverlay = FloatingIslandOverlay.canDrawOverlays(this);
        boolean wantsOverlay = "floating-island".equals(mode)
            || ("system-hybrid".equals(mode)
                && !IslandReminderPlugin.canPostPromotedNotifications(this)
                && !IslandReminderPlugin.hasXiaomiFocusPermission(this));

        if (floatingOverlay != null) {
            boolean shouldYield = lastMusicActive && !model.isPreview;
            if (canOverlay && wantsOverlay && !shouldYield) {
                SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                FloatingIslandOverlay.Payload p = new FloatingIslandOverlay.Payload();
                p.slotKey = model.slotKey;
                p.title = model.title;
                p.subtitle = model.subtitle;
                p.badge = model.badge;
                p.compactTimeText = model.compactTimeText;
                p.shortChip = model.shortChip;
                p.isOngoing = model.isOngoing;
                p.isPreview = model.isPreview;
                p.progressPercent = model.progressPercent;
                p.offsetXDp = prefs.getInt("islandOffsetXDp", 0);
                p.offsetYDp = prefs.getInt("islandOffsetYDp", 0);
                floatingOverlay.showOrUpdate(p, !model.silentUpdate || model.isPreview);
            } else {
                floatingOverlay.hide();
            }
        }
    }

    private void startForegroundSafely(Notification notification, int preferredType) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && preferredType != 0) {
                startForeground(IslandReminderPlugin.ISLAND_NOTIFICATION_ID, notification, preferredType);
            } else {
                startForeground(IslandReminderPlugin.ISLAND_NOTIFICATION_ID, notification);
            }
            inForeground = true;
        } catch (Throwable primaryErr) {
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
                inForeground = true;
            } catch (Throwable fallbackErr) {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null && IslandReminderPlugin.hasNotificationPermission(this)) {
                    nm.notify(IslandReminderPlugin.ISLAND_NOTIFICATION_ID, notification);
                }
            }
        }
    }

    private void updateMediaSessionState(IslandRenderModel model) {
        try {
            if (mediaSession == null) {
                mediaSession = new MediaSession(this, "ZhihuiQinyuanIsland");
                mediaSession.setCallback(new MediaSession.Callback() {
                    @Override
                    public void onStop() {
                        Intent dismiss = new Intent(SystemIslandService.this, SystemIslandService.class);
                        dismiss.setAction(ACTION_DISMISS);
                        startService(dismiss);
                    }

                    @Override
                    public void onPause() {
                        evaluateAndRender(true);
                    }

                    @Override
                    public void onPlay() {
                        evaluateAndRender(true);
                    }
                });
            }
            if (!mediaSession.isActive()) {
                mediaSession.setActive(true);
            }

            long nowMs = System.currentTimeMillis();
            long winStart = model.windowStartEpochMs > 0L ? model.windowStartEpochMs : (nowMs - 60_000L);
            long winEnd = model.windowEndEpochMs > winStart ? model.windowEndEpochMs : (nowMs + 15 * 60_000L);
            long durationMs = Math.max(60_000L, winEnd - winStart);
            long posMs = Math.max(0L, Math.min(durationMs - 1000L, nowMs - winStart));

            String mediaTitle = model.shortChip + " · " + model.title;
            String mediaArtist = TextUtils.isEmpty(model.subtitle) ? "智慧琴园课程守护" : model.subtitle;

            if (cachedLogoBitmap == null) {
                cachedLogoBitmap = BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher);
            }

            MediaMetadata.Builder meta = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, mediaTitle)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, mediaArtist)
                .putString(MediaMetadata.METADATA_KEY_ALBUM, "智慧琴园 · " + model.badge)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs);
            if (cachedLogoBitmap != null) {
                meta.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, cachedLogoBitmap);
            }
            mediaSession.setMetadata(meta.build());

            // 关键：playbackSpeed = 1.0f 才能被 OriginOS 原子岛识别为实时活动会话并持续推进进度条（不抢音频焦点）
            PlaybackState pb = new PlaybackState.Builder()
                .setActions(
                    PlaybackState.ACTION_PLAY
                        | PlaybackState.ACTION_PAUSE
                        | PlaybackState.ACTION_PLAY_PAUSE
                        | PlaybackState.ACTION_STOP
                )
                .setState(PlaybackState.STATE_PLAYING, posMs, 1.0f)
                .build();
            mediaSession.setPlaybackState(pb);
        } catch (Throwable ignored) {}
    }

    private void releaseMediaSession() {
        if (mediaSession != null) {
            try {
                mediaSession.setActive(false);
                mediaSession.release();
            } catch (Throwable ignored) {}
            mediaSession = null;
        }
    }

    private Notification buildMediaIslandNotification(IslandRenderModel model) {
        IslandReminderPlugin.ensureChannel(this);

        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentPending = PendingIntent.getActivity(
            this,
            100,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent dismissIntent = new Intent(this, SystemIslandService.class);
        dismissIntent.setAction(ACTION_DISMISS);
        PendingIntent dismissPending = PendingIntent.getService(
            this,
            101,
            dismissIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String displayTitle = "[" + model.badge + "] " + model.title;
        Bundle extras = IslandReminderPlugin.buildOemExtras(
            this,
            displayTitle,
            model.subtitle,
            model.badge,
            model.shortChip,
            model.silentUpdate,
            contentPending
        );

        if (cachedLogoBitmap == null) {
            cachedLogoBitmap = BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher);
        }

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, IslandReminderPlugin.CHANNEL_ID)
            : new Notification.Builder(this);

        builder.setSmallIcon(R.drawable.ic_stat_qinyuan)
            .setLargeIcon(cachedLogoBitmap)
            .setContentTitle(model.shortChip + " · " + model.title)
            .setContentText(model.subtitle)
            .setSubText(model.badge)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setColor(0xFF0B7050)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setContentIntent(contentPending)
            .setDeleteIntent(dismissPending)
            .setExtras(extras);

        if (model.targetEpochMs > System.currentTimeMillis()) {
            builder.setWhen(model.targetEpochMs).setShowWhen(true).setUsesChronometer(true);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                builder.setChronometerCountDown(true);
            }
        } else {
            builder.setWhen(System.currentTimeMillis()).setShowWhen(true);
        }

        Notification.Action openAction = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? new Notification.Action.Builder(
                Icon.createWithResource(this, R.drawable.ic_island_open),
                "打开课表",
                contentPending
            ).build()
            : new Notification.Action.Builder(
                R.drawable.ic_island_open,
                "打开课表",
                contentPending
            ).build();
        Notification.Action dismissAction = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? new Notification.Action.Builder(
                Icon.createWithResource(this, R.drawable.ic_island_close),
                "本节收起",
                dismissPending
            ).build()
            : new Notification.Action.Builder(
                R.drawable.ic_island_close,
                "本节收起",
                dismissPending
            ).build();
        builder.addAction(openAction);
        builder.addAction(dismissAction);

        if (mediaSession != null) {
            Notification.MediaStyle mediaStyle = new Notification.MediaStyle()
                .setMediaSession(mediaSession.getSessionToken())
                .setShowActionsInCompactView(0, 1);
            builder.setStyle(mediaStyle);
        }

        return builder.build();
    }

    private void stopForegroundCompat() {
        inForeground = false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
    }

    /**
     * 纯 Java 自主课表引擎：脱离 WebView 实时计算当前正在上 / 即将上课 / 今日后续课程。
     */
    private static EvalOutcome evaluateScheduleState(Context ctx) {
        EvalOutcome outcome = new EvalOutcome();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!prefs.getBoolean("enabled", true)) {
            return outcome;
        }

        long nowMs = System.currentTimeMillis();
        int leadMinutes = Math.max(1, prefs.getInt("leadMinutes", 15));
        boolean showOngoing = prefs.getBoolean("showOngoingCountdown", true);
        boolean alwaysShowTodayBar = prefs.getBoolean("alwaysShowTodayBar", true);
        String islandMode = normalizeIslandMode(prefs.getString("islandMode", "floating-island"));
        String dismissedKey = prefs.getString("dismissedKey", "");

        // 1. 优先响应用户在设置页触发的 3 分钟真系统预览
        long previewUntil = prefs.getLong("previewUntilMs", 0L);
        if (previewUntil > nowMs) {
            String previewStr = prefs.getString("previewJson", "");
            if (!TextUtils.isEmpty(previewStr)) {
                try {
                    JSONObject p = new JSONObject(previewStr);
                    String name = p.optString("courseName", "高等数学 A(上)");
                    String loc = p.optString("location", "教三 302");
                    String teacher = p.optString("teacher", "");
                    String startTime = p.optString("startTime", "08:00");
                    String endTime = p.optString("endTime", "09:40");
                    boolean isOngoing = p.optBoolean("isOngoing", false);
                    long startEpoch = p.optLong("startEpochMs", nowMs - 10 * 60_000L);
                    long targetMs = p.optLong("targetTimestamp", nowMs + leadMinutes * 60_000L);
                    long effectiveTarget = targetMs > nowMs ? targetMs : (nowMs + leadMinutes * 60_000L);
                    long effMs = effectiveTarget > nowMs ? effectiveTarget : (nowMs + leadMinutes * 60_000L);
                    int remainMins = (int) Math.max(1L, (effMs - nowMs + 30_000L) / 60_000L);
                    String remain = formatMinutesRemain(remainMins);

                    IslandRenderModel m = new IslandRenderModel();
                    m.slotKey = "preview_" + previewUntil;
                    m.title = name;
                    m.teacher = teacher;
                    m.badge = isOngoing ? "正在上课 · 预览" : "即将上课 · 预览";
                    m.compactTimeText = isOngoing ? ("距下课 " + remain) : (remain + "后上课");
                    m.shortChip = formatShortChipText(remainMins, isOngoing, 0);
                    m.timeRangeText = startTime + "-" + endTime;
                    m.subtitle = buildSubtitle(loc, startTime, endTime, teacher, "");
                    m.isOngoing = isOngoing;
                    m.isPreview = true;
                    m.progressPercent = isOngoing ? 45 : 30;
                    m.targetEpochMs = effectiveTarget;
                    m.windowEndEpochMs = effectiveTarget;
                    m.windowStartEpochMs = isOngoing && startEpoch > 0L && startEpoch < effectiveTarget
                        ? startEpoch
                        : Math.min(nowMs - 60_000L, effectiveTarget - leadMinutes * 60_000L);
                    m.nextStateChangeMs = previewUntil;
                    m.islandMode = islandMode;

                    outcome.model = m;
                    outcome.nextWakeAlarmMs = previewUntil + 500L;
                    return outcome;
                } catch (Exception ignored) {}
            }
        }

        // 2. 读取完整课表数据（优先 daemon prefs，兜底读取桌面小组件存储）
        String semesterStart = prefs.getString("semesterStartMonday", "");
        int maxWeeks = prefs.getInt("maxWeeks", 20);
        int fallbackWeek = prefs.getInt("currentWeek", 1);
        String bellsStr = prefs.getString("bellScheduleJson", "");
        String coursesStr = prefs.getString("coursesJson", "");

        if (TextUtils.isEmpty(coursesStr)) {
            SharedPreferences wPrefs = ctx.getSharedPreferences(ScheduleWidgetPlugin.PREFS_NAME, Context.MODE_PRIVATE);
            String payload = wPrefs.getString(ScheduleWidgetPlugin.KEY_PAYLOAD, "");
            if (!TextUtils.isEmpty(payload)) {
                try {
                    JSONObject wJson = new JSONObject(payload);
                    if (TextUtils.isEmpty(semesterStart)) {
                        semesterStart = wJson.optString("semesterStartMonday", "");
                    }
                    maxWeeks = wJson.optInt("maxWeeks", maxWeeks);
                    fallbackWeek = wJson.optInt("currentWeek", fallbackWeek);
                    if (TextUtils.isEmpty(bellsStr) && wJson.has("bellSchedule")) {
                        bellsStr = wJson.optJSONArray("bellSchedule").toString();
                    }
                    if (wJson.has("courses")) {
                        coursesStr = wJson.optJSONArray("courses").toString();
                    }
                } catch (Exception ignored) {}
            }
        }

        if (TextUtils.isEmpty(coursesStr)) {
            return outcome;
        }

        Map<Integer, String[]> bellMap = new HashMap<>();
        try {
            if (!TextUtils.isEmpty(bellsStr)) {
                JSONArray bArr = new JSONArray(bellsStr);
                for (int i = 0; i < bArr.length(); i++) {
                    JSONObject b = bArr.optJSONObject(i);
                    if (b != null) {
                        bellMap.put(
                            b.optInt("section", i + 1),
                            new String[]{b.optString("startTime", "08:00"), b.optString("endTime", "08:45")}
                        );
                    }
                }
            }
        } catch (Exception ignored) {}

        JSONArray coursesArr;
        try {
            coursesArr = new JSONArray(coursesStr);
        } catch (Exception e) {
            return outcome;
        }

        Calendar cal = Calendar.getInstance();
        int calDow = cal.get(Calendar.DAY_OF_WEEK);
        int isoToday = calDow == Calendar.SUNDAY ? 7 : (calDow - 1);
        int currentWeek = calculateWeekNumber(semesterStart, maxWeeks, fallbackWeek);

        CourseHit ongoing = null;
        CourseHit upcoming = null;

        for (int offset = 0; offset < 7; offset++) {
            int day = ((isoToday - 1 + offset) % 7) + 1;
            int courseWeek = currentWeek + ((isoToday - 1 + offset) / 7);
            if (courseWeek < 1 || courseWeek > Math.max(1, maxWeeks)) continue;

            for (int i = 0; i < coursesArr.length(); i++) {
                JSONObject c = coursesArr.optJSONObject(i);
                if (c == null || c.optInt("dayOfWeek", 0) != day) continue;
                if (!weeksContain(c.optJSONArray("weeks"), courseWeek)) continue;

                int ss = c.optInt("startSection", 1);
                int es = c.optInt("endSection", ss);
                String[] sBell = bellMap.get(ss);
                String[] eBell = bellMap.get(es);
                String startTime = sBell != null ? sBell[0] : "08:00";
                String endTime = eBell != null ? eBell[1] : "09:40";

                long startEpoch = clockOffsetMillis(cal, offset, startTime);
                long endEpoch = clockOffsetMillis(cal, offset, endTime);
                if (endEpoch <= startEpoch) {
                    endEpoch = startEpoch + 45 * 60_000L;
                }

                if (endEpoch <= nowMs) continue;

                if (offset == 0 && nowMs >= startEpoch && nowMs < endEpoch) {
                    if (ongoing == null || startEpoch < ongoing.startEpochMs) {
                        ongoing = new CourseHit();
                        ongoing.name = c.optString("name", "");
                        ongoing.location = c.optString("location", "");
                        ongoing.teacher = c.optString("teacher", "");
                        ongoing.startTime = startTime;
                        ongoing.endTime = endTime;
                        ongoing.startSection = ss;
                        ongoing.endSection = es;
                        ongoing.dayOffset = 0;
                        ongoing.startEpochMs = startEpoch;
                        ongoing.endEpochMs = endEpoch;
                    }
                    continue;
                }

                if (startEpoch > nowMs) {
                    if (upcoming == null || startEpoch < upcoming.startEpochMs) {
                        upcoming = new CourseHit();
                        upcoming.name = c.optString("name", "");
                        upcoming.location = c.optString("location", "");
                        upcoming.teacher = c.optString("teacher", "");
                        upcoming.startTime = startTime;
                        upcoming.endTime = endTime;
                        upcoming.startSection = ss;
                        upcoming.endSection = es;
                        upcoming.dayOffset = offset;
                        upcoming.startEpochMs = startEpoch;
                        upcoming.endEpochMs = endEpoch;
                    }
                }
            }
        }

        // 优先展示正在上课下课倒计时
        if (ongoing != null && showOngoing) {
            String key = "ongoing_" + ongoing.name + "_" + ongoing.startEpochMs;
            int leftMins = (int) Math.max(1L, (ongoing.endEpochMs - nowMs + 30_000L) / 60_000L);
            long totalSpan = Math.max(1L, ongoing.endEpochMs - ongoing.startEpochMs);
            int pct = (int) Math.min(100L, Math.max(4L, ((nowMs - ongoing.startEpochMs) * 100L) / totalSpan));
            outcome.nextWakeAlarmMs = ongoing.endEpochMs + 1000L;

            if (!key.equals(dismissedKey)) {
                IslandRenderModel m = new IslandRenderModel();
                m.slotKey = key;
                m.title = ongoing.name;
                m.teacher = ongoing.teacher;
                m.badge = "正在上课";
                m.compactTimeText = "距下课 " + formatMinutesRemain(leftMins);
                m.shortChip = formatShortChipText(leftMins, true, 0);
                m.timeRangeText = ongoing.startTime + "-" + ongoing.endTime;
                m.subtitle = buildSubtitle(ongoing.location, ongoing.startTime, ongoing.endTime, ongoing.teacher, "");
                m.isOngoing = true;
                m.isPreview = false;
                m.progressPercent = pct;
                m.targetEpochMs = ongoing.endEpochMs;
                m.windowStartEpochMs = ongoing.startEpochMs;
                m.windowEndEpochMs = ongoing.endEpochMs;
                m.nextStateChangeMs = ongoing.endEpochMs + 1000L;
                m.islandMode = islandMode;
                outcome.model = m;
                return outcome;
            }
        }

        // 其次展示即将上课或 WakeUp 全天常驻（仅限今日或明日课程，绝不跨天长期挂“5天后”）
        if (upcoming != null) {
            int untilMins = (int) Math.max(1L, (upcoming.startEpochMs - nowMs + 30_000L) / 60_000L);
            boolean inLeadWindow = untilMins <= leadMinutes;
            long leadTriggerMs = upcoming.startEpochMs - leadMinutes * 60_000L;
            boolean withinWakeUpPersistentWindow = alwaysShowTodayBar && upcoming.dayOffset <= 1;

            if (inLeadWindow) {
                outcome.nextWakeAlarmMs = upcoming.startEpochMs + 1000L;
            } else if (alwaysShowTodayBar && upcoming.dayOffset >= 2) {
                long eveBeforeMs = clockOffsetMillis(cal, upcoming.dayOffset - 1, "19:30");
                outcome.nextWakeAlarmMs = (eveBeforeMs > nowMs + 5000L)
                    ? Math.min(leadTriggerMs, eveBeforeMs)
                    : leadTriggerMs;
            } else {
                outcome.nextWakeAlarmMs = leadTriggerMs;
            }

            if (inLeadWindow || withinWakeUpPersistentWindow) {
                String key = "upcoming_" + upcoming.name + "_" + upcoming.startEpochMs;
                if (!key.equals(dismissedKey)) {
                    String prefix = upcoming.dayOffset == 1 ? "明天 " : "";
                    String remainStr = formatMinutesRemain(untilMins);

                    IslandRenderModel m = new IslandRenderModel();
                    m.slotKey = key;
                    m.title = upcoming.name;
                    m.teacher = upcoming.teacher;
                    m.badge = inLeadWindow
                        ? "即将上课"
                        : (upcoming.dayOffset == 0 ? "今日下节" : "明日首节");
                    m.compactTimeText = prefix + remainStr + "后上课";
                    m.shortChip = formatShortChipText(untilMins, false, upcoming.dayOffset);
                    m.timeRangeText = upcoming.startTime + "-" + upcoming.endTime;
                    m.subtitle = buildSubtitle(upcoming.location, upcoming.startTime, upcoming.endTime, upcoming.teacher, "");
                    m.isOngoing = false;
                    m.isPreview = false;
                    m.progressPercent = inLeadWindow
                        ? Math.max(6, Math.min(100, Math.round(((leadMinutes - untilMins) * 100f) / Math.max(1, leadMinutes))))
                        : 12;
                    m.targetEpochMs = upcoming.startEpochMs;
                    m.windowEndEpochMs = upcoming.startEpochMs;
                    m.windowStartEpochMs = Math.min(nowMs - 60_000L, upcoming.startEpochMs - leadMinutes * 60_000L);
                    m.nextStateChangeMs = inLeadWindow ? (upcoming.startEpochMs + 1000L) : leadTriggerMs;
                    m.islandMode = islandMode;
                    outcome.model = m;
                    return outcome;
                }
            }
        }

        return outcome;
    }

    private static void scheduleNextAlarm(Context ctx, long triggerAtMs) {
        if (ctx == null || triggerAtMs <= System.currentTimeMillis() + 1000L) return;
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        Intent intent = new Intent(ctx, ClassReminderReceiver.class);
        intent.setAction(ClassReminderReceiver.ACTION_ALARM_EVALUATE);
        PendingIntent pi = PendingIntent.getBroadcast(
            ctx,
            3900,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        try {
            boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && canExact) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            } else {
                am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            }
        } catch (Throwable ignored) {}
    }

    private static void cancelWakeAlarm(Context ctx) {
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        for (int reqCode : new int[]{3900, 3901}) {
            Intent intent = new Intent(ctx, ClassReminderReceiver.class);
            intent.setAction(reqCode == 3900 ? ClassReminderReceiver.ACTION_ALARM_EVALUATE : ClassReminderReceiver.ACTION_REVIVE);
            PendingIntent pi = PendingIntent.getBroadcast(
                ctx,
                reqCode,
                intent,
                PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE
            );
            if (pi != null) {
                am.cancel(pi);
                pi.cancel();
            }
        }
    }

    private static long clockOffsetMillis(Calendar base, int dayOffset, String hhmm) {
        int hh = 8;
        int mm = 0;
        if (!TextUtils.isEmpty(hhmm)) {
            String[] parts = hhmm.split(":");
            try {
                if (parts.length >= 2) {
                    hh = Integer.parseInt(parts[0].trim());
                    mm = Integer.parseInt(parts[1].trim());
                }
            } catch (Exception ignored) {}
        }
        Calendar c = (Calendar) base.clone();
        c.add(Calendar.DAY_OF_MONTH, dayOffset);
        c.set(Calendar.HOUR_OF_DAY, hh);
        c.set(Calendar.MINUTE, mm);
        c.set(Calendar.SECOND, 0);
        c.set(Calendar.MILLISECOND, 0);
        return c.getTimeInMillis();
    }

    private static int calculateWeekNumber(String startMonday, int maxWeeks, int fallback) {
        if (!TextUtils.isEmpty(startMonday)) {
            String[] parts = startMonday.split("-");
            if (parts.length == 3) {
                try {
                    Calendar start = Calendar.getInstance();
                    start.set(Integer.parseInt(parts[0]), Integer.parseInt(parts[1]) - 1, Integer.parseInt(parts[2]), 0, 0, 0);
                    start.set(Calendar.MILLISECOND, 0);
                    Calendar today = Calendar.getInstance();
                    today.set(Calendar.HOUR_OF_DAY, 0);
                    today.set(Calendar.MINUTE, 0);
                    today.set(Calendar.SECOND, 0);
                    today.set(Calendar.MILLISECOND, 0);
                    long diffDays = Math.round((today.getTimeInMillis() - start.getTimeInMillis()) / 86_400_000.0);
                    if (diffDays < 0L) return 1;
                    int wk = (int) (diffDays / 7L) + 1;
                    return Math.min(Math.max(wk, 1), Math.max(1, maxWeeks));
                } catch (Exception ignored) {}
            }
        }
        return Math.max(1, fallback);
    }

    private static boolean weeksContain(JSONArray weeks, int targetWeek) {
        if (weeks == null) return false;
        for (int i = 0; i < weeks.length(); i++) {
            if (weeks.optInt(i) == targetWeek) return true;
        }
        return false;
    }

    private static String formatCompactCountdown(long targetEpochMs, boolean isOngoing) {
        if (targetEpochMs <= System.currentTimeMillis()) {
            return isOngoing ? "即将下课" : "即将上课";
        }
        int mins = (int) Math.max(1L, (targetEpochMs - System.currentTimeMillis() + 30_000L) / 60_000L);
        return formatMinutesRemain(mins);
    }

    private static String formatMinutesRemain(int mins) {
        if (mins <= 0) return "1分";
        int days = mins / 1440;
        int hours = (mins % 1440) / 60;
        int m = mins % 60;
        if (days == 0 && hours == 0) return m + "分";
        StringBuilder sb = new StringBuilder();
        if (days > 0) sb.append(days).append("天");
        if (hours > 0) sb.append(hours).append("小时");
        if (m > 0 && days == 0) sb.append(m).append("分");
        return sb.toString();
    }

    private static String formatShortChipText(int mins, boolean isOngoing, int dayOffset) {
        int safeMins = Math.max(1, mins);
        if (safeMins < 60) {
            return isOngoing ? ("剩" + safeMins + "分") : (safeMins + "分后");
        }
        int hours = safeMins / 60;
        int m = safeMins % 60;
        if (dayOffset >= 1) {
            return hours >= 10 ? ("明" + hours + "h") : ("明" + hours + "h+");
        }
        return hours + "h" + (m > 0 ? (m + "m") : "");
    }

    private static String buildSubtitle(
        String location,
        String startTime,
        String endTime,
        String teacher,
        String tail
    ) {
        StringBuilder sb = new StringBuilder();
        if (!TextUtils.isEmpty(location)) sb.append("@").append(location);
        if (!TextUtils.isEmpty(startTime)) {
            if (sb.length() > 0) sb.append(" · ");
            sb.append(startTime);
            if (!TextUtils.isEmpty(endTime)) sb.append("-").append(endTime);
        }
        if (!TextUtils.isEmpty(teacher)) {
            if (sb.length() > 0) sb.append(" · ");
            sb.append(teacher);
        }
        if (!TextUtils.isEmpty(tail)) {
            if (sb.length() > 0) sb.append(" · ");
            sb.append(tail);
        }
        return sb.toString();
    }

    private static String safeStr(String value, String fallback) {
        return value != null ? value : fallback;
    }
}
