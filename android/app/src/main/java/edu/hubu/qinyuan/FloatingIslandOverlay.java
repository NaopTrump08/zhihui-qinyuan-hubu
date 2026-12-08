package edu.hubu.qinyuan;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.OvershootInterpolator;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * 智慧琴园 100% 独立系统级顶部悬浮灵动岛（绕过小米/vivo/OPPO/华为企业白名单限制）。
 * 特性：
 * 1. 基于 SYSTEM_ALERT_WINDOW (TYPE_APPLICATION_OVERLAY) 原生绘制，兼容 Android 8–16 / HyperOS 3 / OriginOS / ColorOS / MagicOS。
 * 2. 收起态（Compact Pill）专为居中挖孔屏优化：左右两翼分别显示“状态绿点+课程名”和“倒计时”，中间预留 30dp 纯黑摄像头桥接区，绝不被前摄遮挡文字。
 * 3. 轻触平滑弹簧展开为大岛卡片（Expanded Card），展示教室/节次/进度条与「打开课表 / 收起 / 本节关闭」快捷按钮；上滑即可快速收起本节提醒。
 * 4. 与音乐播放完全解耦，不抢占音频焦点、不与网易云/QQ音乐冲突。
 */
public class FloatingIslandOverlay {
    public interface Listener {
        void onOpenApp();
        void onDismissCurrent();
    }

    public static class Payload {
        public String slotKey;
        public String title;
        public String subtitle;
        public String badge;
        public String compactTimeText;
        public String shortChip;
        public boolean isOngoing;
        public boolean isPreview;
        public int progressPercent;
    }

    private final Context appContext;
    private final WindowManager windowManager;
    private final Listener listener;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private FrameLayout rootContainer;
    private LinearLayout compactPill;
    private LinearLayout expandedCard;
    private WindowManager.LayoutParams layoutParams;

    // Compact views
    private View compactDot;
    private TextView compactTitleView;
    private TextView compactChipView;

    // Expanded views
    private TextView expBadgeView;
    private TextView expCountdownView;
    private TextView expTitleView;
    private TextView expSubtitleView;
    private View expProgressFill;
    private FrameLayout expProgressTrack;

    private boolean isAttached = false;
    private boolean isExpanded = false;
    private String lastAnimatedSlotKey = "";
    private Payload latestPayload = null;

    private final Runnable autoCollapseTask = () -> {
        if (isAttached && isExpanded) {
            setExpanded(false, true);
        }
    };

    public FloatingIslandOverlay(Context context, Listener listener) {
        this.appContext = context.getApplicationContext();
        this.windowManager = (WindowManager) appContext.getSystemService(Context.WINDOW_SERVICE);
        this.listener = listener;
    }

    public static boolean canDrawOverlays(Context ctx) {
        if (ctx == null) return false;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        try {
            return Settings.canDrawOverlays(ctx);
        } catch (Throwable ignored) {
            return false;
        }
    }

    public void showOrUpdate(final Payload payload, final boolean expandBriefly) {
        if (payload == null) {
            hide();
            return;
        }
        mainHandler.post(() -> showOrUpdateOnMain(payload, expandBriefly));
    }

    public void hide() {
        mainHandler.post(this::hideOnMain);
    }

    private void showOrUpdateOnMain(Payload payload, boolean expandBriefly) {
        if (windowManager == null || !canDrawOverlays(appContext)) {
            hideOnMain();
            return;
        }

        latestPayload = payload;
        boolean newlyAttached = false;
        if (!isAttached) {
            ensureViewsBuilt();
            try {
                windowManager.addView(rootContainer, layoutParams);
                isAttached = true;
                newlyAttached = true;
            } catch (Throwable ignored) {
                isAttached = false;
                return;
            }
        }

        bindPayload(payload);

        boolean slotIsNew = !TextUtils.equals(lastAnimatedSlotKey, payload.slotKey);
        if (slotIsNew) {
            lastAnimatedSlotKey = payload.slotKey != null ? payload.slotKey : "";
        }

        if (newlyAttached) {
            rootContainer.setAlpha(0f);
            rootContainer.setScaleX(0.76f);
            rootContainer.setScaleY(0.76f);
            rootContainer.animate()
                .alpha(1f)
                .scaleX(1f)
                .scaleY(1f)
                .setDuration(300L)
                .setInterpolator(new OvershootInterpolator(1.08f))
                .start();
        }

        if ((expandBriefly || payload.isPreview) && (newlyAttached || slotIsNew)) {
            setExpanded(true, !newlyAttached);
            scheduleAutoCollapse(payload.isPreview ? 4200L : 5500L);
        } else {
            updateWindowPosition();
        }
    }

    private void hideOnMain() {
        mainHandler.removeCallbacks(autoCollapseTask);
        if (isAttached && rootContainer != null && windowManager != null) {
            try {
                rootContainer.animate().cancel();
                windowManager.removeViewImmediate(rootContainer);
            } catch (Throwable ignored) {}
        }
        isAttached = false;
        isExpanded = false;
        lastAnimatedSlotKey = "";
    }

    private void ensureViewsBuilt() {
        if (rootContainer != null) return;

        rootContainer = new FrameLayout(appContext);
        rootContainer.setClipChildren(false);
        rootContainer.setClipToPadding(false);

        compactPill = buildCompactPill();
        expandedCard = buildExpandedCard();
        expandedCard.setVisibility(View.GONE);

        FrameLayout.LayoutParams compactLp = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.TOP | Gravity.CENTER_HORIZONTAL
        );
        FrameLayout.LayoutParams expLp = new FrameLayout.LayoutParams(
            getExpandedWidthPx(),
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.TOP | Gravity.CENTER_HORIZONTAL
        );

        rootContainer.addView(compactPill, compactLp);
        rootContainer.addView(expandedCard, expLp);

        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;

        layoutParams = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT
        );
        layoutParams.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        layoutParams.x = 0;
        layoutParams.y = computeCompactTopOffsetPx();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            layoutParams.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
    }

    private LinearLayout buildCompactPill() {
        LinearLayout pill = new LinearLayout(appContext);
        pill.setOrientation(LinearLayout.HORIZONTAL);
        pill.setGravity(Gravity.CENTER_VERTICAL);
        pill.setPadding(dp(12), dp(6), dp(12), dp(6));
        pill.setMinimumHeight(dp(34));

        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.RECTANGLE);
        bg.setCornerRadius(dp(18));
        bg.setColor(Color.parseColor("#F5090B10"));
        bg.setStroke(dp(1), Color.parseColor("#38FFFFFF"));
        pill.setBackground(bg);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            pill.setElevation(dp(8));
        }

        // Left wing: status dot + course name (sits cleanly to the left of center punch-hole)
        LinearLayout leftWing = new LinearLayout(appContext);
        leftWing.setOrientation(LinearLayout.HORIZONTAL);
        leftWing.setGravity(Gravity.CENTER_VERTICAL);

        compactDot = new View(appContext);
        GradientDrawable dotBg = new GradientDrawable();
        dotBg.setShape(GradientDrawable.OVAL);
        dotBg.setColor(Color.parseColor("#10B981"));
        compactDot.setBackground(dotBg);
        LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dp(7), dp(7));
        dotLp.setMarginEnd(dp(6));
        leftWing.addView(compactDot, dotLp);

        compactTitleView = new TextView(appContext);
        compactTitleView.setTextColor(Color.WHITE);
        compactTitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        compactTitleView.setTypeface(Typeface.DEFAULT_BOLD);
        compactTitleView.setSingleLine(true);
        compactTitleView.setEllipsize(TextUtils.TruncateAt.END);
        compactTitleView.setMaxWidth(dp(106));
        leftWing.addView(compactTitleView);

        // Center punch-hole bridge so front camera lens blends cleanly into the black capsule
        View notchBridge = new View(appContext);
        LinearLayout.LayoutParams bridgeLp = new LinearLayout.LayoutParams(dp(32), dp(1));

        // Right wing: live countdown chip (sits cleanly to the right of center punch-hole)
        compactChipView = new TextView(appContext);
        compactChipView.setTextColor(Color.parseColor("#34D399"));
        compactChipView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        compactChipView.setTypeface(Typeface.DEFAULT_BOLD);
        compactChipView.setSingleLine(true);
        compactChipView.setGravity(Gravity.END | Gravity.CENTER_VERTICAL);
        compactChipView.setMinWidth(dp(46));

        pill.addView(leftWing);
        pill.addView(notchBridge, bridgeLp);
        pill.addView(compactChipView);

        attachTouchBehavior(pill, true);
        return pill;
    }

    private LinearLayout buildExpandedCard() {
        LinearLayout card = new LinearLayout(appContext);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(16), dp(14), dp(16), dp(14));

        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.RECTANGLE);
        bg.setCornerRadius(dp(26));
        bg.setColor(Color.parseColor("#FA0B0F17"));
        bg.setStroke(dp(1), Color.parseColor("#3BFFFFFF"));
        card.setBackground(bg);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            card.setElevation(dp(14));
        }

        // Top meta row: badge pill + live countdown
        LinearLayout topRow = new LinearLayout(appContext);
        topRow.setOrientation(LinearLayout.HORIZONTAL);
        topRow.setGravity(Gravity.CENTER_VERTICAL);

        expBadgeView = new TextView(appContext);
        expBadgeView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        expBadgeView.setTypeface(Typeface.DEFAULT_BOLD);
        expBadgeView.setPadding(dp(9), dp(3), dp(9), dp(3));
        topRow.addView(expBadgeView);

        View topSpacer = new View(appContext);
        topRow.addView(topSpacer, new LinearLayout.LayoutParams(0, dp(1), 1f));

        expCountdownView = new TextView(appContext);
        expCountdownView.setTextColor(Color.parseColor("#34D399"));
        expCountdownView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        expCountdownView.setTypeface(Typeface.DEFAULT_BOLD);
        topRow.addView(expCountdownView);

        card.addView(topRow);

        // Course Title
        expTitleView = new TextView(appContext);
        expTitleView.setTextColor(Color.WHITE);
        expTitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f);
        expTitleView.setTypeface(Typeface.DEFAULT_BOLD);
        expTitleView.setMaxLines(2);
        expTitleView.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        titleLp.topMargin = dp(9);
        card.addView(expTitleView, titleLp);

        // Subtitle (location · time · teacher)
        expSubtitleView = new TextView(appContext);
        expSubtitleView.setTextColor(Color.parseColor("#CBD5E1"));
        expSubtitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        expSubtitleView.setMaxLines(2);
        expSubtitleView.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        subLp.topMargin = dp(4);
        card.addView(expSubtitleView, subLp);

        // Progress bar
        expProgressTrack = new FrameLayout(appContext);
        GradientDrawable trackBg = new GradientDrawable();
        trackBg.setCornerRadius(dp(3));
        trackBg.setColor(Color.parseColor("#26FFFFFF"));
        expProgressTrack.setBackground(trackBg);

        expProgressFill = new View(appContext);
        GradientDrawable fillBg = new GradientDrawable();
        fillBg.setCornerRadius(dp(3));
        fillBg.setColor(Color.parseColor("#10B981"));
        expProgressFill.setBackground(fillBg);
        expProgressTrack.addView(expProgressFill, new FrameLayout.LayoutParams(dp(48), dp(4)));

        LinearLayout.LayoutParams progLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            dp(4)
        );
        progLp.topMargin = dp(11);
        card.addView(expProgressTrack, progLp);

        // Action Buttons Row
        LinearLayout btnRow = new LinearLayout(appContext);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        btnRow.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams btnRowLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        btnRowLp.topMargin = dp(12);

        TextView openBtn = makeActionPill("打开课表", "#10B981", "#FFFFFF");
        openBtn.setOnClickListener(v -> {
            setExpanded(false, true);
            if (listener != null) {
                listener.onOpenApp();
            } else {
                Intent launch = new Intent(appContext, MainActivity.class);
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                appContext.startActivity(launch);
            }
        });

        TextView collapseBtn = makeActionPill("收起", "#26FFFFFF", "#E2E8F0");
        collapseBtn.setOnClickListener(v -> setExpanded(false, true));

        TextView dismissBtn = makeActionPill("本节关闭", "#18FFFFFF", "#94A3B8");
        dismissBtn.setOnClickListener(v -> {
            if (listener != null) {
                listener.onDismissCurrent();
            } else {
                hide();
            }
        });

        LinearLayout.LayoutParams openLp = new LinearLayout.LayoutParams(0, dp(34), 1.3f);
        openLp.setMarginEnd(dp(8));
        LinearLayout.LayoutParams colLp = new LinearLayout.LayoutParams(0, dp(34), 0.85f);
        colLp.setMarginEnd(dp(8));
        LinearLayout.LayoutParams disLp = new LinearLayout.LayoutParams(0, dp(34), 0.95f);

        btnRow.addView(openBtn, openLp);
        btnRow.addView(collapseBtn, colLp);
        btnRow.addView(dismissBtn, disLp);
        card.addView(btnRow, btnRowLp);

        attachTouchBehavior(card, false);
        return card;
    }

    private TextView makeActionPill(String text, String bgHex, String fgHex) {
        TextView tv = new TextView(appContext);
        tv.setText(text);
        tv.setTextColor(Color.parseColor(fgHex));
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setGravity(Gravity.CENTER);
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(17));
        bg.setColor(Color.parseColor(bgHex));
        tv.setBackground(bg);
        return tv;
    }

    private void attachTouchBehavior(View target, final boolean isCompactTarget) {
        target.setOnTouchListener(new View.OnTouchListener() {
            private float downX;
            private float downY;
            private boolean swiped;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                switch (event.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        downX = event.getRawX();
                        downY = event.getRawY();
                        swiped = false;
                        mainHandler.removeCallbacks(autoCollapseTask);
                        return true;

                    case MotionEvent.ACTION_MOVE: {
                        float dy = event.getRawY() - downY;
                        if (dy < -dp(26) && !swiped) {
                            swiped = true;
                            if (!isCompactTarget) {
                                // Swipe up on expanded card collapses to compact pill first
                                setExpanded(false, true);
                            } else if (listener != null) {
                                // Swipe up on compact pill dismisses current course slot
                                listener.onDismissCurrent();
                            } else {
                                hide();
                            }
                            return true;
                        }
                        return true;
                    }

                    case MotionEvent.ACTION_UP: {
                        float dx = Math.abs(event.getRawX() - downX);
                        float dy = Math.abs(event.getRawY() - downY);
                        if (!swiped && dx < dp(14) && dy < dp(14)) {
                            if (isCompactTarget) {
                                setExpanded(true, true);
                                scheduleAutoCollapse(8000L);
                            } else {
                                scheduleAutoCollapse(8000L);
                            }
                        } else if (!isCompactTarget && isExpanded) {
                            scheduleAutoCollapse(8000L);
                        }
                        return true;
                    }

                    default:
                        return false;
                }
            }
        });
    }

    private void bindPayload(Payload p) {
        int accentColor = p.isOngoing
            ? Color.parseColor("#38BDF8")
            : Color.parseColor("#10B981");
        int chipColor = p.isOngoing
            ? Color.parseColor("#7DD3FC")
            : Color.parseColor("#FBBF24");

        if (compactDot.getBackground() instanceof GradientDrawable) {
            ((GradientDrawable) compactDot.getBackground()).setColor(accentColor);
        }
        compactTitleView.setText(!TextUtils.isEmpty(p.title) ? p.title : "智慧琴园");
        compactChipView.setText(!TextUtils.isEmpty(p.shortChip) ? p.shortChip : "上课");
        compactChipView.setTextColor(chipColor);

        String badgeText = !TextUtils.isEmpty(p.badge)
            ? p.badge
            : (p.isOngoing ? "正在上课" : "即将上课");
        expBadgeView.setText(badgeText);
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setCornerRadius(dp(99));
        badgeBg.setColor(p.isOngoing ? Color.parseColor("#2B38BDF8") : Color.parseColor("#2B10B981"));
        expBadgeView.setBackground(badgeBg);
        expBadgeView.setTextColor(p.isOngoing ? Color.parseColor("#7DD3FC") : Color.parseColor("#6EE7B7"));

        expCountdownView.setText(!TextUtils.isEmpty(p.compactTimeText) ? p.compactTimeText : p.shortChip);
        expCountdownView.setTextColor(chipColor);

        expTitleView.setText(!TextUtils.isEmpty(p.title) ? p.title : "智慧琴园课程提醒");
        expSubtitleView.setText(!TextUtils.isEmpty(p.subtitle) ? p.subtitle : "点击打开课表查看完整日程");

        if (expProgressFill.getBackground() instanceof GradientDrawable) {
            ((GradientDrawable) expProgressFill.getBackground()).setColor(accentColor);
        }
        int pct = Math.max(6, Math.min(100, p.progressPercent));
        int trackW = Math.max(dp(120), getExpandedWidthPx() - dp(32));
        int fillW = Math.max(dp(12), Math.round(trackW * (pct / 100f)));
        FrameLayout.LayoutParams fillLp = (FrameLayout.LayoutParams) expProgressFill.getLayoutParams();
        if (fillLp != null && fillLp.width != fillW) {
            fillLp.width = fillW;
            expProgressFill.setLayoutParams(fillLp);
        }
    }

    private void setExpanded(boolean expand, boolean animate) {
        if (!isAttached || rootContainer == null) return;
        mainHandler.removeCallbacks(autoCollapseTask);
        isExpanded = expand;
        updateWindowPosition();

        if (!animate) {
            compactPill.setVisibility(expand ? View.GONE : View.VISIBLE);
            expandedCard.setVisibility(expand ? View.VISIBLE : View.GONE);
            return;
        }

        final View showView = expand ? expandedCard : compactPill;
        final View hideView = expand ? compactPill : expandedCard;

        hideView.animate().cancel();
        showView.animate().cancel();
        hideView.setVisibility(View.GONE);

        showView.setVisibility(View.VISIBLE);
        showView.setAlpha(0f);
        showView.setScaleX(expand ? 0.82f : 1.12f);
        showView.setScaleY(expand ? 0.72f : 1.18f);
        showView.animate()
            .alpha(1f)
            .scaleX(1f)
            .scaleY(1f)
            .setDuration(expand ? 280L : 220L)
            .setInterpolator(expand ? new OvershootInterpolator(1.06f) : new DecelerateInterpolator())
            .setListener(new AnimatorListenerAdapter() {
                @Override
                public void onAnimationEnd(Animator animation) {
                    showView.setAlpha(1f);
                    showView.setScaleX(1f);
                    showView.setScaleY(1f);
                }
            })
            .start();
    }

    private void scheduleAutoCollapse(long delayMs) {
        mainHandler.removeCallbacks(autoCollapseTask);
        mainHandler.postDelayed(autoCollapseTask, delayMs);
    }

    private void updateWindowPosition() {
        if (!isAttached || windowManager == null || rootContainer == null || layoutParams == null) return;
        layoutParams.y = isExpanded ? computeExpandedTopOffsetPx() : computeCompactTopOffsetPx();
        try {
            windowManager.updateViewLayout(rootContainer, layoutParams);
        } catch (Throwable ignored) {}
    }

    private int getStatusBarHeightPx() {
        int resId = appContext.getResources().getIdentifier("status_bar_height", "dimen", "android");
        if (resId > 0) {
            int h = appContext.getResources().getDimensionPixelSize(resId);
            if (h > 0) return h;
        }
        return dp(34);
    }

    private int computeCompactTopOffsetPx() {
        int sb = getStatusBarHeightPx();
        int pillH = dp(34);
        int centered = (sb - pillH) / 2;
        return Math.max(dp(4), centered);
    }

    private int computeExpandedTopOffsetPx() {
        int sb = getStatusBarHeightPx();
        return Math.max(dp(12), sb + dp(2));
    }

    private int getExpandedWidthPx() {
        DisplayMetrics dm = appContext.getResources().getDisplayMetrics();
        int w = dm != null ? dm.widthPixels : dp(380);
        return Math.min(w - dp(24), dp(356));
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            appContext.getResources().getDisplayMetrics()
        ));
    }
}
