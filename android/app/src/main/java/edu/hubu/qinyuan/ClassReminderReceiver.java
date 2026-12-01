package edu.hubu.qinyuan;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * 精确闹钟及任务自唤醒广播接收器：统一拉起 SystemIslandService 刷新系统级灵动岛。
 */
public class ClassReminderReceiver extends BroadcastReceiver {
    public static final String ACTION_ALARM_EVALUATE = "edu.hubu.qinyuan.ACTION_ALARM_EVALUATE";
    public static final String ACTION_REVIVE = "edu.hubu.qinyuan.ACTION_REVIVE";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (ACTION_ALARM_EVALUATE.equals(action) || ACTION_REVIVE.equals(action)) {
            SystemIslandService.startOrEvaluate(context, action);
            return;
        }

        // 兼容旧版单次课前提醒直投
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
