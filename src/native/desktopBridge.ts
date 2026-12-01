import type { DesktopReminderItem } from './desktopReminders';

export interface DesktopNotifyPayload {
  title: string;
  body: string;
  kind: 'lead' | 'start' | 'end' | 'live' | 'preview';
  dedupeKey: string;
}

export interface QinyuanDesktopApi {
  kind: 'windows';
  version: string;
  notify: (payload: DesktopNotifyPayload) => Promise<boolean>;
  scheduleReminders: (items: DesktopReminderItem[]) => Promise<number>;
  clearScheduledReminders: () => Promise<void>;
  closeActiveNotification: () => Promise<void>;
  notificationSupported: () => Promise<boolean>;
  openNotificationSettings: () => Promise<void>;
}

declare global {
  interface Window {
    qinyuanDesktop?: QinyuanDesktopApi;
  }
}

export function getDesktopBridge(): QinyuanDesktopApi | undefined {
  if (typeof window === 'undefined') return undefined;
  const api = window.qinyuanDesktop;
  if (!api || api.kind !== 'windows') return undefined;
  return api;
}
