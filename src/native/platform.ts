import { Capacitor } from '@capacitor/core';
import { getDesktopBridge } from './desktopBridge';

export type RuntimePlatform = 'harmony' | 'ios' | 'android' | 'windows' | 'web';

export interface HarmonyBridgeApi {
  getSafeInsets?: () => string;
  setStatusBarAppearance?: (isDarkSurface: boolean) => void;
  openPortal?: (optionsJson: string) => void;
  requestNotificationPermission?: () => boolean;
  triggerIslandReminder?: (payloadJson: string) => void;
  scheduleDayReminders?: (itemsJson: string) => number;
  clearIslandReminder?: () => void;
  syncWidgetData?: (payloadJson: string) => void;
}

declare global {
  interface Window {
    HarmonyQinyuanBridge?: HarmonyBridgeApi;
    __onHarmonyPortalResult?: (payloadJson: string) => void;
  }
}

export function getHarmonyBridge(): HarmonyBridgeApi | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.HarmonyQinyuanBridge;
}

export function getRuntimePlatform(): RuntimePlatform {
  if (getDesktopBridge()) return 'windows';
  if (getHarmonyBridge()) {
    return 'harmony';
  }
  if (Capacitor.isNativePlatform()) {
    const p = Capacitor.getPlatform();
    if (p === 'ios') return 'ios';
    if (p === 'android') return 'android';
  }
  return 'web';
}

export function isNativeApp(): boolean {
  const platform = getRuntimePlatform();
  return platform === 'harmony' || platform === 'ios' || platform === 'android';
}

export function isDesktopApp(): boolean {
  return getRuntimePlatform() === 'windows';
}

export function isAndroidApp(): boolean {
  return getRuntimePlatform() === 'android';
}
