package edu.hubu.qinyuan;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class ClassReminderReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        int id = intent.getIntExtra("id", IslandReminderPlugin.LIVE_NOTIFICATION_ID);
        String courseName = intent.getStringExtra("courseName");
        String location = intent.getStringExtra("location");
        String teacher = intent.getStringExtra("teacher");
        String startTime = intent.getStringExtra("startTime");
        String endTime = intent.getStringExtra("endTime");
        long targetTimestamp = intent.getLongExtra("targetTimestamp", System.currentTimeMillis() + 15 * 60_000L);
        String colorHex = intent.getStringExtra("colorHex");

        IslandReminderPlugin.dispatchLiveNotification(
            context,
            id,
            courseName != null ? courseName : "即将上课",
            location != null ? location : "",
            teacher != null ? teacher : "",
            startTime != null ? startTime : "",
            endTime != null ? endTime : "",
            targetTimestamp,
            false,
            colorHex != null ? colorHex : "#0B7050"
        );
    }
}
