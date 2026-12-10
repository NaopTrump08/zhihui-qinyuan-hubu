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
  'wakeup-macaron': ['#FFFFFF', '#F4FBF8', '#EEF6FF'],
  'sakura-blossom': ['#FFF1F2', '#FCE7F3', '#FEF3C7'],
};

const LIGHT_TEXT_ACCENTS: Record<string, string> = {
  'obsidian-glass': '#34D399',
  'qinyuan-emerald': '#A7F3D0',
  'morning-porcelain': '#6EE7B7',
  'shahu-azure': '#BAE6FD',
  'sunset-amber': '#FDE68A',
  'wakeup-macaron': '#6EE7B7',
  'sakura-blossom': '#FBCFE8',
};

const DARK_TEXT_ACCENTS: Record<string, string> = {
  'obsidian-glass': '#047857',
  'qinyuan-emerald': '#065F46',
  'morning-porcelain': '#0B7050',
  'shahu-azure': '#1D4ED8',
  'sunset-amber': '#B45309',
  'wakeup-macaron': '#0B7050',
  'sakura-blossom': '#BE185D',
};

const WEEKDAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export interface WidgetCourseLite {
  id: string;
  name: string;
  location: string;
  teacher: string;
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
  size: 'compact' | 'medium' | 'large' | 'week';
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
  customBgPosX: number;
  customBgPosY: number;
  customBgZoom: number;
  syncStyleToDesktop: boolean;
  overlayOpacity: number;
  semesterStartMonday: string;
  maxWeeks: number;
  currentWeek: number;
  showWeekend: boolean;
  leadMinutes: number;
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
  showWeekend = false,
  leadMinutes = 15,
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

  const safeLead = Math.max(1, leadMinutes || 15);
  // 严格聚焦今日课程，不在傍晚下课后强行切换到明日课表或显示十几小时倒计时
  const isTomorrowMode = false;
  const list = summary.todayCourses;
  const todayUpcoming = summary.nextCourse?.dayOffset === 0 ? summary.nextCourse : null;
  const spotlightItem = summary.ongoingCourse || todayUpcoming || null;
  const inLeadWindow =
    Boolean(todayUpcoming) && (todayUpcoming?.minutesUntilStart ?? 9999) <= safeLead;

  const dateStr = `${now.getMonth() + 1}/${now.getDate()} ${WEEKDAY_NAMES[day - 1]}`;
  const datePillText = `第${currentWeek}周 · ${dateStr}`;
  const statusPillText =
    summary.todayCourses.length === 0
      ? '今日无课'
      : summary.remainingCount === 0
        ? '今日已修完'
        : `待上 ${summary.remainingCount} 节`;

  const gradColors = SKIN_GRADIENT_COLORS[skin.id] || SKIN_GRADIENT_COLORS['obsidian-glass'];

  const payload: WidgetSyncPayload = {
    headerTitle: `今日课表 · 第${currentWeek}周`,
    subTitle:
      summary.ongoingCourse
        ? `上课中 · 剩${summary.ongoingCourse.minutesLeft}分钟`
        : todayUpcoming
          ? inLeadWindow
            ? `即将上课 · ${formatDurationText(todayUpcoming.minutesUntilStart || 0)}后 @ ${todayUpcoming.course.location}`
            : `今日下一节 · ${todayUpcoming.startTime} @ ${todayUpcoming.course.location}`
          : summary.todayCourses.length > 0
            ? '今日课程已全部结束，好好休息'
            : '今日无排课，享受轻松一天',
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
    customBgPosX: Math.max(0, Math.min(100, widget.customBgPosX ?? 50)),
    customBgPosY: Math.max(0, Math.min(100, widget.customBgPosY ?? 50)),
    customBgZoom: Math.max(1, Math.min(2.5, widget.customBgZoom ?? 1)),
    syncStyleToDesktop: widget.syncStyleToDesktop ?? true,
    overlayOpacity: widget.overlayOpacity,
    semesterStartMonday,
    maxWeeks,
    currentWeek,
    showWeekend,
    leadMinutes: safeLead,
    isTomorrowMode,
    bellSchedule,
    courses: courses.map((c) => ({
      id: c.id,
      name: c.name,
      location: c.location,
      teacher: c.teacher,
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
              : (spotlightItem.minutesUntilStart ?? 9999) <= safeLead
                ? `即将上课 · ${formatDurationText(spotlightItem.minutesUntilStart || 0)}后 · ${spotlightItem.startTime}`
                : `今日下一节 · ${spotlightItem.startTime}`,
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
