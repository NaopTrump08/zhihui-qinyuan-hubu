import { registerPlugin } from '@capacitor/core';
import { WIDGET_SKIN_PRESETS } from '../constants/hubuPresets';
import type { BellPeriod, CourseItem, WidgetSettings } from '../types/schedule';
import { formatDurationText, getTodayScheduleStatus } from '../utils/todayEngine';
import { getIsoDayOfWeek } from '../utils/weekParser';
import { getHarmonyBridge, getRuntimePlatform } from './platform';

const SKIN_GRADIENT_COLORS: Record<string, [string, string, string]> = {
  'obsidian-glass': ['#090F1E', '#13223D', '#0C2D27'],
  'qinyuan-emerald': ['#064E3B', '#0B7050', '#10B981'],
  'morning-porcelain': ['#F8FAFC', '#E6F4EF', '#EFF6FF'],
  'shahu-azure': ['#1E3A8A', '#2563EB', '#0EA5E9'],
  'sunset-amber': ['#7C2D12', '#D97706', '#F59E0B'],
};

const LIGHT_TEXT_ACCENTS: Record<string, string> = {
  'obsidian-glass': '#34D399',
  'qinyuan-emerald': '#A7F3D0',
  'morning-porcelain': '#6EE7B7',
  'shahu-azure': '#BAE6FD',
  'sunset-amber': '#FDE68A',
};

const DARK_TEXT_ACCENTS: Record<string, string> = {
  'obsidian-glass': '#047857',
  'qinyuan-emerald': '#065F46',
  'morning-porcelain': '#0B7050',
  'shahu-azure': '#1D4ED8',
  'sunset-amber': '#B45309',
};

const WEEKDAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export interface WidgetCourseLite {
  id: string;
  name: string;
  location: string;
  dayOfWeek: number;
  startSection: number;
  endSection: number;
  weeks: number[];
  color: string;
}

export interface WidgetSyncPayload {
  headerTitle: string;
  subTitle: string;
  datePillText: string;
  statusPillText: string;
  size: 'compact' | 'medium';
  skinId: string;
  gradColors: [string, string, string];
  isLightText: boolean;
  hasScrim: boolean;
  scrimColorHex: string;
  scrimAlpha: number;
  accentHex: string;
  bgColorHex: string;
  textColorHex: string;
  hasCustomBg: boolean;
  customBgBase64?: string;
  overlayOpacity: number;
  semesterStartMonday: string;
  maxWeeks: number;
  currentWeek: number;
  isTomorrowMode: boolean;
  bellSchedule: BellPeriod[];
  courses: WidgetCourseLite[];
  spotlight?: {
    statusText: string;
    name: string;
    locationText: string;
  } | null;
  items: Array<{
    startTime: string;
    endTime: string;
    timeRange: string;
    name: string;
    location: string;
    sectionText: string;
    statusTag: string;
    isFinished: boolean;
    isOngoing: boolean;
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
  semesterStartMonday = '2026-09-07',
  maxWeeks = 20,
): Promise<void> {
  const platform = getRuntimePlatform();
  if (platform === 'web') return;

  const now = new Date();
  const day = getIsoDayOfWeek(now);
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const summary = getTodayScheduleStatus(courses, currentWeek, day, bellSchedule, nowMins);

  const skin = WIDGET_SKIN_PRESETS.find((s) => s.id === widget.skinId) || WIDGET_SKIN_PRESETS[0];
  const bgIsDark = widget.customBgImage
    ? (widget.customBgIsDark ?? true)
    : skin.defaultText === 'light';
  const isLightText =
    widget.textTheme === 'light' ||
    (widget.textTheme === 'auto' && bgIsDark);

  const effectiveAccent = isLightText
    ? LIGHT_TEXT_ACCENTS[skin.id] || '#34D399'
    : DARK_TEXT_ACCENTS[skin.id] || '#047857';

  let hasScrim = false;
  let scrimColorHex = isLightText ? '#060D1A' : '#F8FAFC';
  let scrimAlpha = 0;

  if (widget.customBgImage) {
    hasScrim = true;
    if (isLightText) {
      scrimColorHex = '#060D1A';
      scrimAlpha = Math.max(
        widget.overlayOpacity,
        widget.textTheme === 'light' && !bgIsDark ? 0.58 : 0.25,
      );
    } else {
      scrimColorHex = '#F8FAFC';
      scrimAlpha = Math.max(widget.overlayOpacity, bgIsDark ? 0.78 : 0.35);
    }
  } else if (isLightText !== bgIsDark) {
    hasScrim = true;
    scrimColorHex = isLightText ? '#080F1E' : '#FFFFFF';
    scrimAlpha = isLightText ? 0.76 : 0.84;
  }

  const isTomorrowMode =
    summary.todayCourses.length === 0 && summary.tomorrowCourses.length > 0;
  const list = isTomorrowMode ? summary.tomorrowCourses : summary.todayCourses;
  const spotlightItem = summary.ongoingCourse || summary.nextCourse || list[0] || null;

  const dateStr = `${now.getMonth() + 1}/${now.getDate()} ${WEEKDAY_NAMES[day - 1]}`;
  const datePillText = `第${currentWeek}周 · ${dateStr}`;
  const statusPillText = isTomorrowMode
    ? `明日 ${summary.tomorrowCourses.length} 节`
    : summary.todayCourses.length === 0
      ? '今日无课'
      : summary.remainingCount === 0
        ? '今日已修完'
        : `待上 ${summary.remainingCount} 节`;

  const gradColors = SKIN_GRADIENT_COLORS[skin.id] || SKIN_GRADIENT_COLORS['obsidian-glass'];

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
    datePillText,
    statusPillText,
    size: widget.size,
    skinId: skin.id,
    gradColors,
    isLightText,
    hasScrim,
    scrimColorHex,
    scrimAlpha,
    accentHex: effectiveAccent,
    bgColorHex: gradColors[1],
    textColorHex: isLightText ? '#F8FAFC' : '#0F172A',
    hasCustomBg: Boolean(widget.customBgImage),
    customBgBase64: widget.customBgImage,
    overlayOpacity: widget.overlayOpacity,
    semesterStartMonday,
    maxWeeks,
    currentWeek,
    isTomorrowMode,
    bellSchedule,
    courses: courses.map((c) => ({
      id: c.id,
      name: c.name,
      location: c.location,
      dayOfWeek: c.dayOfWeek,
      startSection: c.startSection,
      endSection: c.endSection,
      weeks: c.weeks,
      color: c.color,
    })),
    spotlight: spotlightItem
      ? {
          statusText:
            spotlightItem.status === 'ongoing'
              ? `上课中 · 距下课 ${formatDurationText(spotlightItem.minutesLeft || 0)}`
              : isTomorrowMode
                ? `明日 ${spotlightItem.startTime}-${spotlightItem.endTime}`
                : spotlightItem.status === 'finished'
                  ? `已结束 · ${spotlightItem.startTime}-${spotlightItem.endTime}`
                  : `${formatDurationText(spotlightItem.minutesUntilStart || 0)}后 · ${spotlightItem.startTime}`,
          name: spotlightItem.course.name,
          locationText: `${spotlightItem.course.location} · 第${spotlightItem.course.startSection}-${spotlightItem.course.endSection}节`,
        }
      : null,
    items: list.slice(0, 4).map((item) => ({
      startTime: item.startTime,
      endTime: item.endTime,
      timeRange: `${item.startTime}-${item.endTime}`,
      name: item.course.name,
      location: item.course.location,
      sectionText: `第${item.course.startSection}-${item.course.endSection}节`,
      statusTag: isTomorrowMode
        ? '明日'
        : item.status === 'ongoing'
          ? '上课中'
          : item.status === 'finished'
            ? '已结束'
            : '待上',
      isFinished: item.status === 'finished' && !isTomorrowMode,
      isOngoing: item.status === 'ongoing',
      accentHex: item.course.color,
    })),
  };

  if (platform === 'harmony') {
    try {
      getHarmonyBridge()?.syncWidgetData?.(JSON.stringify(payload));
    } catch {
      // ignore
    }
    return;
  }

  try {
    await ScheduleWidget.syncWidgetData(payload);
  } catch {
    // 非原生桌面环境忽略
  }
}
