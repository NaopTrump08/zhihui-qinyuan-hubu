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
import android.os.Bundle;
import android.text.TextPaint;
import android.text.TextUtils;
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

    private static void renderWidget(Context context, AppWidgetManager manager, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_today_schedule);
        SharedPreferences prefs = context.getSharedPreferences(
            ScheduleWidgetPlugin.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        String payloadStr = prefs.getString(ScheduleWidgetPlugin.KEY_PAYLOAD, "");

        Bundle options = manager.getAppWidgetOptions(appWidgetId);
        int minWidthDp = options != null ? options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 312) : 312;
        int minHeightDp = options != null ? options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 168) : 168;
        if (minWidthDp < 220) minWidthDp = 300;
        if (minHeightDp < 120) minHeightDp = 156;

        float scale = 2.6f;
        int widthPx = clampInt(Math.round(minWidthDp * scale), 640, 1080);
        int heightPx = clampInt(Math.round(minHeightDp * scale), 330, 880);

        Bitmap bitmap = drawWidgetBitmap(context, payloadStr, widthPx, heightPx);
        views.setImageViewBitmap(R.id.widget_canvas_view, bitmap);

        Intent launch = new Intent(context, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(
            context,
            2026 + appWidgetId,
            launch,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_root, pi);
        manager.updateAppWidget(appWidgetId, views);
    }

    private static Bitmap drawWidgetBitmap(Context context, String payloadStr, int width, int height) {
        Bitmap bmp = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bmp);
        float s = Math.min(width / 320f, height / 172f);
        if (s < 1.5f) s = width / 320f;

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
        String spotlightStatus = null;
        String spotlightName = null;
        String spotlightLoc = null;

        try {
            if (payloadStr != null && !payloadStr.isEmpty()) {
                JSONObject json = new JSONObject(payloadStr);
                isCompact = "compact".equals(json.optString("size", "medium"));
                isLightText = json.optBoolean("isLightText", true);
                hasScrim = json.optBoolean("hasScrim", false);
                scrimColor = safeColor(json.optString("scrimColorHex", "#060D1A"), Color.parseColor("#060D1A"));
                scrimAlpha = (float) json.optDouble("scrimAlpha", 0.3);
                accentColor = safeColor(json.optString("accentHex", "#34D399"), Color.parseColor("#34D399"));
                hasCustomBg = json.optBoolean("hasCustomBg", false);

                JSONArray gradArr = json.optJSONArray("gradColors");
                if (gradArr != null && gradArr.length() >= 3) {
                    gradColors = new int[]{
                        safeColor(gradArr.optString(0), gradColors[0]),
                        safeColor(gradArr.optString(1), gradColors[1]),
                        safeColor(gradArr.optString(2), gradColors[2])
                    };
                }

                // 优先实时根据 courses + bellSchedule + 当前时间重新计算状态，保证跨天或半小时刷新不滞后
                if (json.has("courses") && json.has("bellSchedule")) {
                    LiveComputed computed = computeLiveSchedule(json);
                    datePillText = computed.datePillText;
                    statusPillText = computed.statusPillText;
                    isTomorrowMode = computed.isTomorrowMode;
                    items = computed.items;
                    spotlightStatus = computed.spotlightStatus;
                    spotlightName = computed.spotlightName;
                    spotlightLoc = computed.spotlightLoc;
                } else {
                    datePillText = json.optString("datePillText", datePillText);
                    statusPillText = json.optString("statusPillText", statusPillText);
                    isTomorrowMode = json.optBoolean("isTomorrowMode", false);
                    JSONObject spot = json.optJSONObject("spotlight");
                    if (spot != null) {
                        spotlightStatus = spot.optString("statusText", "");
                        spotlightName = spot.optString("name", "");
                        spotlightLoc = spot.optString("locationText", "");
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
                            items.add(m);
                        }
                    }
                }
            }
        } catch (Exception ignored) {}

        // 1. 圆角裁剪路径
        float radius = 22f * s;
        RectF rootRect = new RectF(1f, 1f, width - 1f, height - 1f);
        Path clipPath = new Path();
        clipPath.addRoundRect(rootRect, radius, radius, Path.Direction.CW);
        canvas.save();
        canvas.clipPath(clipPath);

        // 2. 背景绘制：自定义图片 或 多段线性渐变
        boolean drewCustom = false;
        if (hasCustomBg) {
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
                gradColors,
                new float[]{0f, 0.55f, 1f},
                Shader.TileMode.CLAMP
            ));
            canvas.drawRect(rootRect, gradPaint);
        }

        // 3. 可读性遮罩层
        if (hasScrim && scrimAlpha > 0f) {
            Paint scrimPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            int a = clampInt(Math.round(scrimAlpha * 255f), 0, 240);
            scrimPaint.setColor(Color.argb(a, Color.red(scrimColor), Color.green(scrimColor), Color.blue(scrimColor)));
            canvas.drawRect(rootRect, scrimPaint);
        }

        // 4. 顶部状态栏（绿/主题圆点 + 周次日期 + 右侧状态胶囊）
        float padH = 14f * s;
        float padV = 12f * s;

        int mainTextColor = isLightText ? Color.parseColor("#F8FAFC") : Color.parseColor("#0F172A");
        int subTextColor = isLightText ? Color.argb(198, 226, 232, 240) : Color.argb(188, 51, 65, 85);
        int pillBgColor = isLightText ? Color.argb(42, 255, 255, 255) : Color.argb(22, 15, 23, 42);

        Paint dotPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        dotPaint.setColor(accentColor);
        float headerCenterY = padV + 10f * s;
        canvas.drawCircle(padH + 4f * s, headerCenterY, 3.6f * s, dotPaint);

        TextPaint datePaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        datePaint.setColor(mainTextColor);
        datePaint.setTextSize(11.5f * s);
        datePaint.setTypeface(Typeface.DEFAULT_BOLD);
        Paint.FontMetrics dm = datePaint.getFontMetrics();
        float dateBaseline = headerCenterY - (dm.ascent + dm.descent) / 2f;
        canvas.drawText(datePillText, padH + 13f * s, dateBaseline, datePaint);

        TextPaint pillTextPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        pillTextPaint.setColor(mainTextColor);
        pillTextPaint.setTextSize(10f * s);
        pillTextPaint.setTypeface(Typeface.DEFAULT_BOLD);
        float pillTextWidth = pillTextPaint.measureText(statusPillText);
        float pillW = pillTextWidth + 16f * s;
        float pillH = 18f * s;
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
            statusPillText,
            pillRect.left + 8f * s,
            pillRect.centerY() - (pm.ascent + pm.descent) / 2f,
            pillTextPaint
        );

        // 5. 正文区
        float contentTop = headerCenterY + 14f * s;
        float contentBottom = height - padV;

        if (isCompact) {
            if (spotlightName != null && !spotlightName.isEmpty()) {
                float availW = width - padH * 2f;
                TextPaint stPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
                stPaint.setColor(accentColor);
                stPaint.setTextSize(12f * s);
                stPaint.setTypeface(Typeface.DEFAULT_BOLD);

                TextPaint namePaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
                namePaint.setColor(mainTextColor);
                namePaint.setTextSize(18f * s);
                namePaint.setTypeface(Typeface.DEFAULT_BOLD);

                TextPaint locPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
                locPaint.setColor(subTextColor);
                locPaint.setTextSize(11.5f * s);

                float blockCenter = (contentTop + contentBottom) / 2f;
                String stEllip = TextUtils.ellipsize(spotlightStatus != null ? spotlightStatus : "", stPaint, availW, TextUtils.TruncateAt.END).toString();
                String nmEllip = TextUtils.ellipsize(spotlightName, namePaint, availW, TextUtils.TruncateAt.END).toString();
                String lcEllip = TextUtils.ellipsize(spotlightLoc != null ? spotlightLoc : "", locPaint, availW, TextUtils.TruncateAt.END).toString();

                canvas.drawText(stEllip, padH, blockCenter - 17f * s, stPaint);
                canvas.drawText(nmEllip, padH, blockCenter + 6f * s, namePaint);
                canvas.drawText(lcEllip, padH, blockCenter + 26f * s, locPaint);
            } else {
                drawEmptyState(canvas, width, contentTop, contentBottom, s, subTextColor, isLightText);
            }
        } else {
            if (items.isEmpty()) {
                drawEmptyState(canvas, width, contentTop, contentBottom, s, subTextColor, isLightText);
            } else {
                int count = Math.min(items.size(), 4);
                float availH = Math.max(40f * s, contentBottom - contentTop);
                float gap = 5.5f * s;
                float idealRowH = count <= 2 ? 42f * s : 34f * s;
                float rowH = Math.min(idealRowH, (availH - gap * (count - 1)) / count);

                int cardBgColor = isLightText
                    ? Color.argb(34, 255, 255, 255)
                    : Color.argb(176, 255, 255, 255);
                int cardStrokeColor = isLightText
                    ? Color.argb(36, 255, 255, 255)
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
                    WidgetItemModel item = items.get(i);
                    float y = contentTop + i * (rowH + gap);
                    RectF cardRect = new RectF(padH, y, width - padH, y + rowH);
                    float alphaFactor = (item.isFinished && !isTomorrowMode) ? 0.56f : 1f;

                    cardPaint.setColor(applyAlpha(cardBgColor, alphaFactor));
                    canvas.drawRoundRect(cardRect, 11f * s, 11f * s, cardPaint);
                    canvas.drawRoundRect(cardRect, 11f * s, 11f * s, cardStroke);

                    // 左侧课程竖向色条
                    Paint barPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                    barPaint.setColor(applyAlpha(item.accentColor, alphaFactor));
                    RectF barRect = new RectF(
                        cardRect.left + 7f * s,
                        cardRect.top + 6f * s,
                        cardRect.left + 10.5f * s,
                        cardRect.bottom - 6f * s
                    );
                    canvas.drawRoundRect(barRect, 2f * s, 2f * s, barPaint);

                    // 左侧起止时间列
                    float timeX = cardRect.left + 16f * s;
                    timeStartPaint.setColor(applyAlpha(mainTextColor, alphaFactor));
                    timeEndPaint.setColor(applyAlpha(subTextColor, alphaFactor));
                    canvas.drawText(item.startTime, timeX, cardRect.centerY() - 2f * s, timeStartPaint);
                    canvas.drawText(item.endTime, timeX, cardRect.centerY() + 10f * s, timeEndPaint);

                    // 右侧状态标签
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
                        tagBg.setColor(applyAlpha(accentColor, 0.24f));
                        badgePaint.setColor(accentColor);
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

                    // 中部课程名与地点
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

        // 6. 玻璃外描边
        Paint borderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        borderPaint.setStyle(Paint.Style.STROKE);
        borderPaint.setStrokeWidth(Math.max(1.5f, 1.1f * s));
        borderPaint.setColor(isLightText ? Color.argb(54, 255, 255, 255) : Color.argb(38, 15, 23, 42));
        canvas.drawRoundRect(rootRect, radius, radius, borderPaint);

        canvas.restore();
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
        bg.setColor(isLightText ? Color.argb(26, 255, 255, 255) : Color.argb(130, 255, 255, 255));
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

        out.isTomorrowMode = todayList.isEmpty() && !tomorrowList.isEmpty();
        List<WidgetItemModel> active = out.isTomorrowMode ? tomorrowList : todayList;
        out.items = active.size() > 4 ? active.subList(0, 4) : active;

        int remainingCount = 0;
        WidgetItemModel ongoing = null;
        WidgetItemModel next = null;
        for (WidgetItemModel m : todayList) {
            if (!m.isFinished) remainingCount++;
            if (ongoing == null && m.isOngoing) ongoing = m;
            if (next == null && !m.isFinished && !m.isOngoing) next = m;
        }

        if (out.isTomorrowMode) {
            out.statusPillText = "明日 " + tomorrowList.size() + " 节";
        } else if (todayList.isEmpty()) {
            out.statusPillText = "今日无课";
        } else if (remainingCount == 0) {
            out.statusPillText = "今日已修完";
        } else {
            out.statusPillText = "待上 " + remainingCount + " 节";
        }

        WidgetItemModel spot = ongoing != null ? ongoing : (next != null ? next : (!active.isEmpty() ? active.get(0) : null));
        if (spot != null) {
            out.spotlightName = spot.name;
            out.spotlightLoc = spot.location + " · " + spot.sectionText;
            if (spot.isOngoing) {
                out.spotlightStatus = "上课中 · 距下课 " + formatDur(spot.minutesLeft);
            } else if (out.isTomorrowMode) {
                out.spotlightStatus = "明日 " + spot.startTime + "-" + spot.endTime;
            } else if (spot.isFinished) {
                out.spotlightStatus = "已结束 · " + spot.startTime + "-" + spot.endTime;
            } else {
                out.spotlightStatus = formatDur(spot.minutesUntilStart) + "后 · " + spot.startTime;
            }
        }
        return out;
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
        if (mins < 60) return Math.max(1, mins) + "分钟";
        int h = mins / 60;
        int m = mins % 60;
        return m == 0 ? h + "小时" : h + "小时" + m + "分";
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
