import { registerPlugin } from '@capacitor/core';
import type { BellPeriod, CourseItem } from '../types/schedule';
import { getIsoDayOfWeek } from '../utils/weekParser';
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
  const webOk = typeof Notification !== 'undefined' && Notification.permission === 'granted';
  return { notificationsGranted: webOk, overlayGranted: false, canScheduleExact: true };
}

export async function openSystemOverlaySettings(): Promise<boolean> {
  if (!isAndroidApp()) return false;
  try {
    const res = await IslandReminder.openOverlaySettings();
    return Boolean(res.opened);
  } catch {
    return false;
  }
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

  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    const minutesLeft = Math.max(
      1,
      Math.ceil((payload.targetTimestamp - Date.now()) / 60_000),
    );
    const title = payload.isOngoing
      ? `正在上课：${payload.courseName}`
      : `还有 ${minutesLeft} 分钟上课：${payload.courseName}`;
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
  }
}

export async function syncNativeDayReminders(
  courses: CourseItem[],
  currentWeek: number,
  bellSchedule: BellPeriod[],
  leadMinutes: number,
): Promise<number> {
  const platform = getRuntimePlatform();
  if (platform === 'web') return 0;

  const now = new Date();
  const todayDay = getIsoDayOfWeek(now);
  const sectionMap = new Map(bellSchedule.map((p) => [p.section, p]));
  const items: Array<IslandTriggerPayload & { triggerAtMillis: number }> = [];

  courses
    .filter((c) => c.dayOfWeek === todayDay && c.weeks.includes(currentWeek))
    .forEach((course, idx) => {
      const startBell = sectionMap.get(course.startSection);
      const endBell = sectionMap.get(course.endSection);
      const startTime = startBell?.startTime || '08:00';
      const endTime = endBell?.endTime || '09:40';
      const [sh, sm] = startTime.split(':').map(Number);

      const startDate = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        sh || 8,
        sm || 0,
        0,
        0,
      );
      const triggerAtMillis = startDate.getTime() - leadMinutes * 60_000;
      if (startDate.getTime() > Date.now()) {
        items.push({
          id: 9000 + idx,
          courseName: course.name,
          location: course.location,
          teacher: course.teacher,
          startTime,
          endTime,
          targetTimestamp: startDate.getTime(),
          isOngoing: false,
          colorHex: course.color,
          triggerAtMillis: Math.max(Date.now() + 1000, triggerAtMillis),
        });
      }
    });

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
