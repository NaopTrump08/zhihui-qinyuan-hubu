package edu.hubu.qinyuan;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.text.TextUtils;
import android.util.SizeF;
import android.view.View;
import android.widget.RemoteViews;
import java.io.File;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

public class TodayScheduleWidgetProvider extends AppWidgetProvider {

    public enum WidgetStyle {
        TODAY_MEDIUM,
        TODAY_LARGE,
        WEEK_GRID,
        SPOTLIGHT_2X2
    }

    private static final String[] WEEKDAY_NAMES = {"周一", "周二", "周三", "周四", "周五", "周六", "周日"};
    private static final String[] WEEKDAY_SHORT = {"一", "二", "三", "四", "五", "六", "日"};

    private static class WidgetItemModel {
        String startTime;
        String endTime;
        String name;
        String location;
        String teacher;
        String sectionText;
        String statusTag;
        boolean isFinished;
        boolean isOngoing;
        int accentColor;
        int startSection;
        int endSection;
        int dayOfWeek;
        int minutesLeft;
        int minutesUntilStart;
    }

    private static class ParsedWidgetData {
        boolean isLightText = true;
        boolean hasScrim = false;
        int scrimColor = Color.parseColor("#060D1A");
        float scrimAlpha = 0f;
        int accentColor = Color.parseColor("#34D399");
        int[] gradColors = new int[]{
            Color.parseColor("#090F1E"),
            Color.parseColor("#13223D"),
            Color.parseColor("#0C2D27")
        };
        boolean hasCustomBg = false;
        float bgPosX = 50f;
        float bgPosY = 50f;
        float bgZoom = 1.0f;
        boolean syncStyleToDesktop = true;
        WidgetStyle preferredStyle = null;
        boolean showWeekend = false;
        int leadMinutes = 15;
        boolean todayCompleted = false;
        int currentWeek = 1;
        int isoToday = 1;
        String datePillText = buildDefaultDatePill();
        String statusPillText = "今日无课";
        boolean isTomorrowMode = false;
        List<WidgetItemModel> items = new ArrayList<>();
        List<WidgetItemModel> tomorrowItems = new ArrayList<>();
        List<WidgetItemModel> weekItems = new ArrayList<>();
        String spotlightStatus;
        String spotlightName;
        String spotlightLoc;
        String spotlightMeta;
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            renderWidgetForStyle(context, appWidgetManager, appWidgetId, WidgetStyle.TODAY_MEDIUM);
        }
    }

    @Override
    public void onAppWidgetOptionsChanged(
        Context context,
        AppWidgetManager appWidgetManager,
        int appWidgetId,
        Bundle newOptions
    ) {
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions);
        renderWidgetForStyle(context, appWidgetManager, appWidgetId, WidgetStyle.TODAY_MEDIUM);
    }

    public static void updateAllWidgets(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        if (manager == null) return;

        Class<?>[] classes = new Class<?>[]{
            TodayScheduleWidgetProvider.class,
            LargeTodayWidgetProvider.class,
            WeekGridWidgetProvider.class,
            NextClassSpotlightWidgetProvider.class
        };
        WidgetStyle[] styles = new WidgetStyle[]{
            WidgetStyle.TODAY_MEDIUM,
            WidgetStyle.TODAY_LARGE,
            WidgetStyle.WEEK_GRID,
            WidgetStyle.SPOTLIGHT_2X2
        };

        for (int i = 0; i < classes.length; i++) {
            ComponentName cn = new ComponentName(context, classes[i]);
            int[] ids = manager.getAppWidgetIds(cn);
            if (ids != null) {
                for (int id : ids) {
                    renderWidgetForStyle(context, manager, id, styles[i]);
                }
            }
        }
    }

    @SuppressWarnings("deprecation")
    public static void renderWidgetForStyle(
        Context context,
        AppWidgetManager manager,
        int appWidgetId,
        WidgetStyle style
    ) {
        SharedPreferences prefs = context.getSharedPreferences(
            ScheduleWidgetPlugin.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        String payloadStr = prefs.getString(ScheduleWidgetPlugin.KEY_PAYLOAD, "");
        ParsedWidgetData parsed = parsePayload(payloadStr);
        WidgetStyle effectiveStyle = (parsed.syncStyleToDesktop && parsed.preferredStyle != null)
            ? parsed.preferredStyle
            : style;
        Bundle options = manager.getAppWidgetOptions(appWidgetId);

        float defW = effectiveStyle == WidgetStyle.SPOTLIGHT_2X2 ? 164f : 328f;
        float defH = (effectiveStyle == WidgetStyle.TODAY_LARGE || effectiveStyle == WidgetStyle.WEEK_GRID)
            ? 328f
            : (effectiveStyle == WidgetStyle.SPOTLIGHT_2X2 ? 164f : 172f);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && options != null) {
            ArrayList<SizeF> sizes = options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
            if (sizes != null && !sizes.isEmpty()) {
                Map<SizeF, RemoteViews> viewMap = new LinkedHashMap<>();
                int maxEntries = Math.min(3, sizes.size());
                for (int i = 0; i < maxEntries; i++) {
                    SizeF sz = sizes.get(i);
                    float wDp = sz.getWidth() > 50f ? sz.getWidth() : defW;
                    float hDp = sz.getHeight() > 50f ? sz.getHeight() : defH;
                    RemoteViews rv = buildRemoteViewsForDp(
                        context, appWidgetId, parsed, effectiveStyle, wDp, hDp, false
                    );
                    viewMap.put(sz, rv);
                }
                manager.updateAppWidget(appWidgetId, new RemoteViews(viewMap));
                return;
            }
        }

        int minWidthDp = options != null ? options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, (int) defW) : (int) defW;
        int minHeightDp = options != null ? options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0) : 0;
        int maxHeightDp = options != null ? options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0) : 0;
        // 竖屏桌面真实高度在 Android AppWidget 规范中对应 OPTION_APPWIDGET_MAX_HEIGHT
        int portraitHeightDp = maxHeightDp > 60 ? maxHeightDp : (minHeightDp > 60 ? minHeightDp : (int) defH);
        if (minWidthDp < 80) minWidthDp = (int) defW;
        if (portraitHeightDp < 80) portraitHeightDp = (int) defH;

        boolean clipBg = Build.VERSION.SDK_INT < Build.VERSION_CODES.S;
        RemoteViews views = buildRemoteViewsForDp(
            context, appWidgetId, parsed, effectiveStyle, minWidthDp, portraitHeightDp, clipBg
        );
        manager.updateAppWidget(appWidgetId, views);
    }

    private static final int[] ROW_IDS = new int[]{
        R.id.w_row_0, R.id.w_row_1, R.id.w_row_2, R.id.w_row_3, R.id.w_row_4
    };
    private static final int[] ROW_BG_IDS = new int[]{
        R.id.w_row_bg_0, R.id.w_row_bg_1, R.id.w_row_bg_2, R.id.w_row_bg_3, R.id.w_row_bg_4
    };
    private static final int[] ROW_T1_IDS = new int[]{
        R.id.w_row_t1_0, R.id.w_row_t1_1, R.id.w_row_t1_2, R.id.w_row_t1_3, R.id.w_row_t1_4
    };
    private static final int[] ROW_T2_IDS = new int[]{
        R.id.w_row_t2_0, R.id.w_row_t2_1, R.id.w_row_t2_2, R.id.w_row_t2_3, R.id.w_row_t2_4
    };
    private static final int[] ROW_NAME_IDS = new int[]{
        R.id.w_row_name_0, R.id.w_row_name_1, R.id.w_row_name_2, R.id.w_row_name_3, R.id.w_row_name_4
    };
    private static final int[] ROW_SUB_IDS = new int[]{
        R.id.w_row_sub_0, R.id.w_row_sub_1, R.id.w_row_sub_2, R.id.w_row_sub_3, R.id.w_row_sub_4
    };
    private static final int[] ROW_TAG_IDS = new int[]{
        R.id.w_row_tag_0, R.id.w_row_tag_1, R.id.w_row_tag_2, R.id.w_row_tag_3, R.id.w_row_tag_4
    };

    private static RemoteViews buildRemoteViewsForDp(
        Context context,
        int appWidgetId,
        ParsedWidgetData data,
        WidgetStyle style,
        float widthDp,
        float heightDp,
        boolean clipBgRounded
    ) {
        float safeW = Math.max(96f, widthDp);
        float safeH = Math.max(96f, heightDp);
        float bgScale = Math.max(1.1f, Math.min(2.0f, (float) Math.sqrt(260_000.0 / (safeW * safeH))));
        int bgW = Math.max(180, Math.round(safeW * bgScale));
        int bgH = Math.max(160, Math.round(safeH * bgScale));
        Bitmap bgBmp = drawBackgroundBitmap(context, data, bgW, bgH, safeW, clipBgRounded);

        int mainTextColor = data.isLightText ? Color.parseColor("#F8FAFC") : Color.parseColor("#0F172A");
        int subTextColor = data.isLightText ? Color.parseColor("#E2E8F0") : Color.parseColor("#334155");
        int pillBgRes = data.isLightText ? R.drawable.widget_pill_light : R.drawable.widget_pill_dark;

        RemoteViews views;
        if (style == WidgetStyle.SPOTLIGHT_2X2) {
            views = new RemoteViews(context.getPackageName(), R.layout.widget_layout_spotlight);
            views.setImageViewBitmap(R.id.widget_bg_view, bgBmp);
            views.setInt(R.id.w_dot, "setColorFilter", data.accentColor);
            views.setTextViewText(R.id.w_date, data.datePillText);
            views.setTextColor(R.id.w_date, mainTextColor);
            views.setTextViewText(R.id.w_status_pill, data.statusPillText);
            views.setTextColor(R.id.w_status_pill, mainTextColor);
            views.setInt(R.id.w_status_pill, "setBackgroundResource", pillBgRes);

            if (TextUtils.isEmpty(data.spotlightName)) {
                views.setViewVisibility(R.id.w_spot_content, View.GONE);
                views.setViewVisibility(R.id.w_empty, View.VISIBLE);
                views.setTextViewText(
                    R.id.w_empty,
                    data.todayCompleted ? "今日课程已全部修完 · 好好休息" : "今日暂无排课 · 享受轻松时光"
                );
                views.setTextColor(R.id.w_empty, subTextColor);
            } else {
                views.setViewVisibility(R.id.w_empty, View.GONE);
                views.setViewVisibility(R.id.w_spot_content, View.VISIBLE);
                views.setInt(R.id.w_spot_badge_bg, "setColorFilter", data.accentColor);
                views.setInt(R.id.w_spot_badge_bg, "setImageAlpha", data.isLightText ? 68 : 42);
                views.setTextViewText(
                    R.id.w_spot_badge,
                    !TextUtils.isEmpty(data.spotlightStatus) ? data.spotlightStatus : "下一节"
                );
                views.setTextColor(R.id.w_spot_badge, data.accentColor);
                views.setTextViewText(R.id.w_spot_name, data.spotlightName);
                views.setTextColor(R.id.w_spot_name, mainTextColor);
                views.setTextViewText(
                    R.id.w_spot_meta,
                    !TextUtils.isEmpty(data.spotlightMeta) ? data.spotlightMeta : ""
                );
                views.setTextColor(R.id.w_spot_meta, subTextColor);
                views.setViewVisibility(
                    R.id.w_spot_meta,
                    TextUtils.isEmpty(data.spotlightMeta) ? View.GONE : View.VISIBLE
                );
                views.setTextViewText(
                    R.id.w_spot_loc,
                    !TextUtils.isEmpty(data.spotlightLoc) ? data.spotlightLoc : ""
                );
                views.setTextColor(R.id.w_spot_loc, mainTextColor);
            }
        } else if (style == WidgetStyle.WEEK_GRID) {
            views = new RemoteViews(context.getPackageName(), R.layout.widget_layout_week_grid);
            views.setImageViewBitmap(R.id.widget_bg_view, bgBmp);
            views.setInt(R.id.w_dot, "setColorFilter", data.accentColor);
            views.setTextViewText(R.id.w_date, "第" + data.currentWeek + "周 · 本周课表");
            views.setTextColor(R.id.w_date, mainTextColor);
            views.setTextViewText(R.id.w_status_pill, WEEKDAY_NAMES[clampInt(data.isoToday - 1, 0, 6)]);
            views.setTextColor(R.id.w_status_pill, mainTextColor);
            views.setInt(R.id.w_status_pill, "setBackgroundResource", pillBgRes);

            float gridW = Math.max(120f, safeW - 16f);
            float gridH = Math.max(120f, safeH - 42f);
            float maxScaleArea = (float) Math.sqrt(240_000.0 / (gridW * gridH));
            float maxScaleDim = 680f / Math.max(gridW, gridH);
            float scale = Math.max(1.1f, Math.min(2.0f, Math.min(maxScaleArea, maxScaleDim)));
            int bmpW = Math.max(180, Math.round(gridW * scale));
            int bmpH = Math.max(160, Math.round(gridH * scale));
            Bitmap fgBmp = drawForegroundBitmap(data, WidgetStyle.WEEK_GRID, bmpW, bmpH, gridW, false);
            views.setImageViewBitmap(R.id.widget_canvas_view, fgBmp);
        } else {
            // TODAY_MEDIUM & TODAY_LARGE：WakeUp 同款原生矢量自适应彩色半透卡片列表（绝不拉伸、无黑边）
            views = new RemoteViews(context.getPackageName(), R.layout.widget_layout_today_list);
            views.setImageViewBitmap(R.id.widget_bg_view, bgBmp);

            Calendar cal = Calendar.getInstance();
            String bigDate = cal.get(Calendar.YEAR) + "/" + (cal.get(Calendar.MONTH) + 1) + "/" + cal.get(Calendar.DAY_OF_MONTH);
            String subDate = "智慧琴园 | 第" + data.currentWeek + "周 " + WEEKDAY_NAMES[clampInt(data.isoToday - 1, 0, 6)];
            views.setTextViewText(R.id.w_date_big, bigDate);
            views.setTextColor(R.id.w_date_big, mainTextColor);
            views.setTextViewText(R.id.w_date_sub, subDate);
            views.setTextColor(R.id.w_date_sub, subTextColor);
            views.setTextViewText(R.id.w_status_pill, data.statusPillText);
            views.setTextColor(R.id.w_status_pill, mainTextColor);
            views.setInt(R.id.w_status_pill, "setBackgroundResource", pillBgRes);

            int maxRows = (style == WidgetStyle.TODAY_LARGE || safeH >= 245f)
                ? (safeH >= 310f ? 5 : 4)
                : (safeH >= 185f ? 3 : 2);
            List<WidgetItemModel> visible = selectVisibleTodayRows(data.items, maxRows);

            if (visible.isEmpty()) {
                views.setViewVisibility(R.id.w_rows_container, View.GONE);
                views.setViewVisibility(R.id.w_empty, View.VISIBLE);
                views.setTextViewText(
                    R.id.w_empty,
                    data.todayCompleted ? "今日课程已全部修完 · 好好休息" : "今日暂无排课 · 享受轻松时光"
                );
                views.setTextColor(R.id.w_empty, subTextColor);
            } else {
                views.setViewVisibility(R.id.w_empty, View.GONE);
                views.setViewVisibility(R.id.w_rows_container, View.VISIBLE);
                for (int i = 0; i < ROW_IDS.length; i++) {
                    if (i < visible.size()) {
                        WidgetItemModel item = visible.get(i);
                        views.setViewVisibility(ROW_IDS[i], View.VISIBLE);

                        int cardColor = toWakeUpGlassCardColor(item.accentColor);
                        int cardAlpha = item.isFinished ? 130 : (data.hasCustomBg ? 202 : 216);
                        views.setInt(ROW_BG_IDS[i], "setColorFilter", cardColor);
                        views.setInt(ROW_BG_IDS[i], "setImageAlpha", cardAlpha);

                        String s1 = (item.startSection > 0 ? (item.startSection + "  ") : "") + safeText(item.startTime);
                        String s2 = (item.endSection > 0 ? (item.endSection + "  ") : "") + safeText(item.endTime);
                        views.setTextViewText(ROW_T1_IDS[i], s1);
                        views.setTextViewText(ROW_T2_IDS[i], s2);
                        views.setTextViewText(ROW_NAME_IDS[i], safeText(item.name));

                        StringBuilder sub = new StringBuilder();
                        if (!TextUtils.isEmpty(item.location)) {
                            sub.append("◎ ").append(item.location);
                        }
                        if (!TextUtils.isEmpty(item.teacher) && !"待定".equals(item.teacher)) {
                            if (sub.length() > 0) sub.append("  ");
                            sub.append("· ").append(item.teacher);
                        }
                        views.setTextViewText(ROW_SUB_IDS[i], sub.toString());

                        String tagText = item.isOngoing
                            ? "上课中"
                            : (item.isFinished ? "已结束" : (data.isTomorrowMode ? "明日" : ""));
                        views.setTextViewText(ROW_TAG_IDS[i], tagText);
                        views.setViewVisibility(
                            ROW_TAG_IDS[i],
                            TextUtils.isEmpty(tagText) ? View.GONE : View.VISIBLE
                        );
                    } else {
                        views.setViewVisibility(ROW_IDS[i], View.GONE);
                    }
                }
                // 若课程很少而卡片较高，启用底部留白占位避免单卡被拉得过胖
                boolean needSpacer = (visible.size() <= 1 && safeH >= 150f)
                    || (visible.size() == 2 && safeH >= 235f);
                views.setViewVisibility(R.id.w_bottom_spacer, needSpacer ? View.VISIBLE : View.GONE);
            }

            // 底部明日预告（类似图三 WakeUp：明日还有 4 门课 ›）
            String footerText = "";
            if (!data.isTomorrowMode && !data.tomorrowItems.isEmpty()) {
                footerText = "明日还有 " + data.tomorrowItems.size() + " 门课 ›";
            } else if (data.items.size() > visible.size()) {
                footerText = "今日共 " + data.items.size() + " 门课 · 点击查看全部 ›";
            }
            if (!TextUtils.isEmpty(footerText)) {
                views.setViewVisibility(R.id.w_footer, View.VISIBLE);
                views.setTextViewText(R.id.w_footer, footerText);
                views.setTextColor(R.id.w_footer, subTextColor);
            } else {
                views.setViewVisibility(R.id.w_footer, View.GONE);
            }
        }

        Intent launch = new Intent(context, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(
            context,
            2026 + appWidgetId,
            launch,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_root, pi);
        return views;
    }

    private static int toWakeUpGlassCardColor(int baseColor) {
        float[] hsl = new float[3];
        colorToHsl(baseColor, hsl);
        float sat = Math.max(0.55f, Math.min(0.84f, hsl[1]));
        float light = Math.max(0.40f, Math.min(0.54f, hsl[2]));
        return hslToColor(hsl[0], sat, light);
    }

    private static String safeText(String s) {
        return s != null ? s : "";
    }

    private static Bitmap drawBackgroundBitmap(
        Context context,
        ParsedWidgetData data,
        int width,
        int height,
        float widthDp,
        boolean clipRounded
    ) {
        Bitmap.Config cfg = clipRounded ? Bitmap.Config.ARGB_8888 : Bitmap.Config.RGB_565;
        Bitmap bmp = Bitmap.createBitmap(width, height, cfg);
        Canvas canvas = new Canvas(bmp);
        float dp = width / Math.max(90f, widthDp);
        RectF rootRect = new RectF(0f, 0f, width, height);

        if (clipRounded) {
            Path clipPath = new Path();
            clipPath.addRoundRect(rootRect, 22f * dp, 22f * dp, Path.Direction.CW);
            canvas.clipPath(clipPath);
        }

        boolean drewCustom = false;
        if (data.hasCustomBg) {
            File bgFile = new File(context.getFilesDir(), ScheduleWidgetPlugin.BG_FILE_NAME);
            if (bgFile.exists()) {
                Bitmap srcBmp = BitmapFactory.decodeFile(bgFile.getAbsolutePath());
                if (srcBmp != null) {
                    drawFocalCrop(canvas, srcBmp, width, height, data.bgPosX, data.bgPosY, data.bgZoom);
                    srcBmp.recycle();
                    drewCustom = true;
                }
            }
        }
        if (!drewCustom) {
            Paint gradPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            gradPaint.setShader(new LinearGradient(
                0f, 0f, width, height,
                data.gradColors,
                new float[]{0f, 0.55f, 1f},
                Shader.TileMode.CLAMP
            ));
            canvas.drawRect(rootRect, gradPaint);
        }

        if (data.hasScrim && data.scrimAlpha > 0f) {
            Paint scrimPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            int a = clampInt(Math.round(data.scrimAlpha * 255f), 0, 240);
            scrimPaint.setColor(Color.argb(
                a,
                Color.red(data.scrimColor),
                Color.green(data.scrimColor),
                Color.blue(data.scrimColor)
            ));
            canvas.drawRect(rootRect, scrimPaint);
        }

        return bmp;
    }

    private static Bitmap drawForegroundBitmap(
        ParsedWidgetData data,
        WidgetStyle style,
        int width,
        int height,
        float widthDp,
        boolean clipRounded
    ) {
        Bitmap bmp = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);
        float dp = width / Math.max(90f, widthDp);

        if (clipRounded) {
            Paint borderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            borderPaint.setStyle(Paint.Style.STROKE);
            borderPaint.setStrokeWidth(Math.max(1.5f, 1.1f * dp));
            borderPaint.setColor(data.isLightText ? Color.argb(54, 255, 255, 255) : Color.argb(38, 15, 23, 42));
            canvas.drawRoundRect(new RectF(1f, 1f, width - 1f, height - 1f), 22f * dp, 22f * dp, borderPaint);
        }

        if (style == WidgetStyle.WEEK_GRID) {
            drawWeekGridWidget(canvas, data, width, height, dp);
        } else if (style == WidgetStyle.SPOTLIGHT_2X2) {
            drawSpotlightWidget(canvas, data, width, height, dp);
        } else if (style == WidgetStyle.TODAY_LARGE) {
            drawLargeTodayWidget(canvas, data, width, height, dp);
        } else {
            drawMediumTodayWidget(canvas, data, width, height, dp);
        }

        return bmp;
    }

    private static float drawTopHeader(
        Canvas canvas,
        ParsedWidgetData data,
        int width,
        float dp,
        float padH,
        float padV,
        String leftText,
        String rightPillText
    ) {
        int mainTextColor = data.isLightText ? Color.parseColor("#F8FAFC") : Color.parseColor("#0F172A");
        int pillBgColor = data.isLightText ? Color.argb(54, 255, 255, 255) : Color.argb(24, 15, 23, 42);
        int textShadowColor = Color.argb(105, 0, 0, 0);

        float headerCenterY = padV + 10f * dp;
        Paint dotPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        dotPaint.setColor(data.accentColor);
        canvas.drawCircle(padH + 4f * dp, headerCenterY, 3.8f * dp, dotPaint);

        TextPaint datePaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        datePaint.setColor(mainTextColor);
        datePaint.setTextSize(12.2f * dp);
        datePaint.setTypeface(Typeface.DEFAULT_BOLD);
        if (data.isLightText) {
            datePaint.setShadowLayer(3.5f * dp, 0f, 1f * dp, textShadowColor);
        }

        TextPaint pillTextPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        pillTextPaint.setColor(mainTextColor);
        pillTextPaint.setTextSize(10.5f * dp);
        pillTextPaint.setTypeface(Typeface.DEFAULT_BOLD);
        float pillTextWidth = pillTextPaint.measureText(rightPillText);
        float pillW = pillTextWidth + 16f * dp;
        float pillH = 20f * dp;
        RectF pillRect = new RectF(
            width - padH - pillW,
            headerCenterY - pillH / 2f,
            width - padH,
            headerCenterY + pillH / 2f
        );
        Paint pillBgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        pillBgPaint.setColor(pillBgColor);
        canvas.drawRoundRect(pillRect, pillH / 2f, pillH / 2f, pillBgPaint);

        Paint.FontMetrics pm = pillTextPaint.getFontMetrics();
        canvas.drawText(
            rightPillText,
            pillRect.left + 8f * dp,
            pillRect.centerY() - (pm.ascent + pm.descent) / 2f,
            pillTextPaint
        );

        float maxLeftW = Math.max(40f * dp, pillRect.left - (padH + 14f * dp) - 8f * dp);
        String leftEllip = TextUtils.ellipsize(leftText, datePaint, maxLeftW, TextUtils.TruncateAt.END).toString();
        Paint.FontMetrics dm = datePaint.getFontMetrics();
        canvas.drawText(leftEllip, padH + 13f * dp, headerCenterY - (dm.ascent + dm.descent) / 2f, datePaint);

        return headerCenterY + 14f * dp;
    }

    private static void drawSpotlightWidget(
        Canvas canvas,
        ParsedWidgetData data,
        int width,
        int height,
        float dp
    ) {
        float padH = 13f * dp;
        float padV = 12f * dp;
        int mainTextColor = data.isLightText ? Color.parseColor("#F8FAFC") : Color.parseColor("#0F172A");
        int subTextColor = data.isLightText ? Color.argb(218, 226, 232, 240) : Color.argb(198, 51, 65, 85);

        String shortDate = data.datePillText;
        float contentTop = drawTopHeader(canvas, data, width, dp, padH, padV, shortDate, data.statusPillText);
        float contentBottom = height - padV;

        if (TextUtils.isEmpty(data.spotlightName)) {
            drawEmptyState(canvas, width, contentTop, contentBottom, dp, subTextColor, data.isLightText, data.todayCompleted);
            return;
        }

        float availW = width - padH * 2f;

        TextPaint badgePaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        badgePaint.setColor(data.accentColor);
        badgePaint.setTextSize(11.5f * dp);
        badgePaint.setTypeface(Typeface.DEFAULT_BOLD);

        String stText = data.spotlightStatus != null ? data.spotlightStatus : "下一节";
        float pillW = Math.min(availW, badgePaint.measureText(stText) + 16f * dp);
        float pillH = 21f * dp;
        float pillY = contentTop + 6f * dp;
        RectF stRect = new RectF(padH, pillY, padH + pillW, pillY + pillH);
        Paint stBg = new Paint(Paint.ANTI_ALIAS_FLAG);
        stBg.setColor(applyAlpha(data.accentColor, data.isLightText ? 0.22f : 0.16f));
        canvas.drawRoundRect(stRect, 10.5f * dp, 10.5f * dp, stBg);

        Paint.FontMetrics bm = badgePaint.getFontMetrics();
        String stEllip = TextUtils.ellipsize(stText, badgePaint, availW - 14f * dp, TextUtils.TruncateAt.END).toString();
        canvas.drawText(stEllip, padH + 8f * dp, stRect.centerY() - (bm.ascent + bm.descent) / 2f, badgePaint);

        TextPaint namePaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        namePaint.setColor(mainTextColor);
        namePaint.setTextSize(16.8f * dp);
        namePaint.setTypeface(Typeface.DEFAULT_BOLD);

        TextPaint locPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        locPaint.setColor(subTextColor);
        locPaint.setTextSize(11.2f * dp);

        String metaStr = !TextUtils.isEmpty(data.spotlightMeta) ? data.spotlightMeta : "";
        String locStr = data.spotlightLoc != null ? data.spotlightLoc : "";

        float locBaseline = contentBottom - 3f * dp;
        float metaBaseline = !TextUtils.isEmpty(metaStr) ? (locBaseline - 15f * dp) : locBaseline;

        float titleTop = stRect.bottom + 8f * dp;
        StaticLayout titleLayout = buildStaticLayout(data.spotlightName, namePaint, Math.round(availW));
        canvas.save();
        canvas.translate(padH, titleTop);
        int maxLines = titleLayout.getLineCount() > 1 && (metaBaseline - titleTop > 46f * dp) ? 2 : 1;
        for (int line = 0; line < Math.min(maxLines, titleLayout.getLineCount()); line++) {
            int start = titleLayout.getLineStart(line);
            int end = titleLayout.getLineEnd(line);
            String lineStr = data.spotlightName.substring(start, end).trim();
            if (line == maxLines - 1 && titleLayout.getLineCount() > maxLines) {
                lineStr = TextUtils.ellipsize(
                    data.spotlightName.substring(start), namePaint, availW, TextUtils.TruncateAt.END
                ).toString();
            }
            canvas.drawText(lineStr, 0f, titleLayout.getLineBaseline(line), namePaint);
        }
        canvas.restore();

        if (!TextUtils.isEmpty(metaStr)) {
            String metaEllip = TextUtils.ellipsize(metaStr, locPaint, availW, TextUtils.TruncateAt.END).toString();
            canvas.drawText(metaEllip, padH, metaBaseline, locPaint);
        }
        String locEllip = TextUtils.ellipsize(locStr, locPaint, availW, TextUtils.TruncateAt.END).toString();
        canvas.drawText(locEllip, padH, locBaseline, locPaint);
    }

    private static void drawMediumTodayWidget(
        Canvas canvas,
        ParsedWidgetData data,
        int width,
        int height,
        float dp
    ) {
        float padH = 14f * dp;
        float padV = 12f * dp;
        float contentTop = drawTopHeader(canvas, data, width, dp, padH, padV, data.datePillText, data.statusPillText);
        float contentBottom = height - padV;

        int subTextColor = data.isLightText ? Color.argb(215, 226, 232, 240) : Color.argb(195, 51, 65, 85);
        if (data.items.isEmpty()) {
            drawEmptyState(canvas, width, contentTop, contentBottom, dp, subTextColor, data.isLightText, data.todayCompleted);
            return;
        }

        float availH = Math.max(44f * dp, contentBottom - contentTop);
        float gap = 5.5f * dp;
        int maxFit = clampInt((int) ((availH + gap) / (38f * dp)), 2, 6);
        List<WidgetItemModel> visible = selectVisibleTodayRows(data.items, maxFit);
        drawCourseRows(canvas, data, visible, padH, contentTop, width - padH * 2f, availH, gap, dp);
    }

    private static void drawLargeTodayWidget(
        Canvas canvas,
        ParsedWidgetData data,
        int width,
        int height,
        float dp
    ) {
        float padH = 15f * dp;
        float padV = 13f * dp;
        float contentTop = drawTopHeader(canvas, data, width, dp, padH, padV, data.datePillText, data.statusPillText);
        float contentBottom = height - padV;
        int mainTextColor = data.isLightText ? Color.parseColor("#F8FAFC") : Color.parseColor("#0F172A");
        int subTextColor = data.isLightText ? Color.argb(215, 226, 232, 240) : Color.argb(195, 51, 65, 85);

        float yCursor = contentTop + 2f * dp;

        // 1. 顶部下一节/正在上课焦点大卡片（如有）
        if (!TextUtils.isEmpty(data.spotlightName) && height > 240f * dp) {
            float heroH = 60f * dp;
            RectF heroRect = new RectF(padH, yCursor, width - padH, yCursor + heroH);
            Paint heroBg = new Paint(Paint.ANTI_ALIAS_FLAG);
            heroBg.setColor(applyAlpha(data.accentColor, data.isLightText ? 0.19f : 0.13f));
            canvas.drawRoundRect(heroRect, 13f * dp, 13f * dp, heroBg);

            Paint heroBorder = new Paint(Paint.ANTI_ALIAS_FLAG);
            heroBorder.setStyle(Paint.Style.STROKE);
            heroBorder.setStrokeWidth(Math.max(1.2f, 1f * dp));
            heroBorder.setColor(applyAlpha(data.accentColor, 0.48f));
            canvas.drawRoundRect(heroRect, 13f * dp, 13f * dp, heroBorder);

            TextPaint stP = new TextPaint(Paint.ANTI_ALIAS_FLAG);
            stP.setColor(data.accentColor);
            stP.setTextSize(10.8f * dp);
            stP.setTypeface(Typeface.DEFAULT_BOLD);
            String stLine = TextUtils.ellipsize(
                data.spotlightStatus != null ? data.spotlightStatus : "课程提醒",
                stP, heroRect.width() - 22f * dp, TextUtils.TruncateAt.END
            ).toString();
            canvas.drawText(stLine, heroRect.left + 11f * dp, heroRect.top + 16f * dp, stP);

            TextPaint nmP = new TextPaint(Paint.ANTI_ALIAS_FLAG);
            nmP.setColor(mainTextColor);
            nmP.setTextSize(14.5f * dp);
            nmP.setTypeface(Typeface.DEFAULT_BOLD);
            String nmLine = TextUtils.ellipsize(
                data.spotlightName, nmP, heroRect.width() - 22f * dp, TextUtils.TruncateAt.END
            ).toString();
            canvas.drawText(nmLine, heroRect.left + 11f * dp, heroRect.top + 35f * dp, nmP);

            TextPaint lcP = new TextPaint(Paint.ANTI_ALIAS_FLAG);
            lcP.setColor(subTextColor);
            lcP.setTextSize(10.2f * dp);
            String lcFull = (data.spotlightLoc != null ? data.spotlightLoc : "")
                + (!TextUtils.isEmpty(data.spotlightMeta) ? " · " + data.spotlightMeta : "");
            String lcLine = TextUtils.ellipsize(lcFull, lcP, heroRect.width() - 22f * dp, TextUtils.TruncateAt.END).toString();
            canvas.drawText(lcLine, heroRect.left + 11f * dp, heroRect.top + 51f * dp, lcP);

            yCursor = heroRect.bottom + 8f * dp;
        }

        if (data.items.isEmpty()) {
            drawEmptyState(canvas, width, yCursor, contentBottom, dp, subTextColor, data.isLightText, data.todayCompleted);
            return;
        }

        // 不在桌面小组件强行拼接明日课程预告，避免下课后提前十几小时制造焦虑
        boolean showTomorrowPreview = false;

        float tomorrowBlockH = showTomorrowPreview ? (24f * dp + Math.min(2, data.tomorrowItems.size()) * 36f * dp) : 0f;
        float todayAvailH = Math.max(50f * dp, contentBottom - yCursor - (showTomorrowPreview ? (tomorrowBlockH + 8f * dp) : 0f));
        float gap = 5.5f * dp;
        int maxTodayFit = clampInt((int) ((todayAvailH + gap) / (40f * dp)), 2, 7);
        List<WidgetItemModel> visibleToday = selectVisibleTodayRows(data.items, maxTodayFit);

        float usedTodayH = drawCourseRows(canvas, data, visibleToday, padH, yCursor, width - padH * 2f, todayAvailH, gap, dp);

        if (showTomorrowPreview) {
            float tomTitleY = yCursor + usedTodayH + 14f * dp;
            TextPaint sectionPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
            sectionPaint.setColor(subTextColor);
            sectionPaint.setTextSize(10.5f * dp);
            sectionPaint.setTypeface(Typeface.DEFAULT_BOLD);
            canvas.drawText("明日课程预告 (" + data.tomorrowItems.size() + " 门)", padH + 2f * dp, tomTitleY, sectionPaint);

            float tomTop = tomTitleY + 6f * dp;
            float tomAvailH = Math.max(36f * dp, contentBottom - tomTop);
            List<WidgetItemModel> tomSlice = data.tomorrowItems.size() > 2
                ? data.tomorrowItems.subList(0, 2)
                : data.tomorrowItems;
            drawCourseRows(canvas, data, tomSlice, padH, tomTop, width - padH * 2f, tomAvailH, 5f * dp, dp);
        }
    }

    private static float drawCourseRows(
        Canvas canvas,
        ParsedWidgetData data,
        List<WidgetItemModel> list,
        float left,
        float top,
        float availW,
        float availH,
        float gap,
        float dp
    ) {
        if (list.isEmpty()) return 0f;
        int count = list.size();
        float idealRowH = count <= 2 ? 48f * dp : 42f * dp;
        float rowH = Math.min(idealRowH, (availH - gap * Math.max(0, count - 1)) / count);
        rowH = Math.max(30f * dp, rowH);

        int mainTextColor = data.isLightText ? Color.parseColor("#F8FAFC") : Color.parseColor("#0F172A");
        int subTextColor = data.isLightText ? Color.argb(215, 226, 232, 240) : Color.argb(195, 51, 65, 85);
        int pillBgColor = data.isLightText ? Color.argb(52, 255, 255, 255) : Color.argb(24, 15, 23, 42);

        int cardBgColor = data.isLightText
            ? Color.argb(50, 15, 23, 42)
            : Color.argb(198, 255, 255, 255);
        int cardStrokeColor = data.isLightText
            ? Color.argb(52, 255, 255, 255)
            : Color.argb(30, 15, 23, 42);

        Paint cardPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        Paint cardStroke = new Paint(Paint.ANTI_ALIAS_FLAG);
        cardStroke.setStyle(Paint.Style.STROKE);
        cardStroke.setStrokeWidth(Math.max(1f, 0.85f * dp));
        cardStroke.setColor(cardStrokeColor);

        TextPaint timeStartPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        timeStartPaint.setTextSize(10.8f * dp);
        timeStartPaint.setTypeface(Typeface.DEFAULT_BOLD);

        TextPaint timeEndPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        timeEndPaint.setTextSize(9.2f * dp);

        TextPaint coursePaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        coursePaint.setTextSize(12.2f * dp);
        coursePaint.setTypeface(Typeface.DEFAULT_BOLD);

        TextPaint locPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        locPaint.setTextSize(9.8f * dp);

        TextPaint badgePaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        badgePaint.setTextSize(9.2f * dp);
        badgePaint.setTypeface(Typeface.DEFAULT_BOLD);

        for (int i = 0; i < count; i++) {
            WidgetItemModel item = list.get(i);
            float y = top + i * (rowH + gap);
            RectF cardRect = new RectF(left, y, left + availW, y + rowH);
            float alphaFactor = (item.isFinished && !data.isTomorrowMode) ? 0.54f : 1f;

            cardPaint.setColor(applyAlpha(cardBgColor, alphaFactor));
            canvas.drawRoundRect(cardRect, 11.5f * dp, 11.5f * dp, cardPaint);
            canvas.drawRoundRect(cardRect, 11.5f * dp, 11.5f * dp, cardStroke);

            Paint barPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            barPaint.setColor(applyAlpha(item.accentColor, alphaFactor));
            RectF barRect = new RectF(
                cardRect.left + 7f * dp,
                cardRect.top + 6f * dp,
                cardRect.left + 10.5f * dp,
                cardRect.bottom - 6f * dp
            );
            canvas.drawRoundRect(barRect, 2f * dp, 2f * dp, barPaint);

            float timeX = cardRect.left + 16f * dp;
            timeStartPaint.setColor(applyAlpha(mainTextColor, alphaFactor));
            timeEndPaint.setColor(applyAlpha(subTextColor, alphaFactor));
            canvas.drawText(item.startTime, timeX, cardRect.centerY() - 2f * dp, timeStartPaint);
            canvas.drawText(item.endTime, timeX, cardRect.centerY() + 10.5f * dp, timeEndPaint);

            String tag = item.statusTag != null ? item.statusTag : "待上";
            float tagTextW = badgePaint.measureText(tag);
            float tagW = tagTextW + 12f * dp;
            float tagH = 16.5f * dp;
            RectF tagRect = new RectF(
                cardRect.right - 8f * dp - tagW,
                cardRect.centerY() - tagH / 2f,
                cardRect.right - 8f * dp,
                cardRect.centerY() + tagH / 2f
            );
            Paint tagBg = new Paint(Paint.ANTI_ALIAS_FLAG);
            if (item.isOngoing) {
                tagBg.setColor(applyAlpha(data.accentColor, 0.24f));
                badgePaint.setColor(data.accentColor);
            } else {
                tagBg.setColor(applyAlpha(pillBgColor, alphaFactor));
                badgePaint.setColor(applyAlpha(mainTextColor, alphaFactor * 0.9f));
            }
            canvas.drawRoundRect(tagRect, 8.2f * dp, 8.2f * dp, tagBg);
            Paint.FontMetrics bm = badgePaint.getFontMetrics();
            canvas.drawText(
                tag,
                tagRect.left + 6f * dp,
                tagRect.centerY() - (bm.ascent + bm.descent) / 2f,
                badgePaint
            );

            float mainX = cardRect.left + 58f * dp;
            float mainAvailW = Math.max(40f * dp, tagRect.left - 8f * dp - mainX);
            coursePaint.setColor(applyAlpha(mainTextColor, alphaFactor));
            locPaint.setColor(applyAlpha(subTextColor, alphaFactor));
            String titleEllip = TextUtils.ellipsize(item.name, coursePaint, mainAvailW, TextUtils.TruncateAt.END).toString();

            StringBuilder subSb = new StringBuilder();
            if (!TextUtils.isEmpty(item.location)) subSb.append("@").append(item.location);
            if (!TextUtils.isEmpty(item.teacher) && !"待定".equals(item.teacher)) {
                if (subSb.length() > 0) subSb.append(" · ");
                subSb.append(item.teacher);
            }
            if (!TextUtils.isEmpty(item.sectionText)) {
                if (subSb.length() > 0) subSb.append(" · ");
                subSb.append(item.sectionText);
            }
            String subEllip = TextUtils.ellipsize(subSb.toString(), locPaint, mainAvailW, TextUtils.TruncateAt.END).toString();
            canvas.drawText(titleEllip, mainX, cardRect.centerY() - 2f * dp, coursePaint);
            canvas.drawText(subEllip, mainX, cardRect.centerY() + 10.5f * dp, locPaint);
        }

        return count * rowH + Math.max(0, count - 1) * gap;
    }

    /**
     * WakeUp 风格桌面「本周课表网格 (4×4)」渲染器
     */
    private static void drawWeekGridWidget(
        Canvas canvas,
        ParsedWidgetData data,
        int width,
        int height,
        float dp
    ) {
        float padH = 4f * dp;
        float padV = 4f * dp;
        float gridTop = 2f * dp;

        boolean hasWeekendCourse = false;
        int maxSec = 10;
        for (WidgetItemModel m : data.weekItems) {
            if (m.dayOfWeek >= 6) hasWeekendCourse = true;
            if (m.endSection > maxSec) maxSec = m.endSection;
        }
        int numDays = (data.showWeekend || hasWeekendCourse) ? 7 : 5;
        maxSec = clampInt(maxSec, 10, 11);

        int mainTextColor = data.isLightText ? Color.parseColor("#F8FAFC") : Color.parseColor("#0F172A");
        int subTextColor = data.isLightText ? Color.argb(185, 203, 213, 225) : Color.argb(185, 71, 85, 105);

        float axisW = 16f * dp;
        float colHeaderH = 18f * dp;
        float colW = (width - padH * 2f - axisW) / numDays;
        float gridAreaTop = gridTop + colHeaderH + 2f * dp;
        float gridAreaBottom = height - padV;
        float secH = Math.max(12f * dp, (gridAreaBottom - gridAreaTop) / maxSec);

        // 1. 星期表头（高亮今天）
        TextPaint dayPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        dayPaint.setTextSize(10f * dp);
        dayPaint.setTypeface(Typeface.DEFAULT_BOLD);
        Paint.FontMetrics dmf = dayPaint.getFontMetrics();
        float dayCy = gridTop + colHeaderH / 2f;

        Paint todayPillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        todayPillPaint.setColor(applyAlpha(data.accentColor, data.isLightText ? 0.28f : 0.18f));

        for (int d = 1; d <= numDays; d++) {
            float cx = padH + axisW + (d - 0.5f) * colW;
            boolean isToday = (d == data.isoToday);
            if (isToday) {
                RectF r = new RectF(cx - 10f * dp, dayCy - 7.5f * dp, cx + 10f * dp, dayCy + 7.5f * dp);
                canvas.drawRoundRect(r, 7.5f * dp, 7.5f * dp, todayPillPaint);
                dayPaint.setColor(data.accentColor);
            } else {
                dayPaint.setColor(subTextColor);
            }
            dayPaint.setTextAlign(Paint.Align.CENTER);
            canvas.drawText("周" + WEEKDAY_SHORT[d - 1], cx, dayCy - (dmf.ascent + dmf.descent) / 2f, dayPaint);
        }

        // 2. 淡雅网格线 & 节次编号
        Paint linePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        linePaint.setColor(data.isLightText ? Color.argb(26, 255, 255, 255) : Color.argb(22, 15, 23, 42));
        linePaint.setStrokeWidth(Math.max(1f, 0.6f * dp));

        TextPaint axisPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        axisPaint.setColor(subTextColor);
        axisPaint.setTextSize(8.5f * dp);
        axisPaint.setTextAlign(Paint.Align.CENTER);
        Paint.FontMetrics amf = axisPaint.getFontMetrics();

        for (int s = 1; s <= maxSec; s++) {
            float y = gridAreaTop + (s - 1) * secH;
            if (s % 2 == 1) {
                canvas.drawLine(padH + axisW, y, width - padH, y, linePaint);
            }
            float rowCy = y + secH / 2f;
            canvas.drawText(String.valueOf(s), padH + axisW / 2f, rowCy - (amf.ascent + amf.descent) / 2f, axisPaint);
        }

        // 3. 按列 & 节次绘制 WakeUp 马卡龙不透明小课表卡片
        // 去重防同一格多卡叠画
        Set<String> occupied = new HashSet<>();
        Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        Paint strokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        strokePaint.setStyle(Paint.Style.STROKE);
        strokePaint.setStrokeWidth(Math.max(1f, 0.9f * dp));

        TextPaint cellNamePaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        cellNamePaint.setTypeface(Typeface.DEFAULT_BOLD);
        cellNamePaint.setTextSize(numDays <= 5 ? 9.2f * dp : 8.2f * dp);

        TextPaint cellLocPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        cellLocPaint.setTextSize(numDays <= 5 ? 7.8f * dp : 7.0f * dp);

        for (WidgetItemModel item : data.weekItems) {
            if (item.dayOfWeek < 1 || item.dayOfWeek > numDays) continue;
            int ss = clampInt(item.startSection, 1, maxSec);
            int es = clampInt(item.endSection, ss, maxSec);
            boolean overlaps = false;
            for (int k = ss; k <= es; k++) {
                if (occupied.contains(item.dayOfWeek + "-" + k)) {
                    overlaps = true;
                    break;
                }
            }
            if (overlaps) continue;
            for (int k = ss; k <= es; k++) {
                occupied.add(item.dayOfWeek + "-" + k);
            }

            float cLeft = padH + axisW + (item.dayOfWeek - 1) * colW + 1.5f * dp;
            float cRight = padH + axisW + item.dayOfWeek * colW - 1.5f * dp;
            float cTop = gridAreaTop + (ss - 1) * secH + 1.2f * dp;
            float cBottom = gridAreaTop + es * secH - 1.2f * dp;
            RectF cellRect = new RectF(cLeft, cTop, cRight, cBottom);

            int[] palette = wakeUpPalette(item.accentColor, data.isLightText);
            fillPaint.setColor(palette[0]);
            strokePaint.setColor(palette[1]);
            canvas.drawRoundRect(cellRect, 6.5f * dp, 6.5f * dp, fillPaint);
            canvas.drawRoundRect(cellRect, 6.5f * dp, 6.5f * dp, strokePaint);

            cellNamePaint.setColor(palette[2]);
            cellLocPaint.setColor(palette[3]);

            float innerPad = 3.0f * dp;
            int textW = Math.max(12, Math.round(cellRect.width() - innerPad * 2f));
            float curY = cellRect.top + innerPad;
            float maxY = cellRect.bottom - innerPad;

            StaticLayout nameLayout = buildStaticLayout(item.name, cellNamePaint, textW);
            int maxNameLines = (cellRect.height() > 38f * dp) ? 3 : 2;
            canvas.save();
            canvas.translate(cellRect.left + innerPad, curY);
            for (int ln = 0; ln < Math.min(maxNameLines, nameLayout.getLineCount()); ln++) {
                float baseY = nameLayout.getLineBaseline(ln);
                if (curY + baseY > maxY - 8f * dp && ln > 0) break;
                int sIdx = nameLayout.getLineStart(ln);
                int eIdx = nameLayout.getLineEnd(ln);
                String seg = item.name.substring(sIdx, eIdx).trim();
                canvas.drawText(seg, 0f, baseY, cellNamePaint);
            }
            canvas.restore();

            if (!TextUtils.isEmpty(item.location) && cellRect.height() > 26f * dp) {
                String locLabel = "@" + item.location;
                String locEllip = TextUtils.ellipsize(locLabel, cellLocPaint, textW, TextUtils.TruncateAt.END).toString();
                canvas.drawText(locEllip, cellRect.left + innerPad, cellRect.bottom - 3.5f * dp, cellLocPaint);
            }
        }

        if (data.weekItems.isEmpty()) {
            drawEmptyState(canvas, width, gridAreaTop, gridAreaBottom, dp, subTextColor, data.isLightText);
        }
    }

    private static int[] wakeUpPalette(int baseColor, boolean isDarkWidget) {
        float[] hsl = new float[3];
        colorToHsl(baseColor, hsl);
        float hue = hsl[0];
        if (isDarkWidget) {
            int bg = hslToColor(hue, Math.min(0.68f, Math.max(0.42f, hsl[1])), 0.25f);
            int border = hslToColor(hue, 0.72f, 0.44f);
            int txt = Color.parseColor("#F8FAFC");
            int sub = Color.parseColor("#E2E8F0");
            return new int[]{bg, border, txt, sub};
        }
        int bg = hslToColor(hue, 0.80f, 0.90f);
        int border = hslToColor(hue, 0.72f, 0.58f);
        int txt = hslToColor(hue, 0.56f, 0.16f);
        int sub = hslToColor(hue, 0.46f, 0.24f);
        return new int[]{bg, border, txt, sub};
    }

    private static void colorToHsl(int color, float[] outHsl) {
        float r = Color.red(color) / 255f;
        float g = Color.green(color) / 255f;
        float b = Color.blue(color) / 255f;
        float max = Math.max(r, Math.max(g, b));
        float min = Math.min(r, Math.min(g, b));
        float d = max - min;
        float h = 0f;
        float s = 0f;
        float l = (max + min) / 2f;
        if (d > 0f) {
            s = l > 0.5f ? d / (2f - max - min) : d / (max + min);
            if (max == r) h = ((g - b) / d + (g < b ? 6f : 0f));
            else if (max == g) h = ((b - r) / d + 2f);
            else h = ((r - g) / d + 4f);
            h *= 60f;
        }
        outHsl[0] = h;
        outHsl[1] = s;
        outHsl[2] = l;
    }

    private static int hslToColor(float h, float s, float l) {
        float c = (1f - Math.abs(2f * l - 1f)) * s;
        float x = c * (1f - Math.abs((h / 60f) % 2f - 1f));
        float m = l - c / 2f;
        float r = 0f, g = 0f, b = 0f;
        if (h < 60f) { r = c; g = x; }
        else if (h < 120f) { r = x; g = c; }
        else if (h < 180f) { g = c; b = x; }
        else if (h < 240f) { g = x; b = c; }
        else if (h < 300f) { r = x; b = c; }
        else { r = c; b = x; }
        return Color.rgb(
            clampInt(Math.round((r + m) * 255f), 0, 255),
            clampInt(Math.round((g + m) * 255f), 0, 255),
            clampInt(Math.round((b + m) * 255f), 0, 255)
        );
    }

    @SuppressWarnings("deprecation")
    private static StaticLayout buildStaticLayout(String text, TextPaint paint, int widthPx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return StaticLayout.Builder.obtain(text, 0, text.length(), paint, Math.max(10, widthPx))
                .setAlignment(Layout.Alignment.ALIGN_NORMAL)
                .setLineSpacing(0f, 1.05f)
                .setIncludePad(false)
                .build();
        }
        return new StaticLayout(text, paint, Math.max(10, widthPx), Layout.Alignment.ALIGN_NORMAL, 1.05f, 0f, false);
    }

    private static List<WidgetItemModel> selectVisibleTodayRows(List<WidgetItemModel> source, int maxRows) {
        if (source.size() <= maxRows) return source;
        int skipFinished = 0;
        int excess = source.size() - maxRows;
        while (skipFinished < excess && skipFinished < source.size() && source.get(skipFinished).isFinished) {
            skipFinished++;
        }
        int end = Math.min(source.size(), skipFinished + maxRows);
        return source.subList(skipFinished, end);
    }

    private static void drawEmptyState(
        Canvas canvas,
        int width,
        float contentTop,
        float contentBottom,
        float dp,
        int subTextColor,
        boolean isLightText
    ) {
        drawEmptyState(canvas, width, contentTop, contentBottom, dp, subTextColor, isLightText, false);
    }

    private static void drawEmptyState(
        Canvas canvas,
        int width,
        float contentTop,
        float contentBottom,
        float dp,
        int subTextColor,
        boolean isLightText,
        boolean todayCompleted
    ) {
        RectF box = new RectF(16f * dp, contentTop + 4f * dp, width - 16f * dp, Math.max(contentTop + 44f * dp, contentBottom - 4f * dp));
        Paint bg = new Paint(Paint.ANTI_ALIAS_FLAG);
        bg.setColor(isLightText ? Color.argb(38, 15, 23, 42) : Color.argb(150, 255, 255, 255));
        canvas.drawRoundRect(box, 14f * dp, 14f * dp, bg);

        TextPaint tp = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        tp.setColor(subTextColor);
        tp.setTextSize(12.2f * dp);
        tp.setTextAlign(Paint.Align.CENTER);
        Paint.FontMetrics fm = tp.getFontMetrics();
        String msg = todayCompleted ? "今日课程已全部修完 · 好好休息" : "今日暂无排课 · 享受轻松时光";
        canvas.drawText(msg, box.centerX(), box.centerY() - (fm.ascent + fm.descent) / 2f, tp);
    }

    private static ParsedWidgetData parsePayload(String payloadStr) {
        ParsedWidgetData data = new ParsedWidgetData();
        try {
            if (payloadStr == null || payloadStr.isEmpty()) return data;
            JSONObject json = new JSONObject(payloadStr);
            data.isLightText = json.optBoolean("isLightText", true);
            data.hasScrim = json.optBoolean("hasScrim", false);
            data.scrimColor = safeColor(json.optString("scrimColorHex", "#060D1A"), Color.parseColor("#060D1A"));
            data.scrimAlpha = (float) json.optDouble("scrimAlpha", 0.3);
            data.accentColor = safeColor(json.optString("accentHex", "#34D399"), Color.parseColor("#34D399"));
            data.hasCustomBg = json.optBoolean("hasCustomBg", false);
            data.bgPosX = (float) Math.max(0.0, Math.min(100.0, json.optDouble("customBgPosX", 50.0)));
            data.bgPosY = (float) Math.max(0.0, Math.min(100.0, json.optDouble("customBgPosY", 50.0)));
            data.bgZoom = (float) Math.max(1.0, Math.min(2.5, json.optDouble("customBgZoom", 1.0)));
            data.syncStyleToDesktop = json.optBoolean("syncStyleToDesktop", true);
            String sizeKey = json.optString("size", "");
            if ("compact".equals(sizeKey)) {
                data.preferredStyle = WidgetStyle.SPOTLIGHT_2X2;
            } else if ("medium".equals(sizeKey)) {
                data.preferredStyle = WidgetStyle.TODAY_MEDIUM;
            } else if ("large".equals(sizeKey)) {
                data.preferredStyle = WidgetStyle.TODAY_LARGE;
            } else if ("week".equals(sizeKey)) {
                data.preferredStyle = WidgetStyle.WEEK_GRID;
            }
            data.showWeekend = json.optBoolean("showWeekend", false);
            data.leadMinutes = Math.max(1, json.optInt("leadMinutes", 15));

            JSONArray gradArr = json.optJSONArray("gradColors");
            if (gradArr != null && gradArr.length() >= 3) {
                data.gradColors = new int[]{
                    safeColor(gradArr.optString(0), data.gradColors[0]),
                    safeColor(gradArr.optString(1), data.gradColors[1]),
                    safeColor(gradArr.optString(2), data.gradColors[2])
                };
            }

            if (json.has("courses") && json.has("bellSchedule")) {
                LiveComputed computed = computeLiveSchedule(json);
                data.currentWeek = computed.currentWeek;
                data.isoToday = computed.isoToday;
                data.datePillText = computed.datePillText;
                data.statusPillText = computed.statusPillText;
                data.isTomorrowMode = computed.isTomorrowMode;
                data.todayCompleted = computed.todayCompleted;
                data.items = computed.items;
                data.tomorrowItems = computed.tomorrowItems;
                data.weekItems = computed.weekItems;
                data.spotlightStatus = computed.spotlightStatus;
                data.spotlightName = computed.spotlightName;
                data.spotlightLoc = computed.spotlightLoc;
                data.spotlightMeta = computed.spotlightMeta;
            } else {
                data.datePillText = json.optString("datePillText", data.datePillText);
                data.statusPillText = json.optString("statusPillText", data.statusPillText);
                data.isTomorrowMode = json.optBoolean("isTomorrowMode", false);
                JSONObject spot = json.optJSONObject("spotlight");
                if (spot != null) {
                    data.spotlightStatus = spot.optString("statusText", "");
                    data.spotlightName = spot.optString("name", "");
                    data.spotlightLoc = spot.optString("locationText", "");
                }
                JSONArray arr = json.optJSONArray("items");
                if (arr != null) {
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject it = arr.getJSONObject(i);
                        WidgetItemModel m = new WidgetItemModel();
                        m.startTime = it.optString("startTime", "08:00");
                        m.endTime = it.optString("endTime", "09:40");
                        m.name = it.optString("name", "");
                        m.location = it.optString("location", "");
                        m.teacher = it.optString("teacher", "");
                        m.sectionText = it.optString("sectionText", "");
                        m.statusTag = it.optString("statusTag", "");
                        m.isFinished = it.optBoolean("isFinished", false);
                        m.isOngoing = it.optBoolean("isOngoing", false);
                        m.accentColor = safeColor(it.optString("accentHex", "#0B7050"), Color.parseColor("#0B7050"));
                        data.items.add(m);
                    }
                }
            }
        } catch (Exception ignored) {}
        return data;
    }

    private static class LiveComputed {
        int currentWeek;
        int isoToday;
        String datePillText;
        String statusPillText;
        boolean isTomorrowMode;
        boolean todayCompleted;
        List<WidgetItemModel> items = new ArrayList<>();
        List<WidgetItemModel> tomorrowItems = new ArrayList<>();
        List<WidgetItemModel> weekItems = new ArrayList<>();
        String spotlightStatus;
        String spotlightName;
        String spotlightLoc;
        String spotlightMeta;
    }

    private static LiveComputed computeLiveSchedule(JSONObject json) {
        LiveComputed out = new LiveComputed();
        Calendar cal = Calendar.getInstance();
        int calDow = cal.get(Calendar.DAY_OF_WEEK);
        int isoToday = calDow == Calendar.SUNDAY ? 7 : (calDow - 1);
        int tomorrowDay = isoToday == 7 ? 1 : (isoToday + 1);
        int nowMins = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE);

        int maxWeeks = json.optInt("maxWeeks", 20);
        int leadMinutes = Math.max(1, json.optInt("leadMinutes", 15));
        int week = calculateWeekNumber(
            json.optString("semesterStartMonday", ""),
            maxWeeks,
            json.optInt("currentWeek", 1)
        );
        int tomorrowWeek = isoToday == 7 ? Math.min(maxWeeks, week + 1) : week;

        out.currentWeek = week;
        out.isoToday = isoToday;
        out.datePillText = "第" + week + "周 · "
            + (cal.get(Calendar.MONTH) + 1) + "/" + cal.get(Calendar.DAY_OF_MONTH)
            + " " + WEEKDAY_NAMES[isoToday - 1];

        Map<Integer, String[]> bellMap = new HashMap<>();
        JSONArray bells = json.optJSONArray("bellSchedule");
        if (bells != null) {
            for (int i = 0; i < bells.length(); i++) {
                JSONObject b = bells.optJSONObject(i);
                if (b != null) {
                    bellMap.put(
                        b.optInt("section", i + 1),
                        new String[]{b.optString("startTime", "08:00"), b.optString("endTime", "08:45")}
                    );
                }
            }
        }

        List<WidgetItemModel> todayList = new ArrayList<>();
        List<WidgetItemModel> tomorrowList = new ArrayList<>();
        List<WidgetItemModel> weekList = new ArrayList<>();
        JSONArray courses = json.optJSONArray("courses");
        if (courses != null) {
            for (int i = 0; i < courses.length(); i++) {
                JSONObject c = courses.optJSONObject(i);
                if (c == null) continue;
                int cDay = c.optInt("dayOfWeek", 0);
                Set<Integer> weeksSet = new HashSet<>();
                JSONArray wArr = c.optJSONArray("weeks");
                if (wArr != null) {
                    for (int w = 0; w < wArr.length(); w++) weeksSet.add(wArr.optInt(w));
                }

                if (weeksSet.contains(week)) {
                    weekList.add(buildItemModel(c, bellMap, nowMins, false));
                }
                if (cDay == isoToday && weeksSet.contains(week)) {
                    todayList.add(buildItemModel(c, bellMap, nowMins, false));
                }
                if (cDay == tomorrowDay && weeksSet.contains(tomorrowWeek)) {
                    tomorrowList.add(buildItemModel(c, bellMap, nowMins, true));
                }
            }
        }

        todayList = deduplicateDayCourses(todayList);
        tomorrowList = deduplicateDayCourses(tomorrowList);
        weekList = deduplicateDayCourses(weekList);

        Comparator<WidgetItemModel> secSort = (a, b) -> {
            int dc = Integer.compare(a.dayOfWeek, b.dayOfWeek);
            return dc != 0 ? dc : Integer.compare(a.startSection, b.startSection);
        };
        Collections.sort(todayList, secSort);
        Collections.sort(tomorrowList, secSort);
        Collections.sort(weekList, secSort);

        out.tomorrowItems = tomorrowList;
        out.weekItems = weekList;

        int remainingCount = 0;
        for (WidgetItemModel m : todayList) {
            if (!m.isFinished) remainingCount++;
        }
        // 严格只展示今天的课程与完成状态，绝不在下午下课后自动切到明日课表或显示“明天 12小时后”
        out.isTomorrowMode = false;
        out.todayCompleted = !todayList.isEmpty() && remainingCount == 0;
        out.items = todayList;

        if (todayList.isEmpty()) {
            out.statusPillText = "今日无课";
        } else if (remainingCount == 0) {
            out.statusPillText = "今日已修完";
        } else {
            out.statusPillText = "待上 " + remainingCount + " 节";
        }

        NextSpot spot = findNextSpot(courses, bellMap, isoToday, week, nowMins, maxWeeks);
        if (spot != null) {
            out.spotlightName = spot.name;
            out.spotlightLoc = "@" + spot.location;
            out.spotlightMeta = spot.startTime + "-" + spot.endTime
                + ((!TextUtils.isEmpty(spot.teacher) && !"待定".equals(spot.teacher)) ? (" · " + spot.teacher) : "")
                + " · " + spot.sectionText;
            if (spot.ongoing) {
                out.spotlightStatus = "上课中 · 距下课 " + formatDur(spot.minutesLeft);
            } else if (spot.minutesUntilStart <= leadMinutes) {
                out.spotlightStatus = "即将上课 · " + formatDur(spot.minutesUntilStart) + "后 · " + spot.startTime;
            } else {
                out.spotlightStatus = "今日下一节 · " + spot.startTime;
            }
        }
        return out;
    }

    /**
     * Java 侧兜底去重：合并截断名称幽灵课（如 "高等数学(.." + "见教务通知" vs "高等数学(A1)" + "教4-403"）
     */
    private static List<WidgetItemModel> deduplicateDayCourses(List<WidgetItemModel> input) {
        List<WidgetItemModel> result = new ArrayList<>();
        for (WidgetItemModel cand : input) {
            int matchIdx = -1;
            for (int i = 0; i < result.size(); i++) {
                WidgetItemModel cur = result.get(i);
                if (cur.dayOfWeek == cand.dayOfWeek
                    && cur.startSection == cand.startSection
                    && cur.endSection == cand.endSection
                    && namesRepresentSameCourse(cur.name, cand.name)) {
                    matchIdx = i;
                    break;
                }
            }
            if (matchIdx < 0) {
                result.add(cand);
            } else {
                WidgetItemModel existing = result.get(matchIdx);
                if (courseRichnessScore(cand) > courseRichnessScore(existing)) {
                    result.set(matchIdx, cand);
                }
            }
        }
        return result;
    }

    private static boolean namesRepresentSameCourse(String a, String b) {
        String ca = normalizeNameForMatch(a);
        String cb = normalizeNameForMatch(b);
        if (ca.isEmpty() || cb.isEmpty()) return false;
        if (ca.equals(cb)) return true;
        boolean aTrunc = isTruncatedName(a);
        boolean bTrunc = isTruncatedName(b);
        if (aTrunc && ca.length() >= 2 && cb.startsWith(ca)) return true;
        if (bTrunc && cb.length() >= 2 && ca.startsWith(cb)) return true;
        return ca.startsWith(cb + "(") || cb.startsWith(ca + "(");
    }

    private static boolean isTruncatedName(String name) {
        if (name == null) return false;
        String t = name.trim();
        return t.endsWith("..") || t.endsWith("…") || t.endsWith("。。");
    }

    private static String normalizeNameForMatch(String name) {
        if (name == null) return "";
        String t = name.trim().replace("（", "(").replace("）", ")");
        t = t.replaceAll("(?:\\.{2,}|…+|。{2,})$", "");
        t = t.replaceAll("[(\\s]+$", "");
        return t.replaceAll("\\s+", "");
    }

    private static int courseRichnessScore(WidgetItemModel m) {
        int score = 0;
        if (!isTruncatedName(m.name)) score += 20;
        if (!TextUtils.isEmpty(m.location) && !"待定".equals(m.location)
            && !m.location.contains("见教务") && !m.location.contains("见微门户")) {
            score += 30 + Math.min(15, m.location.length());
        }
        if (!TextUtils.isEmpty(m.teacher) && !"待定".equals(m.teacher)) {
            score += 10;
        }
        return score;
    }

    private static class NextSpot {
        String name;
        String location;
        String teacher;
        String startTime;
        String endTime;
        String sectionText;
        boolean ongoing;
        int minutesLeft;
        int minutesUntilStart;
        int dayOffset;
    }

    private static NextSpot findNextSpot(
        JSONArray courses,
        Map<Integer, String[]> bellMap,
        int isoToday,
        int week,
        int nowMins,
        int maxWeeks
    ) {
        if (courses == null) return null;
        NextSpot ongoing = null;
        int ongoingStart = Integer.MAX_VALUE;
        NextSpot upcoming = null;
        // 仅在当天（offset == 0）查找正在上或尚未开始的课，当天课程修完后立即安静收尾
        for (int offset = 0; offset < 1; offset++) {
            int day = ((isoToday - 1 + offset) % 7) + 1;
            int courseWeek = week + (isoToday - 1 + offset) / 7;
            if (courseWeek < 1 || courseWeek > Math.max(1, maxWeeks)) continue;
            for (int i = 0; i < courses.length(); i++) {
                JSONObject c = courses.optJSONObject(i);
                if (c == null || c.optInt("dayOfWeek", 0) != day) continue;
                if (!weeksContain(c.optJSONArray("weeks"), courseWeek)) continue;
                int ss = c.optInt("startSection", 1);
                int es = c.optInt("endSection", ss);
                String[] lastBell = findLastBell(bellMap);
                String[] sBell = bellMap.get(ss);
                if (sBell == null) sBell = lastBell;
                String[] eBell = bellMap.get(es);
                if (eBell == null) eBell = (lastBell != null ? lastBell : sBell);
                String startTime = sBell != null ? sBell[0] : "08:00";
                String endTime = eBell != null ? eBell[1] : (sBell != null ? sBell[1] : "09:40");
                int startM = parseHHMM(startTime);
                int endM = parseHHMM(endTime);
                if (endM <= startM) endM = Math.min(23 * 60 + 55, startM + 45);
                int endAbs = offset * 1440 + endM;
                if (endAbs <= nowMins) continue;
                boolean isOngoing = offset == 0 && nowMins >= startM && nowMins < endM;
                int until = offset * 1440 + startM - nowMins;
                if (isOngoing) {
                    if (ongoing == null || startM < ongoingStart) {
                        ongoingStart = startM;
                        ongoing = new NextSpot();
                        ongoing.name = c.optString("name", "");
                        ongoing.location = c.optString("location", "");
                        ongoing.teacher = c.optString("teacher", "");
                        ongoing.startTime = startTime;
                        ongoing.endTime = endTime;
                        ongoing.sectionText = "第" + ss + "-" + es + "节";
                        ongoing.ongoing = true;
                        ongoing.dayOffset = 0;
                        ongoing.minutesLeft = Math.max(0, endM - nowMins);
                        ongoing.minutesUntilStart = 0;
                    }
                    continue;
                }
                if (until < 0) continue;
                if (upcoming == null || until < upcoming.minutesUntilStart) {
                    upcoming = new NextSpot();
                    upcoming.name = c.optString("name", "");
                    upcoming.location = c.optString("location", "");
                    upcoming.teacher = c.optString("teacher", "");
                    upcoming.startTime = startTime;
                    upcoming.endTime = endTime;
                    upcoming.sectionText = "第" + ss + "-" + es + "节";
                    upcoming.ongoing = false;
                    upcoming.dayOffset = offset;
                    upcoming.minutesUntilStart = until;
                    upcoming.minutesLeft = 0;
                }
            }
        }
        return ongoing != null ? ongoing : upcoming;
    }

    private static boolean weeksContain(JSONArray weeks, int week) {
        if (weeks == null) return false;
        for (int i = 0; i < weeks.length(); i++) {
            if (weeks.optInt(i) == week) return true;
        }
        return false;
    }

    private static String[] findLastBell(Map<Integer, String[]> bellMap) {
        if (bellMap == null || bellMap.isEmpty()) return null;
        int maxSec = -1;
        String[] best = null;
        for (Map.Entry<Integer, String[]> entry : bellMap.entrySet()) {
            if (entry.getKey() > maxSec) {
                maxSec = entry.getKey();
                best = entry.getValue();
            }
        }
        return best;
    }

    private static WidgetItemModel buildItemModel(
        JSONObject c,
        Map<Integer, String[]> bellMap,
        int nowMins,
        boolean isTomorrow
    ) {
        WidgetItemModel m = new WidgetItemModel();
        int ss = c.optInt("startSection", 1);
        int es = c.optInt("endSection", ss + 1);
        String[] lastBell = findLastBell(bellMap);
        String[] sBell = bellMap.get(ss);
        if (sBell == null) sBell = lastBell;
        String[] eBell = bellMap.get(es);
        if (eBell == null) eBell = (lastBell != null ? lastBell : sBell);
        m.dayOfWeek = c.optInt("dayOfWeek", 1);
        m.startSection = ss;
        m.endSection = es;
        m.startTime = sBell != null ? sBell[0] : "08:00";
        m.endTime = eBell != null ? eBell[1] : (sBell != null ? sBell[1] : "09:40");
        m.name = c.optString("name", "");
        m.location = c.optString("location", "");
        m.teacher = c.optString("teacher", "");
        m.sectionText = "第" + ss + "-" + es + "节";
        m.accentColor = safeColor(c.optString("color", "#0B7050"), Color.parseColor("#0B7050"));

        int startM = parseHHMM(m.startTime);
        int endM = parseHHMM(m.endTime);
        if (endM <= startM) endM = Math.min(23 * 60 + 55, startM + 45);
        if (isTomorrow) {
            m.isFinished = false;
            m.isOngoing = false;
            m.statusTag = "明日";
        } else if (nowMins >= endM) {
            m.isFinished = true;
            m.isOngoing = false;
            m.statusTag = "已结束";
        } else if (nowMins >= startM) {
            m.isFinished = false;
            m.isOngoing = true;
            m.minutesLeft = Math.max(0, endM - nowMins);
            m.statusTag = "上课中";
        } else {
            m.isFinished = false;
            m.isOngoing = false;
            m.minutesUntilStart = Math.max(0, startM - nowMins);
            m.statusTag = "待上";
        }
        return m;
    }

    private static int calculateWeekNumber(String mondayStr, int maxWeeks, int fallback) {
        if (mondayStr == null || mondayStr.isEmpty()) return fallback;
        try {
            SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            Date start = sdf.parse(mondayStr);
            if (start == null) return fallback;
            long diffDays = (System.currentTimeMillis() - start.getTime()) / (24L * 3600L * 1000L);
            if (diffDays < 0) return 1;
            int w = (int) (diffDays / 7L) + 1;
            return clampInt(w, 1, Math.max(1, maxWeeks));
        } catch (Exception e) {
            return fallback;
        }
    }

    private static int parseHHMM(String hhmm) {
        try {
            String[] p = hhmm.split(":");
            return Integer.parseInt(p[0]) * 60 + Integer.parseInt(p[1]);
        } catch (Exception e) {
            return 8 * 60;
        }
    }

    private static String formatDur(int mins) {
        if (mins <= 0) return "即将开始";
        int days = mins / 1440;
        int hours = (mins % 1440) / 60;
        int minutes = mins % 60;
        if (days == 0 && hours == 0) return Math.max(1, minutes) + "分钟";
        StringBuilder text = new StringBuilder();
        if (days > 0) text.append(days).append("天");
        if (hours > 0) text.append(hours).append("小时");
        if (minutes > 0) text.append(minutes).append("分");
        return text.toString();
    }

    private static String buildDefaultDatePill() {
        Calendar cal = Calendar.getInstance();
        int calDow = cal.get(Calendar.DAY_OF_WEEK);
        int isoToday = calDow == Calendar.SUNDAY ? 7 : (calDow - 1);
        return "第1周 · " + (cal.get(Calendar.MONTH) + 1) + "/" + cal.get(Calendar.DAY_OF_MONTH)
            + " " + WEEKDAY_NAMES[isoToday - 1];
    }

    private static void drawFocalCrop(
        Canvas canvas,
        Bitmap src,
        int dstW,
        int dstH,
        float posXPercent,
        float posYPercent,
        float zoom
    ) {
        int srcW = Math.max(1, src.getWidth());
        int srcH = Math.max(1, src.getHeight());
        float srcRatio = (float) srcW / srcH;
        float dstRatio = (float) Math.max(1, dstW) / Math.max(1, dstH);

        float baseCropW;
        float baseCropH;
        if (srcRatio > dstRatio) {
            baseCropH = srcH;
            baseCropW = srcH * dstRatio;
        } else {
            baseCropW = srcW;
            baseCropH = srcW / dstRatio;
        }

        float safeZoom = Math.max(1.0f, Math.min(2.5f, zoom));
        int cropW = clampInt(Math.round(baseCropW / safeZoom), 1, srcW);
        int cropH = clampInt(Math.round(baseCropH / safeZoom), 1, srcH);

        float fx = Math.max(0f, Math.min(100f, posXPercent)) / 100f;
        float fy = Math.max(0f, Math.min(100f, posYPercent)) / 100f;
        int maxLeft = Math.max(0, srcW - cropW);
        int maxTop = Math.max(0, srcH - cropH);
        int left = clampInt(Math.round(maxLeft * fx), 0, maxLeft);
        int top = clampInt(Math.round(maxTop * fy), 0, maxTop);

        Rect srcRect = new Rect(left, top, left + cropW, top + cropH);
        Paint paint = new Paint(Paint.FILTER_BITMAP_FLAG | Paint.ANTI_ALIAS_FLAG);
        canvas.drawBitmap(src, srcRect, new Rect(0, 0, dstW, dstH), paint);
    }

    private static int safeColor(String hex, int fallback) {
        try {
            return Color.parseColor(hex);
        } catch (Exception e) {
            return fallback;
        }
    }

    private static int applyAlpha(int color, float factor) {
        int a = clampInt(Math.round(Color.alpha(color) * factor), 0, 255);
        return Color.argb(a, Color.red(color), Color.green(color), Color.blue(color));
    }

    private static int clampInt(int v, int min, int max) {
        return Math.max(min, Math.min(max, v));
    }
}
