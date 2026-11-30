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
import android.text.TextPaint;
import android.text.TextUtils;
import android.util.SizeF;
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

    private static final String[] WEEKDAY_NAMES = {"周一", "周二", "周三", "周四", "周五", "周六", "周日"};

    private static class WidgetItemModel {
        String startTime;
        String endTime;
        String name;
        String location;
        String sectionText;
        String statusTag;
        boolean isFinished;
        boolean isOngoing;
        int accentColor;
        int startSection;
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
        boolean isCompact = false;
        boolean hasCustomBg = false;
        String datePillText = buildDefaultDatePill();
        String statusPillText = "今日无课";
        boolean isTomorrowMode = false;
        List<WidgetItemModel> items = new ArrayList<>();
        String spotlightStatus;
        String spotlightName;
        String spotlightLoc;
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            renderWidget(context, appWidgetManager, appWidgetId);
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
        renderWidget(context, appWidgetManager, appWidgetId);
    }

    public static void updateAllWidgets(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        ComponentName componentName = new ComponentName(context, TodayScheduleWidgetProvider.class);
        int[] ids = manager.getAppWidgetIds(componentName);
        if (ids != null && ids.length > 0) {
            for (int id : ids) {
                renderWidget(context, manager, id);
            }
        }
    }

    @SuppressWarnings("deprecation")
    private static void renderWidget(Context context, AppWidgetManager manager, int appWidgetId) {
        SharedPreferences prefs = context.getSharedPreferences(
            ScheduleWidgetPlugin.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        String payloadStr = prefs.getString(ScheduleWidgetPlugin.KEY_PAYLOAD, "");
        ParsedWidgetData parsed = parsePayload(payloadStr);
        Bundle options = manager.getAppWidgetOptions(appWidgetId);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && options != null) {
            ArrayList<SizeF> sizes = options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
            if (sizes != null && !sizes.isEmpty()) {
                Map<SizeF, RemoteViews> viewMap = new LinkedHashMap<>();
                int maxEntries = Math.min(4, sizes.size());
                float densityScale = sizes.size() > 1 ? 1.85f : 2.3f;
                for (int i = 0; i < maxEntries; i++) {
                    SizeF sz = sizes.get(i);
                    float wDp = sz.getWidth() > 60f ? sz.getWidth() : 320f;
                    float hDp = sz.getHeight() > 60f ? sz.getHeight() : 184f;
                    RemoteViews rv = buildRemoteViewsForDp(
                        context, appWidgetId, parsed, wDp, hDp, densityScale, false
                    );
                    viewMap.put(sz, rv);
                }
                manager.updateAppWidget(appWidgetId, new RemoteViews(viewMap));
                return;
            }
        }

        int minWidthDp = options != null ? options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 320) : 320;
        // 竖屏实际高度对应 OPTION_APPWIDGET_MAX_HEIGHT（OPTION_APPWIDGET_MIN_HEIGHT 是横屏高度）
        int portraitHeightDp = options != null ? options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0) : 0;
        if (portraitHeightDp <= 0 && options != null) {
            portraitHeightDp = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 184);
        }
        if (minWidthDp < 160) minWidthDp = 320;
        if (portraitHeightDp < 110) portraitHeightDp = 184;

        boolean clipBg = Build.VERSION.SDK_INT < Build.VERSION_CODES.S;
        RemoteViews views = buildRemoteViewsForDp(
            context, appWidgetId, parsed, minWidthDp, portraitHeightDp, 2.2f, clipBg
        );
        manager.updateAppWidget(appWidgetId, views);
    }

    private static RemoteViews buildRemoteViewsForDp(
        Context context,
        int appWidgetId,
        ParsedWidgetData data,
        float widthDp,
        float heightDp,
        float scale,
        boolean clipBgRounded
    ) {
        int bgW = clampInt(Math.round(widthDp * Math.min(scale, 2.0f)), 420, 720);
        int bgH = clampInt(Math.round(heightDp * Math.min(scale, 2.0f)), 240, 480);

        int fgW = clampInt(Math.round(widthDp * scale), 480, 880);
        int fgH = clampInt(Math.round(heightDp * scale), 260, 560);

        Bitmap bgBitmap = drawBackgroundBitmap(context, data, bgW, bgH, clipBgRounded);
        Bitmap fgBitmap = drawForegroundBitmap(data, fgW, fgH, clipBgRounded);

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_today_schedule);
        views.setImageViewBitmap(R.id.widget_bg_view, bgBitmap);
        views.setImageViewBitmap(R.id.widget_canvas_view, fgBitmap);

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

    private static ParsedWidgetData parsePayload(String payloadStr) {
        ParsedWidgetData data = new ParsedWidgetData();
        try {
            if (payloadStr == null || payloadStr.isEmpty()) return data;
            JSONObject json = new JSONObject(payloadStr);
            data.isCompact = "compact".equals(json.optString("size", "medium"));
            data.isLightText = json.optBoolean("isLightText", true);
            data.hasScrim = json.optBoolean("hasScrim", false);
            data.scrimColor = safeColor(json.optString("scrimColorHex", "#060D1A"), Color.parseColor("#060D1A"));
            data.scrimAlpha = (float) json.optDouble("scrimAlpha", 0.3);
            data.accentColor = safeColor(json.optString("accentHex", "#34D399"), Color.parseColor("#34D399"));
            data.hasCustomBg = json.optBoolean("hasCustomBg", false);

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
                data.datePillText = computed.datePillText;
                data.statusPillText = computed.statusPillText;
                data.isTomorrowMode = computed.isTomorrowMode;
                data.items = computed.items;
                data.spotlightStatus = computed.spotlightStatus;
                data.spotlightName = computed.spotlightName;
                data.spotlightLoc = computed.spotlightLoc;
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
                    for (int i = 0; i < arr.length() && i < 4; i++) {
                        JSONObject it = arr.getJSONObject(i);
                        WidgetItemModel m = new WidgetItemModel();
                        m.startTime = it.optString("startTime", "08:00");
                        m.endTime = it.optString("endTime", "09:40");
                        m.name = it.optString("name", "");
                        m.location = it.optString("location", "");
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

    private static Bitmap drawBackgroundBitmap(
        Context context,
        ParsedWidgetData data,
        int width,
        int height,
        boolean clipRounded
    ) {
        Bitmap bmp = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);
        float s = Math.min(width / 320f, height / 184f);
        RectF rootRect = new RectF(0f, 0f, width, height);

        if (clipRounded) {
            Path clipPath = new Path();
            clipPath.addRoundRect(rootRect, 22f * s, 22f * s, Path.Direction.CW);
            canvas.clipPath(clipPath);
        }

        boolean drewCustom = false;
        if (data.hasCustomBg) {
            File bgFile = new File(context.getFilesDir(), ScheduleWidgetPlugin.BG_FILE_NAME);
            if (bgFile.exists()) {
                Bitmap bgBmp = BitmapFactory.decodeFile(bgFile.getAbsolutePath());
                if (bgBmp != null) {
                    drawCenterCrop(canvas, bgBmp, width, height);
                    bgBmp.recycle();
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

        if (clipRounded) {
            Paint borderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            borderPaint.setStyle(Paint.Style.STROKE);
            borderPaint.setStrokeWidth(Math.max(1.5f, 1.1f * s));
            borderPaint.setColor(data.isLightText ? Color.argb(54, 255, 255, 255) : Color.argb(38, 15, 23, 42));
            canvas.drawRoundRect(new RectF(1f, 1f, width - 1f, height - 1f), 22f * s, 22f * s, borderPaint);
        }

        return bmp;
    }

    private static Bitmap drawForegroundBitmap(
        ParsedWidgetData data,
        int width,
        int height,
        boolean clipRounded
    ) {
        Bitmap bmp = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);
        float s = Math.min(width / 320f, height / 184f);

        if (clipRounded) {
            Path clipPath = new Path();
            clipPath.addRoundRect(new RectF(0f, 0f, width, height), 22f * s, 22f * s, Path.Direction.CW);
            canvas.clipPath(clipPath);
        }

        float padH = 15f * s;
        float padV = 13f * s;
        int mainTextColor = data.isLightText ? Color.parseColor("#F8FAFC") : Color.parseColor("#0F172A");
        int subTextColor = data.isLightText ? Color.argb(215, 226, 232, 240) : Color.argb(195, 51, 65, 85);
        int pillBgColor = data.isLightText ? Color.argb(52, 255, 255, 255) : Color.argb(24, 15, 23, 42);
        int textShadowColor = Color.argb(105, 0, 0, 0);

        Paint dotPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        dotPaint.setColor(data.accentColor);
        float headerCenterY = padV + 10f * s;
        canvas.drawCircle(padH + 4f * s, headerCenterY, 3.6f * s, dotPaint);

        TextPaint datePaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        datePaint.setColor(mainTextColor);
        datePaint.setTextSize(11.8f * s);
        datePaint.setTypeface(Typeface.DEFAULT_BOLD);
        if (data.isLightText) {
            datePaint.setShadowLayer(3.5f * s, 0f, 1f * s, textShadowColor);
        }
        Paint.FontMetrics dm = datePaint.getFontMetrics();
        float dateBaseline = headerCenterY - (dm.ascent + dm.descent) / 2f;
        canvas.drawText(data.datePillText, padH + 13f * s, dateBaseline, datePaint);

        TextPaint pillTextPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        pillTextPaint.setColor(mainTextColor);
        pillTextPaint.setTextSize(10f * s);
        pillTextPaint.setTypeface(Typeface.DEFAULT_BOLD);
        float pillTextWidth = pillTextPaint.measureText(data.statusPillText);
        float pillW = pillTextWidth + 16f * s;
        float pillH = 19f * s;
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
            data.statusPillText,
            pillRect.left + 8f * s,
            pillRect.centerY() - (pm.ascent + pm.descent) / 2f,
            pillTextPaint
        );

        float contentTop = headerCenterY + 16f * s;
        float contentBottom = height - padV;

        if (data.isCompact) {
            if (data.spotlightName != null && !data.spotlightName.isEmpty()) {
                float availW = width - padH * 2f;
                TextPaint stPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
                stPaint.setColor(data.accentColor);
                stPaint.setTextSize(12f * s);
                stPaint.setTypeface(Typeface.DEFAULT_BOLD);

                TextPaint namePaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
                namePaint.setColor(mainTextColor);
                namePaint.setTextSize(17.5f * s);
                namePaint.setTypeface(Typeface.DEFAULT_BOLD);

                TextPaint locPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
                locPaint.setColor(subTextColor);
                locPaint.setTextSize(11.5f * s);

                if (data.isLightText) {
                    stPaint.setShadowLayer(3.5f * s, 0f, 1f * s, textShadowColor);
                    namePaint.setShadowLayer(4.5f * s, 0f, 1.5f * s, textShadowColor);
                    locPaint.setShadowLayer(3.5f * s, 0f, 1f * s, textShadowColor);
                }

                String stEllip = TextUtils.ellipsize(
                    data.spotlightStatus != null ? data.spotlightStatus : "",
                    stPaint, availW, TextUtils.TruncateAt.END
                ).toString();
                String nmEllip = TextUtils.ellipsize(
                    data.spotlightName, namePaint, availW, TextUtils.TruncateAt.END
                ).toString();
                String lcEllip = TextUtils.ellipsize(
                    data.spotlightLoc != null ? data.spotlightLoc : "",
                    locPaint, availW, TextUtils.TruncateAt.END
                ).toString();

                // 与 App 内 compact 预览一致：底部对齐留出顶部呼吸留白
                float locBaseline = contentBottom - 4f * s;
                float nameBaseline = locBaseline - 21f * s;
                float statusBaseline = nameBaseline - 22f * s;

                canvas.drawText(stEllip, padH, statusBaseline, stPaint);
                canvas.drawText(nmEllip, padH, nameBaseline, namePaint);
                canvas.drawText(lcEllip, padH, locBaseline, locPaint);
            } else {
                drawEmptyState(canvas, width, contentTop, contentBottom, s, subTextColor, data.isLightText);
            }
        } else {
            if (data.items.isEmpty()) {
                drawEmptyState(canvas, width, contentTop, contentBottom, s, subTextColor, data.isLightText);
            } else {
                int count = Math.min(data.items.size(), 4);
                float availH = Math.max(40f * s, contentBottom - contentTop);
                float gap = 5.5f * s;
                float idealRowH = count <= 2 ? 42f * s : 34f * s;
                float rowH = Math.min(idealRowH, (availH - gap * (count - 1)) / count);

                int cardBgColor = data.isLightText
                    ? Color.argb(44, 15, 23, 42)
                    : Color.argb(184, 255, 255, 255);
                int cardStrokeColor = data.isLightText
                    ? Color.argb(48, 255, 255, 255)
                    : Color.argb(28, 15, 23, 42);

                Paint cardPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                Paint cardStroke = new Paint(Paint.ANTI_ALIAS_FLAG);
                cardStroke.setStyle(Paint.Style.STROKE);
                cardStroke.setStrokeWidth(Math.max(1f, 0.8f * s));
                cardStroke.setColor(cardStrokeColor);

                TextPaint timeStartPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
                timeStartPaint.setTextSize(10.5f * s);
                timeStartPaint.setTypeface(Typeface.DEFAULT_BOLD);

                TextPaint timeEndPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
                timeEndPaint.setTextSize(9f * s);

                TextPaint coursePaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
                coursePaint.setTextSize(11.8f * s);
                coursePaint.setTypeface(Typeface.DEFAULT_BOLD);

                TextPaint locPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
                locPaint.setTextSize(9.5f * s);

                TextPaint badgePaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
                badgePaint.setTextSize(9f * s);
                badgePaint.setTypeface(Typeface.DEFAULT_BOLD);

                for (int i = 0; i < count; i++) {
                    WidgetItemModel item = data.items.get(i);
                    float y = contentTop + i * (rowH + gap);
                    RectF cardRect = new RectF(padH, y, width - padH, y + rowH);
                    float alphaFactor = (item.isFinished && !data.isTomorrowMode) ? 0.56f : 1f;

                    cardPaint.setColor(applyAlpha(cardBgColor, alphaFactor));
                    canvas.drawRoundRect(cardRect, 11f * s, 11f * s, cardPaint);
                    canvas.drawRoundRect(cardRect, 11f * s, 11f * s, cardStroke);

                    Paint barPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                    barPaint.setColor(applyAlpha(item.accentColor, alphaFactor));
                    RectF barRect = new RectF(
                        cardRect.left + 7f * s,
                        cardRect.top + 6f * s,
                        cardRect.left + 10.5f * s,
                        cardRect.bottom - 6f * s
                    );
                    canvas.drawRoundRect(barRect, 2f * s, 2f * s, barPaint);

                    float timeX = cardRect.left + 16f * s;
                    timeStartPaint.setColor(applyAlpha(mainTextColor, alphaFactor));
                    timeEndPaint.setColor(applyAlpha(subTextColor, alphaFactor));
                    canvas.drawText(item.startTime, timeX, cardRect.centerY() - 2f * s, timeStartPaint);
                    canvas.drawText(item.endTime, timeX, cardRect.centerY() + 10f * s, timeEndPaint);

                    String tag = item.statusTag != null ? item.statusTag : "待上";
                    float tagTextW = badgePaint.measureText(tag);
                    float tagW = tagTextW + 12f * s;
                    float tagH = 16f * s;
                    RectF tagRect = new RectF(
                        cardRect.right - 8f * s - tagW,
                        cardRect.centerY() - tagH / 2f,
                        cardRect.right - 8f * s,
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
                    canvas.drawRoundRect(tagRect, 8f * s, 8f * s, tagBg);
                    Paint.FontMetrics bm = badgePaint.getFontMetrics();
                    canvas.drawText(
                        tag,
                        tagRect.left + 6f * s,
                        tagRect.centerY() - (bm.ascent + bm.descent) / 2f,
                        badgePaint
                    );

                    float mainX = cardRect.left + 56f * s;
                    float mainAvailW = Math.max(40f * s, tagRect.left - 8f * s - mainX);
                    coursePaint.setColor(applyAlpha(mainTextColor, alphaFactor));
                    locPaint.setColor(applyAlpha(subTextColor, alphaFactor));
                    String titleEllip = TextUtils.ellipsize(item.name, coursePaint, mainAvailW, TextUtils.TruncateAt.END).toString();
                    String subLine = item.location + " · " + item.sectionText;
                    String subEllip = TextUtils.ellipsize(subLine, locPaint, mainAvailW, TextUtils.TruncateAt.END).toString();
                    canvas.drawText(titleEllip, mainX, cardRect.centerY() - 2f * s, coursePaint);
                    canvas.drawText(subEllip, mainX, cardRect.centerY() + 10.5f * s, locPaint);
                }
            }
        }

        return bmp;
    }

    private static void drawEmptyState(
        Canvas canvas,
        int width,
        float contentTop,
        float contentBottom,
        float s,
        int subTextColor,
        boolean isLightText
    ) {
        RectF box = new RectF(16f * s, contentTop + 4f * s, width - 16f * s, contentBottom - 4f * s);
        Paint bg = new Paint(Paint.ANTI_ALIAS_FLAG);
        bg.setColor(isLightText ? Color.argb(36, 15, 23, 42) : Color.argb(140, 255, 255, 255));
        canvas.drawRoundRect(box, 14f * s, 14f * s, bg);

        TextPaint tp = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        tp.setColor(subTextColor);
        tp.setTextSize(12.5f * s);
        tp.setTextAlign(Paint.Align.CENTER);
        Paint.FontMetrics fm = tp.getFontMetrics();
        canvas.drawText("今日与明日暂无排课 · 享受课余时光", box.centerX(), box.centerY() - (fm.ascent + fm.descent) / 2f, tp);
    }

    private static class LiveComputed {
        String datePillText;
        String statusPillText;
        boolean isTomorrowMode;
        List<WidgetItemModel> items = new ArrayList<>();
        String spotlightStatus;
        String spotlightName;
        String spotlightLoc;
    }

    private static LiveComputed computeLiveSchedule(JSONObject json) {
        LiveComputed out = new LiveComputed();
        Calendar cal = Calendar.getInstance();
        int calDow = cal.get(Calendar.DAY_OF_WEEK);
        int isoToday = calDow == Calendar.SUNDAY ? 7 : (calDow - 1);
        int tomorrowDay = isoToday == 7 ? 1 : (isoToday + 1);
        int nowMins = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE);

        int maxWeeks = json.optInt("maxWeeks", 20);
        int week = calculateWeekNumber(
            json.optString("semesterStartMonday", ""),
            maxWeeks,
            json.optInt("currentWeek", 1)
        );
        int tomorrowWeek = isoToday == 7 ? Math.min(maxWeeks, week + 1) : week;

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

                if (cDay == isoToday && weeksSet.contains(week)) {
                    todayList.add(buildItemModel(c, bellMap, nowMins, false));
                }
                if (cDay == tomorrowDay && weeksSet.contains(tomorrowWeek)) {
                    tomorrowList.add(buildItemModel(c, bellMap, nowMins, true));
                }
            }
        }

        Comparator<WidgetItemModel> secSort = (a, b) -> Integer.compare(a.startSection, b.startSection);
        Collections.sort(todayList, secSort);
        Collections.sort(tomorrowList, secSort);

        int remainingCount = 0;
        for (WidgetItemModel m : todayList) {
            if (!m.isFinished) remainingCount++;
        }
        out.isTomorrowMode = remainingCount == 0 && !tomorrowList.isEmpty();
        List<WidgetItemModel> active = out.isTomorrowMode ? tomorrowList : todayList;
        out.items = active.size() > 4 ? active.subList(0, 4) : active;

        if (out.isTomorrowMode) {
            out.statusPillText = "明日 " + tomorrowList.size() + " 节";
        } else if (todayList.isEmpty()) {
            out.statusPillText = "今日无课";
        } else if (remainingCount == 0) {
            out.statusPillText = "今日已修完";
        } else {
            out.statusPillText = "待上 " + remainingCount + " 节";
        }

        NextSpot spot = findNextSpot(courses, bellMap, isoToday, week, nowMins, maxWeeks);
        if (spot != null) {
            out.spotlightName = spot.name;
            out.spotlightLoc = spot.location + " · " + spot.sectionText;
            if (spot.ongoing) {
                out.spotlightStatus = "上课中 · 距下课 " + formatDur(spot.minutesLeft);
            } else {
                String prefix = spot.dayOffset == 1 ? "明天 " : "";
                out.spotlightStatus = prefix + formatDur(spot.minutesUntilStart) + "后 · " + spot.startTime;
            }
        }
        return out;
    }

    private static class NextSpot {
        String name;
        String location;
        String startTime;
        String sectionText;
        boolean ongoing;
        int minutesLeft;
        int minutesUntilStart;
        int dayOffset;
    }

    /**
     * 向后最多 7 天找正在上或下一节课。剩余分钟按实际上课时刻计算，跨过午夜时加上整天。
     */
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
        for (int offset = 0; offset < 7; offset++) {
            int day = ((isoToday - 1 + offset) % 7) + 1;
            int courseWeek = week + (isoToday - 1 + offset) / 7;
            if (courseWeek < 1 || courseWeek > Math.max(1, maxWeeks)) continue;
            for (int i = 0; i < courses.length(); i++) {
                JSONObject c = courses.optJSONObject(i);
                if (c == null || c.optInt("dayOfWeek", 0) != day) continue;
                if (!weeksContain(c.optJSONArray("weeks"), courseWeek)) continue;
                int ss = c.optInt("startSection", 1);
                int es = c.optInt("endSection", ss);
                String[] sBell = bellMap.get(ss);
                String[] eBell = bellMap.get(es);
                String startTime = sBell != null ? sBell[0] : "08:00";
                int startM = parseHHMM(startTime);
                int endM = parseHHMM(eBell != null ? eBell[1] : "09:40");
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
                        ongoing.startTime = startTime;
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
                    upcoming.startTime = startTime;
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

    private static WidgetItemModel buildItemModel(
        JSONObject c,
        Map<Integer, String[]> bellMap,
        int nowMins,
        boolean isTomorrow
    ) {
        WidgetItemModel m = new WidgetItemModel();
        int ss = c.optInt("startSection", 1);
        int es = c.optInt("endSection", ss + 1);
        String[] sBell = bellMap.get(ss);
        String[] eBell = bellMap.get(es);
        m.startSection = ss;
        m.startTime = sBell != null ? sBell[0] : "08:00";
        m.endTime = eBell != null ? eBell[1] : "09:40";
        m.name = c.optString("name", "");
        m.location = c.optString("location", "");
        m.sectionText = "第" + ss + "-" + es + "节";
        m.accentColor = safeColor(c.optString("color", "#0B7050"), Color.parseColor("#0B7050"));

        int startM = parseHHMM(m.startTime);
        int endM = parseHHMM(m.endTime);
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

    private static void drawCenterCrop(Canvas canvas, Bitmap src, int dstW, int dstH) {
        float srcRatio = (float) src.getWidth() / Math.max(1, src.getHeight());
        float dstRatio = (float) dstW / Math.max(1, dstH);
        Rect srcRect;
        if (srcRatio > dstRatio) {
            int cropW = Math.round(src.getHeight() * dstRatio);
            int left = (src.getWidth() - cropW) / 2;
            srcRect = new Rect(left, 0, left + cropW, src.getHeight());
        } else {
            int cropH = Math.round(src.getWidth() / dstRatio);
            int top = (src.getHeight() - cropH) / 2;
            srcRect = new Rect(0, top, src.getWidth(), top + cropH);
        }
        canvas.drawBitmap(src, srcRect, new Rect(0, 0, dstW, dstH), new Paint(Paint.FILTER_BITMAP_FLAG));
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
