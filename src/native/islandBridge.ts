import { registerPlugin } from '@capacitor/core';
import type { BellPeriod, CourseItem } from '../types/schedule';
import { formatRemainUntil, listUpcomingClasses } from '../utils/todayEngine';
import { getIsoDayOfWeek } from '../utils/weekParser';
import { getDesktopBridge } from './desktopBridge';
import { buildWindowsDayReminders } from './desktopReminders';
import { getHarmonyBridge, getRuntimePlatform, isAndroidApp, isNativeApp } from './platform';

export interface IslandTriggerPayload {
  id: number;
  courseName: string;
  location: string;
  teacher: string;
  startTime: string;
  endTime: string;
  targetTimestamp: number;
  isOngoing: boolean;
  colorHex: string;
  badge?: string;
  subtitle?: string;
  countdownText?: string;
  isPreview?: boolean;
}

export interface IslandPermissionStatus {
  notificationsGranted: boolean;
  overlayGranted: boolean;
  canScheduleExact: boolean;
}

export interface IslandReminderPlugin {
  requestPermission(): Promise<{
    granted: boolean;
    notificationsGranted?: boolean;
    overlayGranted?: boolean;
  }>;
  checkPermissionsStatus(): Promise<IslandPermissionStatus>;
  openOverlaySettings(): Promise<{ opened: boolean }>;
  setStatusBarAppearance(options: { isDarkSurface: boolean }): Promise<void>;
  showLiveNotification(payload: IslandTriggerPayload): Promise<{ shown: boolean }>;
  scheduleDayReminders(options: {
    items: Array<IslandTriggerPayload & { triggerAtMillis: number }>;
  }): Promise<{ scheduled: number }>;
  clearLiveNotification(): Promise<void>;
}

const IslandReminder = registerPlugin<IslandReminderPlugin>('IslandReminder');

export function isAndroidNative(): boolean {
  return isAndroidApp();
}

export function isNativeRemindCapable(): boolean {
  return isNativeApp();
}

export async function getIslandPermissionStatus(): Promise<IslandPermissionStatus> {
  const platform = getRuntimePlatform();
  if (platform === 'android' || platform === 'ios') {
    try {
      return await IslandReminder.checkPermissionsStatus();
    } catch {
      return { notificationsGranted: false, overlayGranted: false, canScheduleExact: false };
    }
  }
  if (platform === 'harmony') {
    const ok = Boolean(getHarmonyBridge()?.requestNotificationPermission?.() ?? true);
    return { notificationsGranted: ok, overlayGranted: false, canScheduleExact: true };
  }
  if (platform === 'windows') {
    const ok = Boolean(await getDesktopBridge()?.notificationSupported());
    return { notificationsGranted: ok, overlayGranted: false, canScheduleExact: true };
  }
  const webOk = typeof Notification !== 'undefined' && Notification.permission === 'granted';
  return { notificationsGranted: webOk, overlayGranted: false, canScheduleExact: true };
}

export async function syncSystemStatusBarAppearance(isDarkSurface: boolean): Promise<void> {
  const platform = getRuntimePlatform();
  if (platform === 'harmony') {
    getHarmonyBridge()?.setStatusBarAppearance?.(isDarkSurface);
    return;
  }
  if (platform === 'android' || platform === 'ios') {
    try {
      await IslandReminder.setStatusBarAppearance({ isDarkSurface });
    } catch {
      // ignore
    }
  }
}

export async function requestIslandNotificationPermission(): Promise<boolean> {
  const platform = getRuntimePlatform();
  if (platform === 'harmony') {
    return Boolean(getHarmonyBridge()?.requestNotificationPermission?.() ?? true);
  }
  if (platform === 'android' || platform === 'ios') {
    try {
      const res = await IslandReminder.requestPermission();
      return Boolean(res.granted);
    } catch {
      return false;
    }
  }
  if (platform === 'windows') {
    return Boolean(await getDesktopBridge()?.notificationSupported());
  }
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  const perm = await Notification.requestPermission();
  return perm === 'granted';
}

export async function triggerSystemIslandNotification(
  payload: IslandTriggerPayload,
): Promise<boolean> {
  const platform = getRuntimePlatform();
  if (platform === 'harmony') {
    getHarmonyBridge()?.triggerIslandReminder?.(JSON.stringify(payload));
    return true;
  }
  if (platform === 'android' || platform === 'ios') {
    try {
      const res = await IslandReminder.showLiveNotification(payload);
      return Boolean(res.shown);
    } catch {
      return false;
    }
  }

  if (platform === 'windows') {
    const bridge = getDesktopBridge();
    if (!bridge) return false;
    // 课前、上课、下课由主进程定时发出。这里只负责设置页的预览，避免和定时通知各响一次。
    if (!payload.isPreview) return true;
    const minutesLeft = Math.max(0, Math.ceil((payload.targetTimestamp - Date.now()) / 60_000));
    const remain = payload.countdownText || formatRemainUntil(minutesLeft);
    return bridge.notify({
      title: `课前提醒预览：${payload.courseName}`,
      body: `${payload.location} · ${payload.startTime}-${payload.endTime} · ${remain}`,
      kind: 'preview',
      dedupeKey: `preview:${payload.courseName}:${Date.now()}`,
    });
  }

  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    const minutesLeft = Math.max(
      0,
      Math.ceil((payload.targetTimestamp - Date.now()) / 60_000),
    );
    const remain = payload.countdownText || formatRemainUntil(minutesLeft);
    const title = payload.isOngoing
      ? `正在上课：${payload.courseName}`
      : `${remain}：${payload.courseName}`;
    try {
      new Notification(title, {
        body: `${payload.location} · ${payload.startTime}-${payload.endTime} · ${payload.teacher}`,
        tag: `hubu-island-${payload.id}`,
      });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export async function clearSystemIslandNotification(): Promise<void> {
  const platform = getRuntimePlatform();
  if (platform === 'harmony') {
    getHarmonyBridge()?.clearIslandReminder?.();
    return;
  }
  if (platform === 'android' || platform === 'ios') {
    try {
      await IslandReminder.clearLiveNotification();
    } catch {
      // ignore
    }
    return;
  }
  if (platform === 'windows') {
    await getDesktopBridge()?.closeActiveNotification();
  }
}

export async function clearDesktopScheduledReminders(): Promise<void> {
  await getDesktopBridge()?.clearScheduledReminders();
}

export async function openDesktopNotificationSettings(): Promise<void> {
  await getDesktopBridge()?.openNotificationSettings();
}

export async function syncNativeDayReminders(
  courses: CourseItem[],
  currentWeek: number,
  bellSchedule: BellPeriod[],
  leadMinutes: number,
): Promise<number> {
  const platform = getRuntimePlatform();
  if (platform === 'web') return 0;
  if (platform === 'windows') {
    const bridge = getDesktopBridge();
    if (!bridge) return 0;
    const items = buildWindowsDayReminders({
      courses,
      currentWeek,
      bellSchedule,
      leadMinutes,
    });
    return bridge.scheduleReminders(items);
  }

  const now = new Date();
  const todayDay = getIsoDayOfWeek(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const items: Array<IslandTriggerPayload & { triggerAtMillis: number }> = [];

  // 今天剩余的课，以及跨过午夜的明天课程。倒计时锚点是实际上课时刻。
  listUpcomingClasses(courses, currentWeek, todayDay, bellSchedule, nowMinutes, 2).forEach(
    (hit, idx) => {
      const [sh, sm] = hit.startTime.split(':').map(Number);
      const startDate = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + hit.dayOffset,
        sh || 0,
        sm || 0,
        0,
        0,
      );
      const countdownText = formatRemainUntil(hit.minutesUntilStart, hit.dayOffset);
      const triggerAtMillis = startDate.getTime() - leadMinutes * 60_000;
      if (startDate.getTime() > Date.now()) {
        items.push({
          id: 9000 + idx,
          courseName: hit.course.name,
          location: hit.course.location,
          teacher: hit.course.teacher,
          startTime: hit.startTime,
          endTime: hit.endTime,
          targetTimestamp: startDate.getTime(),
          isOngoing: false,
          colorHex: hit.course.color,
          badge: '即将上课',
          countdownText,
          subtitle: `${hit.course.location} · ${hit.startTime}-${hit.endTime} · ${countdownText}`,
          triggerAtMillis: Math.max(Date.now() + 1000, triggerAtMillis),
        });
      }
    },
  );

  if (platform === 'harmony') {
    try {
      return Number(getHarmonyBridge()?.scheduleDayReminders?.(JSON.stringify(items)) ?? items.length);
    } catch {
      return 0;
    }
  }

  try {
    const res = await IslandReminder.scheduleDayReminders({ items });
    return res.scheduled;
  } catch {
    return 0;
  }
}
