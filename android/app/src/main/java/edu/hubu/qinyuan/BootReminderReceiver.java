package edu.hubu.qinyuan;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * 开机、覆盖升级、系统时间/时区变化时自动恢复系统级灵动岛后台守护服务。
 */
public class BootReminderReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        SystemIslandService.startOrEvaluate(context, "boot_or_time_change");
        try {
            TodayScheduleWidgetProvider.updateAllWidgets(context);
        } catch (Throwable ignored) {}
    }
}
