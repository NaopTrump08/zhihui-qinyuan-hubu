package edu.hubu.qinyuan;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class ClassReminderReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String courseName = intent.getStringExtra("courseName");
        String location = intent.getStringExtra("location");
        String teacher = intent.getStringExtra("teacher");
        String startTime = intent.getStringExtra("startTime");
        String endTime = intent.getStringExtra("endTime");
        long targetTimestamp = intent.getLongExtra(
            "targetEpochMs",
            intent.getLongExtra("targetTimestamp", System.currentTimeMillis() + 15 * 60_000L)
        );

        String title = intent.getStringExtra("title");
        if (title == null || title.isEmpty()) {
            title = (courseName != null && !courseName.isEmpty()) ? courseName : "即将上课提醒";
        }
        String subtitle = intent.getStringExtra("subtitle");
        if (subtitle == null || subtitle.isEmpty()) {
            StringBuilder sb = new StringBuilder();
            if (location != null && !location.isEmpty()) sb.append("@").append(location);
            if (startTime != null && !startTime.isEmpty()) {
                if (sb.length() > 0) sb.append(" · ");
                sb.append(startTime);
                if (endTime != null && !endTime.isEmpty()) sb.append("-").append(endTime);
            }
            if (teacher != null && !teacher.isEmpty()) {
                if (sb.length() > 0) sb.append(" · ");
                sb.append(teacher);
            }
            subtitle = sb.length() > 0 ? sb.toString() : "请准备前往教室上课";
        }
        String badge = intent.getStringExtra("badge");
        if (badge == null || badge.isEmpty()) {
            badge = "即将上课";
        }

        IslandReminderPlugin.dispatchLiveNotification(
            context,
            title,
            subtitle,
            badge,
            false,
            targetTimestamp
        );
    }
}
