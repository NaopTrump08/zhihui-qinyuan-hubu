import { Capacitor, registerPlugin } from '@capacitor/core';
import { WIDGET_SKIN_PRESETS } from '../constants/hubuPresets';
import type { BellPeriod, CourseItem, WidgetSettings } from '../types/schedule';
import { getTodayScheduleStatus } from '../utils/todayEngine';
import { getIsoDayOfWeek } from '../utils/weekParser';

export interface WidgetSyncPayload {
  headerTitle: string;
  subTitle: string;
  size: 'compact' | 'medium';
  bgColorHex: string;
  textColorHex: string;
  customBgBase64?: string;
  overlayOpacity: number;
  items: Array<{
    timeRange: string;
    name: string;
    location: string;
    statusTag: string;
    accentHex: string;
  }>;
}

interface ScheduleWidgetPlugin {
  syncWidgetData(payload: WidgetSyncPayload): Promise<{ updated: boolean }>;
}

const ScheduleWidget = registerPlugin<ScheduleWidgetPlugin>('ScheduleWidget');

export async function syncNativeDesktopWidget(
  courses: CourseItem[],
  currentWeek: number,
  bellSchedule: BellPeriod[],
  widget: WidgetSettings,
): Promise<void> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;

  const now = new Date();
  const day = getIsoDayOfWeek(now);
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const summary = getTodayScheduleStatus(courses, currentWeek, day, bellSchedule, nowMins);

  const skin = WIDGET_SKIN_PRESETS.find((s) => s.id === widget.skinId) || WIDGET_SKIN_PRESETS[0];
  const bgIsDark = widget.customBgImage
    ? (widget.customBgIsDark ?? true)
    : skin.defaultText === 'light';
  const useLightText =
    widget.textTheme === 'light' ||
    (widget.textTheme === 'auto' && bgIsDark);

  const isTomorrowMode = summary.todayCourses.length === 0 && summary.tomorrowCourses.length > 0;
  const list = isTomorrowMode ? summary.tomorrowCourses : summary.todayCourses;

  const darkBgColorMap: Record<string, string> = {
    'obsidian-glass': '#0B1324',
    'qinyuan-emerald': '#0B7050',
    'morning-porcelain': '#1E293B',
    'shahu-azure': '#1D4ED8',
    'sunset-amber': '#B45309',
  };

  const lightBgColorMap: Record<string, string> = {
    'obsidian-glass': '#F1F5F9',
    'qinyuan-emerald': '#ECFDF5',
    'morning-porcelain': '#F3F7F5',
    'shahu-azure': '#EFF6FF',
    'sunset-amber': '#FEF3C7',
  };

  const payload: WidgetSyncPayload = {
    headerTitle: isTomorrowMode ? `明日预告 · 第${currentWeek}周` : `今日课表 · 第${currentWeek}周`,
    subTitle:
      summary.ongoingCourse
        ? `上课中 · 剩${summary.ongoingCourse.minutesLeft}分钟`
        : summary.nextCourse
          ? `下节 ${summary.nextCourse.startTime} @ ${summary.nextCourse.course.location}`
          : isTomorrowMode
            ? `明日共有 ${summary.tomorrowCourses.length} 门课`
            : '今日无排课',
    size: widget.size,
    bgColorHex: (useLightText ? darkBgColorMap : lightBgColorMap)[skin.id] || (useLightText ? '#0B1324' : '#F1F5F9'),
    textColorHex: useLightText ? '#F8FAFC' : '#0F172A',
    customBgBase64: widget.customBgImage,
    overlayOpacity: widget.overlayOpacity,
    items: list.slice(0, 4).map((item) => ({
      timeRange: `${item.startTime}-${item.endTime}`,
      name: item.course.name,
      location: item.course.location,
      statusTag: isTomorrowMode
        ? '明日'
        : item.status === 'ongoing'
          ? '上课中'
          : item.status === 'finished'
            ? '已结束'
            : `第${item.course.startSection}-${item.course.endSection}节`,
      accentHex: item.course.color,
    })),
  };

  try {
    await ScheduleWidget.syncWidgetData(payload);
  } catch {
    // 非原生环境或旧构建时静默跳过
  }
}
