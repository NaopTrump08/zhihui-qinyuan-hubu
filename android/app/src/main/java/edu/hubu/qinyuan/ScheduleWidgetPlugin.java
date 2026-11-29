package edu.hubu.qinyuan;

import android.content.Context;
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
    public static final String KEY_PAYLOAD = "payloadJson";
    public static final String BG_FILE_NAME = "widget_custom_bg.jpg";

    @PluginMethod
    public void syncWidgetData(PluginCall call) {
        JSObject data = call.getData();
        Context ctx = getContext();

        String customBgBase64 = data.getString("customBgBase64", "");
        File bgFile = new File(ctx.getFilesDir(), BG_FILE_NAME);
        if (customBgBase64 != null && !customBgBase64.isEmpty()) {
            try {
                String cleanB64 = customBgBase64;
                int commaIdx = cleanB64.indexOf(',');
                if (commaIdx >= 0) {
                    cleanB64 = cleanB64.substring(commaIdx + 1);
                }
                byte[] bytes = Base64.decode(cleanB64, Base64.DEFAULT);
                try (FileOutputStream fos = new FileOutputStream(bgFile)) {
                    fos.write(bytes);
                }
            } catch (Exception ignored) {}
        } else if (bgFile.exists()) {
            bgFile.delete();
        }

        // 不在 SharedPreferences 内冗余存巨型 base64，减小 IO 体积
        data.remove("customBgBase64");

        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_PAYLOAD, data.toString()).apply();

        TodayScheduleWidgetProvider.updateAllWidgets(ctx);

        JSObject ret = new JSObject();
        ret.put("updated", true);
        call.resolve(ret);
    }
}
