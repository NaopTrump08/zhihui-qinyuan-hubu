import { registerPlugin } from '@capacitor/core';
import type { BellPeriod, CourseItem, IslandDisplayMode } from '../types/schedule';
import { formatRemainUntil, listUpcomingClasses } from '../utils/todayEngine';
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
  badge?: string;
  subtitle?: string;
  countdownText?: string;
}

export interface IslandPermissionStatus {
  notificationsGranted: boolean;
  xiaomiFocusGranted?: boolean;
  canScheduleExact: boolean;
  ignoringBatteryOptimizations?: boolean;
  sdkInt?: number;
  androidRelease?: string;
  supportsPromotedLiveUpdates?: boolean;
  canPostPromotedNotifications?: boolean;
  manufacturer?: string;
  brand?: string;
  islandBrandName?: string;
}

export interface IslandDaemonSyncOptions {
  enabled: boolean;
  leadMinutes: number;
  showOngoingCountdown: boolean;
  alwaysShowTodayBar: boolean;
  islandMode: IslandDisplayMode;
  semesterStartMonday: string;
  maxWeeks: number;
  currentWeek: number;
  bellSchedule: BellPeriod[];
  courses: CourseItem[];
}

export interface ApkDownloadProgressEvent {
  state: 'downloading' | 'mirror_switch' | 'ready' | 'permission_required' | 'failed';
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
  mirrorLabel: string;
  message: string;
}

export interface IslandReminderPlugin {
  requestPermission(): Promise<{
    granted: boolean;
    notificationsGranted?: boolean;
  }>;
  checkPermissionsStatus(): Promise<IslandPermissionStatus>;
  downloadAndInstallApk(options: {
    url: string;
    urls?: string[];
    fileName?: string;
    versionLabel?: string;
  }): Promise<{ started: boolean; method?: string; alreadyDownloading?: boolean }>;
  installDownloadedApk(): Promise<{ launched: boolean; permissionRequired?: boolean }>;
  addListener(
    eventName: 'apkDownloadProgress',
    listenerFunc: (event: ApkDownloadProgressEvent) => void,
  ): Promise<{ remove: () => Promise<void> }>;
  openExternalUrl(options: { url: string }): Promise<{ opened: boolean }>;
  openNotificationChannelSettings(): Promise<{ opened: boolean }>;
  openExactAlarmSettings(): Promise<{ opened: boolean }>;
  requestIgnoreBatteryOptimizations(): Promise<{ opened: boolean }>;
  openCalendarIcs(options: { icsContent: string }): Promise<{ opened: boolean }>;
  setStatusBarAppearance(options: { isDarkSurface: boolean }): Promise<void>;
  showLiveNotification(payload: IslandTriggerPayload): Promise<{ shown: boolean }>;
  syncIslandDaemon(options: IslandDaemonSyncOptions): Promise<{ synced: boolean }>;
  triggerPreview(options: {
    courseName: string;
    location: string;
    teacher: string;
    startSection: number;
    endSection: number;
    startTime: string;
    endTime: string;
    targetTimestamp: number;
    isOngoing?: boolean;
    startEpochMs?: number;
    durationSeconds?: number;
  }): Promise<{ shown: boolean }>;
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
      return {
        notificationsGranted: false,
        canScheduleExact: false,
        ignoringBatteryOptimizations: false,
      };
    }
  }
  if (platform === 'harmony') {
    const ok = Boolean(getHarmonyBridge()?.requestNotificationPermission?.() ?? true);
    return { notificationsGranted: ok, canScheduleExact: true };
  }
  const webOk = typeof Notification !== 'undefined' && Notification.permission === 'granted';
  return { notificationsGranted: webOk, canScheduleExact: true };
}

export async function downloadAndInstallNativeApk(
  url: string,
  fileName?: string,
  versionLabel?: string,
  mirrorUrls?: string[],
): Promise<{ started: boolean; method?: string; alreadyDownloading?: boolean }> {
  if (isAndroidApp()) {
    try {
      const res = await IslandReminder.downloadAndInstallApk({
        url,
        urls: mirrorUrls,
        fileName,
        versionLabel,
      });
      if (res.started) return res;
    } catch {
      // fall through
    }
  }
  const webTarget = mirrorUrls?.[0] || url;
  try {
    const a = document.createElement('a');
    a.href = webTarget;
    a.download = fileName || 'zhihui-qinyuan-latest.apk';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return { started: true, method: 'web_direct' };
  } catch {
    window.location.href = webTarget;
    return { started: true, method: 'web_redirect' };
  }
}

export async function installDownloadedNativeApk(): Promise<{
  launched: boolean;
  permissionRequired?: boolean;
}> {
  if (!isAndroidApp()) return { launched: false };
  try {
    return await IslandReminder.installDownloadedApk();
  } catch {
    return { launched: false };
  }
}

export function addApkDownloadProgressListener(
  listener: (event: ApkDownloadProgressEvent) => void,
): () => void {
  if (!isAndroidApp()) return () => {};
  let removed = false;
  let handle: { remove: () => Promise<void> } | null = null;
  IslandReminder.addListener('apkDownloadProgress', (event) => {
    if (!removed) listener(event);
  })
    .then((h) => {
      if (removed) {
        h.remove().catch(() => {});
      } else {
        handle = h;
      }
    })
    .catch(() => {});

  return () => {
    removed = true;
    handle?.remove().catch(() => {});
  };
}

export async function openExternalBrowserUrl(url: string): Promise<boolean> {
  if (isAndroidApp()) {
    try {
      const res = await IslandReminder.openExternalUrl({ url });
      if (res.opened) return true;
    } catch {
      // fall through
    }
  }
  try {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  } catch {
    return false;
  }
}

export async function openSystemNotificationSettings(): Promise<boolean> {
  if (!isAndroidApp()) return false;
  try {
    const res = await IslandReminder.openNotificationChannelSettings();
    return Boolean(res.opened);
  } catch {
    return false;
  }
}

export async function openSystemExactAlarmSettings(): Promise<boolean> {
  if (!isAndroidApp()) return false;
  try {
    const res = await IslandReminder.openExactAlarmSettings();
    return Boolean(res.opened);
  } catch {
    return false;
  }
}

export async function requestSystemBatteryKeepAlive(): Promise<boolean> {
  if (!isAndroidApp()) return false;
  try {
    const res = await IslandReminder.requestIgnoreBatteryOptimizations();
    return Boolean(res.opened);
  } catch {
    return false;
  }
}

export async function openNativeCalendarIcs(icsContent: string): Promise<boolean> {
  if (!isAndroidApp()) return false;
  try {
    const res = await IslandReminder.openCalendarIcs({ icsContent });
    return Boolean(res.opened);
  } catch {
    return false;
  }
}

export async function syncNativeIslandDaemon(options: IslandDaemonSyncOptions): Promise<boolean> {
  if (!isAndroidApp()) return false;
  try {
    const res = await IslandReminder.syncIslandDaemon(options);
    return Boolean(res.synced);
  } catch {
    return false;
  }
}

export async function triggerNativeIslandPreview(
  options: {
    courseName: string;
    location: string;
    teacher: string;
    startSection: number;
    endSection: number;
    startTime: string;
    endTime: string;
    targetTimestamp: number;
    isOngoing?: boolean;
    startEpochMs?: number;
    durationSeconds?: number;
  },
): Promise<boolean> {
  if (!isAndroidApp()) return false;
  try {
    const res = await IslandReminder.triggerPreview(options);
    return Boolean(res.shown);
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
