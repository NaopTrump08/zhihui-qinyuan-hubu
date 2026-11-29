import { Capacitor, registerPlugin } from '@capacitor/core';

export interface OpenPortalOptions {
  url: string;
  title?: string;
  isCourseEntry?: boolean;
  targetKeyword?: string;
}

export interface OpenPortalResult {
  extractedPayload?: string;
  closedByUser?: boolean;
}

export interface QinyuanPortalPlugin {
  openPortal(options: OpenPortalOptions): Promise<OpenPortalResult>;
}

const QinyuanPortal = registerPlugin<QinyuanPortalPlugin>('QinyuanPortal');

export function isNativeAndroidApp(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

/**
 * 打开湖北大学官方入口：
 * - 在 Android 原生 App 内：唤起带 Cookie 持久化与「一键提取课表」悬浮栏的原生 WebView
 * - 在普通浏览器内：由调用方弹出引导抽屉或新标签页打开
 */
export async function openQinyuanNativePortal(
  options: OpenPortalOptions,
): Promise<OpenPortalResult> {
  if (!isNativeAndroidApp()) {
    throw new Error('NOT_NATIVE_ANDROID');
  }
  return QinyuanPortal.openPortal(options);
}
