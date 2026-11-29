package edu.hubu.qinyuan;

import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.app.NotificationCompat;

/**
 * 系统级灵动岛 ForegroundService + 悬浮胶囊窗口（TYPE_APPLICATION_OVERLAY）。
 * - 当授予悬浮窗权限时，在系统状态栏顶部（跨桌面与所有 App）展示实时灵动岛胶囊，支持点击展开/收起及跳转课表。
 * - 同时携带原生通知 + 多厂商（Android 16 Promoted Ongoing / 小米澎湃焦点 / OPPO 流体云）扩展字段，保证无悬浮窗权限时仍可在通知栏与系统胶囊生效。
 */
public class SystemIslandService extends Service {
    public static final String ACTION_SHOW = "edu.hubu.qinyuan.ISLAND_SHOW";
    public static final String ACTION_DISMISS = "edu.hubu.qinyuan.ISLAND_DISMISS";

    private WindowManager windowManager;
    private View overlayView;
    private WindowManager.LayoutParams overlayParams;

    private LinearLayout compactRow;
    private LinearLayout expandedBox;
    private View indicatorDot;
    private TextView compactBadgeView;
    private TextView compactTitleView;
    private TextView compactTimeView;

    private TextView expBadgeView;
    private TextView expTitleView;
    private TextView expSubtitleView;
    private TextView expTimeView;

    private boolean isExpanded = false;
    private String currentTitle = "";
    private String currentSubtitle = "";
    private String currentBadge = "即将上课";
    private boolean currentOngoing = false;
    private long currentTargetEpochMs = 0L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            updateTimeViews();
            if (currentTargetEpochMs > 0L) {
                handler.postDelayed(this, 15000L);
            }
        }
    };

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_DISMISS.equals(intent.getAction())) {
            removeOverlay();
            stopForegroundCompat();
            stopSelf();
            return START_NOT_STICKY;
        }

        if (intent != null) {
            currentTitle = safeStr(intent.getStringExtra("title"), "智慧琴园课程提醒");
            currentSubtitle = safeStr(intent.getStringExtra("subtitle"), "");
            currentBadge = safeStr(intent.getStringExtra("badge"), "课前提醒");
            currentOngoing = intent.getBooleanExtra("isOngoing", false);
            currentTargetEpochMs = intent.getLongExtra("targetEpochMs", 0L);
        }

        Notification notification = IslandReminderPlugin.buildIslandNotification(
            this,
            currentTitle,
            currentSubtitle,
            currentBadge,
            currentOngoing,
            currentTargetEpochMs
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
            // 若后台启动 FGS 受限，仍通过普通通知与悬浮窗兜底
            IslandReminderPlugin.dispatchNotificationOnly(
                this,
                currentTitle,
                currentSubtitle,
                currentBadge,
                currentOngoing,
                currentTargetEpochMs
            );
        }

        if (canDrawOverlay(this)) {
            showOrUpdateOverlay();
        } else {
            removeOverlay();
        }

        handler.removeCallbacks(ticker);
        if (currentTargetEpochMs > 0L) {
            handler.postDelayed(ticker, 15000L);
        }

        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(ticker);
        removeOverlay();
        super.onDestroy();
    }

    public static boolean canDrawOverlay(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            return true;
        }
        return Settings.canDrawOverlays(context);
    }

    private void stopForegroundCompat() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
    }

    private void showOrUpdateOverlay() {
        if (windowManager == null) {
            windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        }
        if (windowManager == null) {
            return;
        }

        if (overlayView == null) {
            buildOverlayView();
            int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

            overlayParams = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                type,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                    | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                    | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT
            );
            overlayParams.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
            overlayParams.y = dp(8);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                overlayParams.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            }
            try {
                windowManager.addView(overlayView, overlayParams);
            } catch (Throwable ignored) {
                overlayView = null;
                return;
            }
        }

        bindOverlayData();
    }

    private void buildOverlayView() {
        FrameLayout root = new FrameLayout(this);

        LinearLayout capsule = new LinearLayout(this);
        capsule.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable capsuleBg = new GradientDrawable();
        capsuleBg.setColor(Color.parseColor("#EE0A111D"));
        capsuleBg.setCornerRadius(dp(24));
        capsuleBg.setStroke(dp(1), Color.parseColor("#38FFFFFF"));
        capsule.setBackground(capsuleBg);
        capsule.setElevation(dp(14));
        capsule.setPadding(dp(14), dp(8), dp(14), dp(8));

        // 1. 紧凑形态行
        compactRow = new LinearLayout(this);
        compactRow.setOrientation(LinearLayout.HORIZONTAL);
        compactRow.setGravity(Gravity.CENTER_VERTICAL);

        indicatorDot = new View(this);
        LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dp(8), dp(8));
        dotLp.setMarginEnd(dp(8));
        compactRow.addView(indicatorDot, dotLp);

        compactBadgeView = new TextView(this);
        compactBadgeView.setTextSize(11);
        compactBadgeView.setTypeface(Typeface.DEFAULT_BOLD);
        compactBadgeView.setTextColor(Color.parseColor("#6EE7B7"));
        LinearLayout.LayoutParams badgeLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        badgeLp.setMarginEnd(dp(7));
        compactRow.addView(compactBadgeView, badgeLp);

        compactTitleView = new TextView(this);
        compactTitleView.setTextSize(12.5f);
        compactTitleView.setTypeface(Typeface.DEFAULT_BOLD);
        compactTitleView.setTextColor(Color.WHITE);
        compactTitleView.setSingleLine(true);
        compactTitleView.setEllipsize(TextUtils.TruncateAt.END);
        compactTitleView.setMaxWidth(dp(158));
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        titleLp.setMarginEnd(dp(8));
        compactRow.addView(compactTitleView, titleLp);

        compactTimeView = new TextView(this);
        compactTimeView.setTextSize(11.5f);
        compactTimeView.setTypeface(Typeface.DEFAULT_BOLD);
        compactTimeView.setTextColor(Color.parseColor("#D1FAE5"));
        compactRow.addView(compactTimeView);

        capsule.addView(compactRow);

        // 2. 展开形态卡片
        expandedBox = new LinearLayout(this);
        expandedBox.setOrientation(LinearLayout.VERTICAL);
        expandedBox.setVisibility(View.GONE);
        expandedBox.setMinimumWidth(dp(286));

        LinearLayout topExpRow = new LinearLayout(this);
        topExpRow.setOrientation(LinearLayout.HORIZONTAL);
        topExpRow.setGravity(Gravity.CENTER_VERTICAL);

        expBadgeView = new TextView(this);
        expBadgeView.setTextSize(11);
        expBadgeView.setTypeface(Typeface.DEFAULT_BOLD);
        expBadgeView.setPadding(dp(8), dp(3), dp(8), dp(3));
        topExpRow.addView(expBadgeView);

        View spacer = new View(this);
        topExpRow.addView(spacer, new LinearLayout.LayoutParams(0, 1, 1f));

        expTimeView = new TextView(this);
        expTimeView.setTextSize(12);
        expTimeView.setTypeface(Typeface.DEFAULT_BOLD);
        expTimeView.setTextColor(Color.parseColor("#6EE7B7"));
        topExpRow.addView(expTimeView);
        expandedBox.addView(topExpRow);

        expTitleView = new TextView(this);
        expTitleView.setTextSize(15);
        expTitleView.setTypeface(Typeface.DEFAULT_BOLD);
        expTitleView.setTextColor(Color.WHITE);
        expTitleView.setPadding(0, dp(8), 0, dp(2));
        expandedBox.addView(expTitleView);

        expSubtitleView = new TextView(this);
        expSubtitleView.setTextSize(12);
        expSubtitleView.setTextColor(Color.parseColor("#CBD5E1"));
        expandedBox.addView(expSubtitleView);

        LinearLayout actionRow = new LinearLayout(this);
        actionRow.setOrientation(LinearLayout.HORIZONTAL);
        actionRow.setPadding(0, dp(10), 0, dp(2));

        TextView openBtn = createActionPill("打开课表", "#0B7050", Color.WHITE);
        openBtn.setOnClickListener(v -> {
            Intent launch = new Intent(this, MainActivity.class);
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            startActivity(launch);
            isExpanded = false;
            updateExpansionState();
        });
        LinearLayout.LayoutParams openLp = new LinearLayout.LayoutParams(
            0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f
        );
        openLp.setMarginEnd(dp(8));
        actionRow.addView(openBtn, openLp);

        TextView closeBtn = createActionPill("收起隐藏", "#26FFFFFF", Color.parseColor("#E2E8F0"));
        closeBtn.setOnClickListener(v -> {
            Intent dismiss = new Intent(this, SystemIslandService.class);
            dismiss.setAction(ACTION_DISMISS);
            startService(dismiss);
        });
        LinearLayout.LayoutParams closeLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT
        );
        actionRow.addView(closeBtn, closeLp);

        expandedBox.addView(actionRow);
        capsule.addView(expandedBox);

        // 支持点击切换展开，以及上滑手势收起 / 微调纵向位置
        final float[] touchStart = new float[3]; // x, y, initialY
        final boolean[] dragging = new boolean[1];
        capsule.setOnTouchListener((v, event) -> {
            switch (event.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    touchStart[0] = event.getRawX();
                    touchStart[1] = event.getRawY();
                    touchStart[2] = overlayParams != null ? overlayParams.y : dp(8);
                    dragging[0] = false;
                    return true;
                case MotionEvent.ACTION_MOVE:
                    float dy = event.getRawY() - touchStart[1];
                    float dx = event.getRawX() - touchStart[0];
                    if (Math.abs(dy) > dp(8) || Math.abs(dx) > dp(8)) {
                        dragging[0] = true;
                        if (overlayParams != null && windowManager != null) {
                            overlayParams.y = Math.max(dp(2), (int) (touchStart[2] + dy));
                            try {
                                windowManager.updateViewLayout(overlayView, overlayParams);
                            } catch (Throwable ignored) {}
                        }
                    }
                    return true;
                case MotionEvent.ACTION_UP:
                    if (!dragging[0]) {
                        isExpanded = !isExpanded;
                        updateExpansionState();
                    } else if (event.getRawY() - touchStart[1] < -dp(36)) {
                        Intent dismiss = new Intent(this, SystemIslandService.class);
                        dismiss.setAction(ACTION_DISMISS);
                        startService(dismiss);
                    }
                    return true;
                default:
                    return false;
            }
        });

        root.addView(capsule);
        overlayView = root;
    }

    private TextView createActionPill(String label, String bgHex, int textColor) {
        TextView tv = new TextView(this);
        tv.setText(label);
        tv.setTextSize(12);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setTextColor(textColor);
        tv.setGravity(Gravity.CENTER);
        tv.setPadding(dp(12), dp(6), dp(12), dp(6));
        GradientDrawable gd = new GradientDrawable();
        gd.setColor(Color.parseColor(bgHex));
        gd.setCornerRadius(dp(14));
        tv.setBackground(gd);
        return tv;
    }

    private void bindOverlayData() {
        if (overlayView == null) return;

        int accentColor = currentOngoing ? Color.parseColor("#34D399") : Color.parseColor("#38BDF8");
        GradientDrawable dotBg = new GradientDrawable();
        dotBg.setShape(GradientDrawable.OVAL);
        dotBg.setColor(accentColor);
        indicatorDot.setBackground(dotBg);

        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(currentOngoing ? Color.parseColor("#3310B981") : Color.parseColor("#3338BDF8"));
        badgeBg.setCornerRadius(dp(12));
        expBadgeView.setBackground(badgeBg);
        expBadgeView.setTextColor(currentOngoing ? Color.parseColor("#6EE7B7") : Color.parseColor("#7DD3FC"));
        expBadgeView.setText(currentBadge);

        compactBadgeView.setText(currentBadge);
        compactBadgeView.setTextColor(currentOngoing ? Color.parseColor("#6EE7B7") : Color.parseColor("#7DD3FC"));
        compactTitleView.setText(currentTitle);

        expTitleView.setText(currentTitle);
        expSubtitleView.setText(TextUtils.isEmpty(currentSubtitle) ? "点击前往智慧琴园课表" : currentSubtitle);

        updateTimeViews();
        updateExpansionState();
    }

    private void updateTimeViews() {
        if (compactTimeView == null || expTimeView == null) return;
        String label = formatCountdownLabel();
        compactTimeView.setText(label);
        compactTimeView.setVisibility(TextUtils.isEmpty(label) ? View.GONE : View.VISIBLE);
        expTimeView.setText(label);
    }

    private String formatCountdownLabel() {
        if (currentTargetEpochMs <= 0L) {
            return currentOngoing ? "进行中" : "即将开始";
        }
        long diffMin = Math.max(0L, (currentTargetEpochMs - System.currentTimeMillis() + 30000L) / 60000L);
        if (currentOngoing) {
            return "剩 " + diffMin + "m";
        }
        return diffMin == 0L ? "即将上课" : diffMin + "m 后";
    }

    private void updateExpansionState() {
        if (compactRow == null || expandedBox == null) return;
        compactRow.setVisibility(isExpanded ? View.GONE : View.VISIBLE);
        expandedBox.setVisibility(isExpanded ? View.VISIBLE : View.GONE);
    }

    private void removeOverlay() {
        if (windowManager != null && overlayView != null) {
            try {
                windowManager.removeViewImmediate(overlayView);
            } catch (Throwable ignored) {}
            overlayView = null;
        }
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private static String safeStr(String s, String fallback) {
        return s != null ? s : fallback;
    }
}
