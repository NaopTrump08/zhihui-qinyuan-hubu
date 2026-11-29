package edu.hubu.qinyuan;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;

import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

@CapacitorPlugin(name = "IslandReminder")
public class IslandReminderPlugin extends Plugin {

    public static final String CHANNEL_ID = "hubu_island_reminder";
    public static final int LIVE_NOTIFICATION_ID = 9001;
    private static final int REQ_NOTIF_PERMISSION = 4091;

    @Override
    public void load() {
        ensureNotificationChannel(getContext());
    }

    public static void ensureNotificationChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID);
            if (existing == null) {
                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "灵动岛课前提醒与倒计时",
                    NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("在状态栏胶囊、锁屏与焦点通知中展示课前倒计时");
                channel.enableLights(true);
                channel.setLightColor(Color.parseColor("#0B7050"));
                channel.enableVibration(true);
                nm.createNotificationChannel(channel);
            }
        }
    }

    public static void dispatchLiveNotification(
        Context context,
        int notifId,
        String courseName,
        String location,
        String teacher,
        String startTime,
        String endTime,
        long targetTimestamp,
        boolean isOngoing,
        String colorHex
    ) {
        ensureNotificationChannel(context);
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        Intent launchIntent = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        PendingIntent contentIntent = PendingIntent.getActivity(
            context,
            0,
            launchIntent != null ? launchIntent : new Intent(context, MainActivity.class),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String title = isOngoing
            ? ("正在上课 · " + courseName)
            : ("即将上课 · " + courseName);
        String body = location + " · " + startTime + (endTime != null && !endTime.isEmpty() ? "-" + endTime : "") + " · " + teacher;

        int parsedColor = Color.parseColor("#0B7050");
        try {
            if (colorHex != null && !colorHex.isEmpty()) {
                parsedColor = Color.parseColor(colorHex);
            }
        } catch (Exception ignored) {}

        int smallIcon = context.getApplicationInfo().icon != 0
            ? context.getApplicationInfo().icon
            : R.mipmap.ic_launcher;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(smallIcon)
            .setContentTitle(title)
            .setContentText(body)
            .setSubText(isOngoing ? "下课倒计时" : "课前提醒")
            .setColor(parsedColor)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_EVENT)
            .setContentIntent(contentIntent)
            .setAutoCancel(false);

        if (targetTimestamp > System.currentTimeMillis()) {
            builder.setWhen(targetTimestamp).setShowWhen(true).setUsesChronometer(true);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                builder.setChronometerCountDown(true);
            }
        }

        Notification notification = builder.build();
        nm.notify(notifId > 0 ? notifId : LIVE_NOTIFICATION_ID, notification);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33) {
            boolean granted = ContextCompat.checkSelfPermission(
                getContext(),
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED;

            if (!granted) {
                ActivityCompat.requestPermissions(
                    getActivity(),
                    new String[]{Manifest.permission.POST_NOTIFICATIONS},
                    REQ_NOTIF_PERMISSION
                );
            }
            JSObject ret = new JSObject();
            ret.put("granted", granted);
            call.resolve(ret);
            return;
        }
        JSObject ret = new JSObject();
        ret.put("granted", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void showLiveNotification(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            JSObject ret = new JSObject();
            ret.put("shown", false);
            call.resolve(ret);
            return;
        }

        int id = call.getInt("id", LIVE_NOTIFICATION_ID);
        String courseName = call.getString("courseName", "课程提醒");
        String location = call.getString("location", "见课表");
        String teacher = call.getString("teacher", "");
        String startTime = call.getString("startTime", "");
        String endTime = call.getString("endTime", "");
        long targetTs = call.getLong("targetTimestamp", System.currentTimeMillis() + 15 * 60_000L);
        boolean isOngoing = Boolean.TRUE.equals(call.getBoolean("isOngoing", false));
        String colorHex = call.getString("colorHex", "#0B7050");

        dispatchLiveNotification(
            getContext(),
            id,
            courseName,
            location,
            teacher,
            startTime,
            endTime,
            targetTs,
            isOngoing,
            colorHex
        );

        JSObject ret = new JSObject();
        ret.put("shown", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void scheduleDayReminders(PluginCall call) {
        JSArray items = call.getArray("items");
        AlarmManager am = (AlarmManager) getContext().getSystemService(Context.ALARM_SERVICE);
        if (items == null || am == null) {
            JSObject ret = new JSObject();
            ret.put("scheduled", 0);
            call.resolve(ret);
            return;
        }

        int scheduled = 0;
        for (int i = 0; i < items.length(); i++) {
            try {
                JSONObject obj = items.getJSONObject(i);
                long triggerAt = obj.optLong("triggerAtMillis", 0L);
                if (triggerAt <= System.currentTimeMillis()) continue;

                Intent intent = new Intent(getContext(), ClassReminderReceiver.class);
                intent.putExtra("id", obj.optInt("id", LIVE_NOTIFICATION_ID + i));
                intent.putExtra("courseName", obj.optString("courseName", "课程"));
                intent.putExtra("location", obj.optString("location", ""));
                intent.putExtra("teacher", obj.optString("teacher", ""));
                intent.putExtra("startTime", obj.optString("startTime", ""));
                intent.putExtra("endTime", obj.optString("endTime", ""));
                intent.putExtra("targetTimestamp", obj.optLong("targetTimestamp", triggerAt));
                intent.putExtra("colorHex", obj.optString("colorHex", "#0B7050"));

                PendingIntent pi = PendingIntent.getBroadcast(
                    getContext(),
                    9200 + i,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                } else {
                    am.set(AlarmManager.RTC_WAKEUP, triggerAt, pi);
                }
                scheduled++;
            } catch (Exception ignored) {}
        }

        JSObject ret = new JSObject();
        ret.put("scheduled", scheduled);
        call.resolve(ret);
    }

    @PluginMethod
    public void clearLiveNotification(PluginCall call) {
        NotificationManager nm = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.cancel(LIVE_NOTIFICATION_ID);
            nm.cancel(8888);
        }
        call.resolve();
    }
}
