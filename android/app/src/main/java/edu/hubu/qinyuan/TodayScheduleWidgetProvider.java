package edu.hubu.qinyuan;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;

public class TodayScheduleWidgetProvider extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId);
        }
    }

    public static void updateAppWidget(Context context, AppWidgetManager manager, int widgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_today_schedule);

        Intent launchIntent = new Intent(context, MainActivity.class);
        PendingIntent pendingIntent = PendingIntent.getActivity(
            context,
            0,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        views.setOnClickPendingIntent(R.id.widget_root, pendingIntent);

        SharedPreferences prefs = context.getSharedPreferences(
            ScheduleWidgetPlugin.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        String rawJson = prefs.getString(ScheduleWidgetPlugin.KEY_WIDGET_JSON, null);

        if (rawJson != null) {
            try {
                JSONObject obj = new JSONObject(rawJson);
                String headerTitle = obj.optString("headerTitle", "今日课表");
                String subTitle = obj.optString("subTitle", "点击打开智慧琴园");
                String bgHex = obj.optString("bgColorHex", "#0B1324");
                String textHex = obj.optString("textColorHex", "#F8FAFC");

                int bgColor = Color.parseColor(bgHex);
                int textColor = Color.parseColor(textHex);

                views.setInt(R.id.widget_root, "setBackgroundColor", bgColor);
                views.setTextViewText(R.id.widget_header, headerTitle);
                views.setTextViewText(R.id.widget_subtitle, subTitle);
                views.setTextColor(R.id.widget_header, textColor);
                views.setTextColor(R.id.widget_subtitle, textColor);

                File bgFile = new File(context.getFilesDir(), ScheduleWidgetPlugin.CUSTOM_BG_FILENAME);
                if (bgFile.exists()) {
                    Bitmap bmp = BitmapFactory.decodeFile(bgFile.getAbsolutePath());
                    if (bmp != null) {
                        views.setImageViewBitmap(R.id.widget_bg_image, bmp);
                        views.setViewVisibility(R.id.widget_bg_image, View.VISIBLE);
                    } else {
                        views.setViewVisibility(R.id.widget_bg_image, View.GONE);
                    }
                } else {
                    views.setViewVisibility(R.id.widget_bg_image, View.GONE);
                }

                JSONArray items = obj.optJSONArray("items");
                StringBuilder lines = new StringBuilder();
                if (items != null && items.length() > 0) {
                    for (int i = 0; i < Math.min(4, items.length()); i++) {
                        JSONObject item = items.getJSONObject(i);
                        if (i > 0) lines.append('\n');
                        lines.append(item.optString("timeRange", ""))
                            .append("  ")
                            .append(item.optString("name", ""))
                            .append(" @")
                            .append(item.optString("location", ""));
                    }
                } else {
                    lines.append("今日暂无排课");
                }
                views.setTextViewText(R.id.widget_courses_list, lines.toString());
                views.setTextColor(R.id.widget_courses_list, textColor);
            } catch (Exception ignored) {}
        }

        manager.updateAppWidget(widgetId, views);
    }
}
