package edu.hubu.qinyuan;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Bundle;

public class NextClassSpotlightWidgetProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            TodayScheduleWidgetProvider.renderWidgetForStyle(
                context,
                appWidgetManager,
                appWidgetId,
                TodayScheduleWidgetProvider.WidgetStyle.SPOTLIGHT_2X2
            );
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
        TodayScheduleWidgetProvider.renderWidgetForStyle(
            context,
            appWidgetManager,
            appWidgetId,
            TodayScheduleWidgetProvider.WidgetStyle.SPOTLIGHT_2X2
        );
    }
}
