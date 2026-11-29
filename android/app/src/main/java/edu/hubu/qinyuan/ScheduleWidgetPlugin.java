package edu.hubu.qinyuan;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;

@CapacitorPlugin(name = "ScheduleWidget")
public class ScheduleWidgetPlugin extends Plugin {

    public static final String PREFS_NAME = "hubu_widget_prefs";
    public static final String KEY_WIDGET_JSON = "widget_payload_json";
    public static final String CUSTOM_BG_FILENAME = "widget_custom_bg.jpg";

    @PluginMethod
    public void syncWidgetData(PluginCall call) {
        Context context = getContext();
        JSObject data = call.getData();
        String customBg = data.getString("customBgBase64", "");

        try {
            File bgFile = new File(context.getFilesDir(), CUSTOM_BG_FILENAME);
            if (customBg != null && customBg.contains(",")) {
                String base64Part = customBg.substring(customBg.indexOf(',') + 1);
                byte[] decoded = Base64.decode(base64Part, Base64.DEFAULT);
                try (FileOutputStream fos = new FileOutputStream(bgFile)) {
                    fos.write(decoded);
                }
            } else if (bgFile.exists()) {
                bgFile.delete();
            }
            // 移除超长 base64 字段后再存入 SharedPreferences
            data.remove("customBgBase64");
        } catch (Exception ignored) {}

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_WIDGET_JSON, data.toString()).apply();

        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(context, TodayScheduleWidgetProvider.class));
        if (ids != null && ids.length > 0) {
            Intent updateIntent = new Intent(context, TodayScheduleWidgetProvider.class);
            updateIntent.setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE);
            updateIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);
            context.sendBroadcast(updateIntent);
        }

        JSObject ret = new JSObject();
        ret.put("updated", true);
        call.resolve(ret);
    }
}
