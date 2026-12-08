package edu.hubu.qinyuan;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.DisplayCutout;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.WindowMetrics;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.OvershootInterpolator;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.List;

/**
 * 智慧琴园 真·挖孔贴合型独立灵动岛（绕过小米/vivo/OPPO/华为企业白名单）。
 * 核心特性：
 * 1. Android 11+ 设置 setFitInsetsTypes(0) + LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS，
 *    真正把胶囊绘制到物理屏幕顶部状态栏内、精准包裹前置摄像头挖孔（不再落到摄像头下方！）。
 * 2. 读取系统 DisplayCutout 物理挖孔矩形，左右两翼严格等宽对称分布在前摄左右，
 *    总宽度克制在状态栏中间空白安全区，绝不遮挡左侧时间与右侧 WiFi/信号/电量图标。
 * 3. 纯黑 OLED 胶囊与物理黑孔融为一体：左侧显示状态圆点 + 精简课程名，中间无缝融合前摄，右侧显示倒计时。
 * 4. 轻触从挖孔处平滑弹簧展开大岛卡片，点击卡片外部任意区域自动收起回挖孔胶囊，上滑快速隐藏本节提醒。
 * 5. 支持用户在设置页微调 X/Y 偏移量，适配各种挖孔/水滴/药丸屏。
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
        public int offsetXDp;
        public int offsetYDp;
    }

    private static class CutoutGeometry {
        int screenW;
        int statusBarH;
        int cutoutCenterX;
        int cutoutCenterY;
        int cutoutTop;
        int cutoutBottom;
        int cutoutW;
        int cutoutH;
        boolean hasCenterCutout;
    }

    private final Context appContext;
    private final WindowManager windowManager;
    private final Listener listener;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private FrameLayout rootContainer;
    private LinearLayout compactPill;
    private LinearLayout leftWingBox;
    private View cameraHoleSpacer;
    private LinearLayout rightWingBox;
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
    private int userOffsetXDp = 0;
    private int userOffsetYDp = 0;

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

    public boolean isShowing() {
        return isAttached;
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
        // 横屏看视频 / 玩游戏时自动隐藏，绝不挡画面
        if (appContext.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE) {
            hideOnMain();
            return;
        }

        latestPayload = payload;
        userOffsetXDp = payload.offsetXDp;
        userOffsetYDp = payload.offsetYDp;

        boolean newlyAttached = false;
        if (!isAttached) {
            ensureViewsBuilt();
            applyCutoutGeometry();
            try {
                windowManager.addView(rootContainer, layoutParams);
                isAttached = true;
                newlyAttached = true;
            } catch (Throwable ignored) {
                isAttached = false;
                return;
            }
        } else {
            applyCutoutGeometry();
        }

        bindPayload(payload);

        boolean slotIsNew = !TextUtils.equals(lastAnimatedSlotKey, payload.slotKey);
        if (slotIsNew) {
            lastAnimatedSlotKey = payload.slotKey != null ? payload.slotKey : "";
        }

        if (newlyAttached) {
            rootContainer.setAlpha(0f);
            rootContainer.setScaleX(0.68f);
            rootContainer.setScaleY(0.75f);
            rootContainer.animate()
                .alpha(1f)
                .scaleX(1f)
                .scaleY(1f)
                .setDuration(280L)
                .setInterpolator(new OvershootInterpolator(1.06f))
                .start();
        }

        if ((expandBriefly || payload.isPreview) && (newlyAttached || slotIsNew)) {
            setExpanded(true, !newlyAttached);
            scheduleAutoCollapse(payload.isPreview ? 3800L : 5200L);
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
        // 展开状态下点击窗口外部自动收起回挖孔胶囊
        rootContainer.setOnTouchListener((v, event) -> {
            if (event.getActionMasked() == MotionEvent.ACTION_OUTSIDE && isExpanded) {
                setExpanded(false, true);
                return true;
            }
            return false;
        });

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
            buildWindowFlags(false),
            PixelFormat.TRANSLUCENT
        );
        layoutParams.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        layoutParams.x = 0;
        layoutParams.y = 0;

        // 关键：Android 11+ 必须清零 fitInsetsTypes 并使用 ALWAYS 挖孔模式，
        // 才能把胶囊真正绘制到状态栏物理顶部、无缝包裹前置摄像头挖孔！
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            layoutParams.setFitInsetsTypes(0);
            layoutParams.setFitInsetsSides(0);
            layoutParams.setFitInsetsIgnoringVisibility(true);
            layoutParams.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            layoutParams.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
    }

    private int buildWindowFlags(boolean expanded) {
        int flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
            | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
            | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
            | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS;
        if (expanded) {
            flags |= WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH;
        }
        return flags;
    }

    private LinearLayout buildCompactPill() {
        LinearLayout pill = new LinearLayout(appContext);
        pill.setOrientation(LinearLayout.HORIZONTAL);
        pill.setGravity(Gravity.CENTER_VERTICAL);
        pill.setPadding(dp(9), 0, dp(9), 0);

        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.RECTANGLE);
        bg.setCornerRadius(dp(99));
        bg.setColor(Color.parseColor("#FF000000"));
        bg.setStroke(Math.max(1, dp(1) / 2), Color.parseColor("#2AFFFFFF"));
        pill.setBackground(bg);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            pill.setElevation(dp(6));
        }

        // 左翼（摄像头左侧，严格等宽，贴近摄像头左缘，绝不侵入左上角时间图标）
        leftWingBox = new LinearLayout(appContext);
        leftWingBox.setOrientation(LinearLayout.HORIZONTAL);
        leftWingBox.setGravity(Gravity.END | Gravity.CENTER_VERTICAL);

        compactDot = new View(appContext);
        GradientDrawable dotBg = new GradientDrawable();
        dotBg.setShape(GradientDrawable.OVAL);
        dotBg.setColor(Color.parseColor("#10B981"));
        compactDot.setBackground(dotBg);
        LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dp(6), dp(6));
        dotLp.setMarginEnd(dp(4));
        leftWingBox.addView(compactDot, dotLp);

        compactTitleView = new TextView(appContext);
        compactTitleView.setTextColor(Color.WHITE);
        compactTitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        compactTitleView.setTypeface(Typeface.DEFAULT_BOLD);
        compactTitleView.setSingleLine(true);
        compactTitleView.setEllipsize(TextUtils.TruncateAt.END);
        leftWingBox.addView(compactTitleView);

        // 中央摄像头物理挖孔融合区（纯黑无缝包裹前摄）
        cameraHoleSpacer = new View(appContext);

        // 右翼（摄像头右侧，与左翼严格等宽，贴近摄像头右缘，绝不侵入右上角 WiFi/电量）
        rightWingBox = new LinearLayout(appContext);
        rightWingBox.setOrientation(LinearLayout.HORIZONTAL);
        rightWingBox.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);

        compactChipView = new TextView(appContext);
        compactChipView.setTextColor(Color.parseColor("#34D399"));
        compactChipView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
        compactChipView.setTypeface(Typeface.DEFAULT_BOLD);
        compactChipView.setSingleLine(true);
        compactChipView.setEllipsize(TextUtils.TruncateAt.END);
        rightWingBox.addView(compactChipView);

        pill.addView(leftWingBox, new LinearLayout.LayoutParams(dp(54), LinearLayout.LayoutParams.MATCH_PARENT));
        pill.addView(cameraHoleSpacer, new LinearLayout.LayoutParams(dp(28), dp(1)));
        pill.addView(rightWingBox, new LinearLayout.LayoutParams(dp(54), LinearLayout.LayoutParams.MATCH_PARENT));

        attachTouchBehavior(pill, true);
        return pill;
    }

    private LinearLayout buildExpandedCard() {
        LinearLayout card = new LinearLayout(appContext);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(16), dp(18), dp(16), dp(14));

        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.RECTANGLE);
        bg.setCornerRadius(dp(28));
        bg.setColor(Color.parseColor("#FA06080E"));
        bg.setStroke(dp(1), Color.parseColor("#33FFFFFF"));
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
                        if (dy < -dp(24) && !swiped) {
                            swiped = true;
                            if (!isCompactTarget) {
                                setExpanded(false, true);
                            } else if (listener != null) {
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
        compactTitleView.setText(shortenCompactTitle(p.title));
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

    private static String shortenCompactTitle(String title) {
        if (TextUtils.isEmpty(title)) return "课表";
        String clean = title.trim();
        int paren = clean.indexOf('(');
        if (paren < 0) paren = clean.indexOf('（');
        if (paren >= 2) {
            clean = clean.substring(0, paren).trim();
        }
        return clean.length() > 4 ? clean.substring(0, 4) : clean;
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
        showView.setScaleX(expand ? 0.72f : 1.12f);
        showView.setScaleY(expand ? 0.65f : 1.15f);
        showView.animate()
            .alpha(1f)
            .scaleX(1f)
            .scaleY(1f)
            .setDuration(expand ? 260L : 210L)
            .setInterpolator(expand ? new OvershootInterpolator(1.05f) : new DecelerateInterpolator())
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

    private CutoutGeometry measureCutoutGeometry() {
        CutoutGeometry g = new CutoutGeometry();
        DisplayMetrics dm = appContext.getResources().getDisplayMetrics();
        g.screenW = dm != null ? dm.widthPixels : dp(393);
        g.statusBarH = getStatusBarHeightPx();
        g.cutoutCenterX = g.screenW / 2;
        g.cutoutW = dp(24);
        g.cutoutH = dp(24);
        g.cutoutTop = Math.max(dp(5), (g.statusBarH - g.cutoutH) / 2);
        g.cutoutBottom = g.cutoutTop + g.cutoutH;
        g.cutoutCenterY = g.cutoutTop + g.cutoutH / 2;
        g.hasCenterCutout = true;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && windowManager != null) {
            try {
                WindowMetrics metrics = windowManager.getCurrentWindowMetrics();
                Rect bounds = metrics.getBounds();
                if (bounds != null && bounds.width() > 0) {
                    g.screenW = bounds.width();
                    g.cutoutCenterX = g.screenW / 2;
                }
                WindowInsets insets = metrics.getWindowInsets();
                if (insets != null) {
                    int sbTop = insets.getInsetsIgnoringVisibility(WindowInsets.Type.statusBars()).top;
                    if (sbTop > 0) g.statusBarH = sbTop;
                    DisplayCutout cutout = insets.getDisplayCutout();
                    if (cutout != null) {
                        Rect topRect = cutout.getBoundingRectTop();
                        if (topRect == null || topRect.isEmpty()) {
                            List<Rect> rects = cutout.getBoundingRects();
                            if (rects != null && !rects.isEmpty()) {
                                topRect = rects.get(0);
                            }
                        }
                        if (topRect != null && !topRect.isEmpty() && topRect.top < g.statusBarH + dp(20)) {
                            int cx = topRect.centerX();
                            // 仅当物理挖孔位于屏幕中央区域时贴合包裹；若在左上角则居中悬浮避让左侧时间
                            if (cx > g.screenW * 0.34f && cx < g.screenW * 0.66f) {
                                g.hasCenterCutout = true;
                                g.cutoutCenterX = cx;
                                g.cutoutTop = topRect.top;
                                g.cutoutBottom = topRect.bottom;
                                g.cutoutW = Math.max(dp(18), Math.min(dp(56), topRect.width()));
                                g.cutoutH = Math.max(dp(18), Math.min(dp(36), topRect.height()));
                                g.cutoutCenterY = topRect.centerY();
                            } else {
                                g.hasCenterCutout = false;
                                g.cutoutCenterX = g.screenW / 2;
                                g.cutoutCenterY = Math.max(dp(17), g.statusBarH / 2);
                                g.cutoutTop = Math.max(dp(4), g.cutoutCenterY - dp(13));
                                g.cutoutBottom = g.cutoutTop + dp(26);
                                g.cutoutW = dp(10);
                                g.cutoutH = dp(24);
                            }
                        }
                    }
                }
            } catch (Throwable ignored) {}
        }
        return g;
    }

    private void applyCutoutGeometry() {
        if (compactPill == null || leftWingBox == null || cameraHoleSpacer == null || rightWingBox == null) return;
        CutoutGeometry g = measureCutoutGeometry();

        // 严格避让左侧时间栏（至少留 82dp）和右侧信号/WiFi/电量栏（至少留 90dp）
        int maxHalfSafe = Math.min(g.cutoutCenterX - dp(82), g.screenW - g.cutoutCenterX - dp(90));
        int camHoleW = g.hasCenterCutout ? Math.max(dp(24), g.cutoutW + dp(4)) : dp(8);
        int wingW = Math.max(dp(44), Math.min(dp(58), maxHalfSafe - camHoleW / 2 - dp(9)));
        int pillH = Math.max(dp(28), Math.min(Math.max(dp(30), g.statusBarH - dp(4)), g.cutoutH + dp(6)));

        LinearLayout.LayoutParams leftLp = (LinearLayout.LayoutParams) leftWingBox.getLayoutParams();
        leftLp.width = wingW;
        leftLp.height = pillH;
        leftWingBox.setLayoutParams(leftLp);

        LinearLayout.LayoutParams holeLp = (LinearLayout.LayoutParams) cameraHoleSpacer.getLayoutParams();
        holeLp.width = camHoleW;
        cameraHoleSpacer.setLayoutParams(holeLp);

        LinearLayout.LayoutParams rightLp = (LinearLayout.LayoutParams) rightWingBox.getLayoutParams();
        rightLp.width = wingW;
        rightLp.height = pillH;
        rightWingBox.setLayoutParams(rightLp);

        FrameLayout.LayoutParams pillLp = (FrameLayout.LayoutParams) compactPill.getLayoutParams();
        pillLp.height = pillH;
        compactPill.setLayoutParams(pillLp);

        // 展开大岛时顶部锚定在挖孔顶部，内部 topPadding 刚好让前摄融入黑边顶部
        if (expandedCard != null) {
            int expY = Math.max(dp(4), g.cutoutTop - dp(3));
            int topPad = Math.max(dp(16), (g.cutoutBottom - expY) + dp(8));
            expandedCard.setPadding(dp(16), topPad, dp(16), dp(14));
        }
    }

    private void updateWindowPosition() {
        if (!isAttached || windowManager == null || rootContainer == null || layoutParams == null) return;
        CutoutGeometry g = measureCutoutGeometry();
        int pillH = Math.max(dp(28), Math.min(Math.max(dp(30), g.statusBarH - dp(4)), g.cutoutH + dp(6)));

        layoutParams.flags = buildWindowFlags(isExpanded);
        if (isExpanded) {
            layoutParams.x = dp(userOffsetXDp);
            layoutParams.y = Math.max(dp(4), g.cutoutTop - dp(3) + dp(userOffsetYDp));
        } else {
            int centerOffsetX = g.cutoutCenterX - (g.screenW / 2);
            layoutParams.x = centerOffsetX + dp(userOffsetXDp);
            layoutParams.y = Math.max(dp(2), (g.cutoutCenterY - pillH / 2) + dp(userOffsetYDp));
        }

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
