import { Capacitor } from '@capacitor/core';

export type RuntimePlatform = 'harmony' | 'ios' | 'android' | 'web';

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
  return getRuntimePlatform() !== 'web';
}

export function isAndroidApp(): boolean {
  return getRuntimePlatform() === 'android';
}
