import { registerPlugin } from '@capacitor/core';
import { getHarmonyBridge, getRuntimePlatform, isNativeApp } from './platform';

export interface OpenPortalOptions {
  url: string;
  title?: string;
  isCourseEntry?: boolean;
  isExamEntry?: boolean;
  targetKeyword?: string;
}

export interface OpenPortalResult {
  extractedPayload?: string;
  extractedExamPayload?: string;
  closedByUser?: boolean;
}

export interface QinyuanPortalPlugin {
  openPortal(options: OpenPortalOptions): Promise<OpenPortalResult>;
}

const QinyuanPortal = registerPlugin<QinyuanPortalPlugin>('QinyuanPortal');

export function isNativeMobileApp(): boolean {
  return isNativeApp();
}

export function isNativeAndroidApp(): boolean {
  return isNativeApp();
}

/**
 * 打开湖北大学官方入口：
 * - Android / iOS 原生 App：唤起带 Cookie 持久化与「一键提取课表」悬浮栏的原生 WebView
 * - 鸿蒙 HarmonyOS NEXT：通过 ArkWeb JavaScriptProxy 打开内置门户抽屉页
 * - 普通浏览器：由调用方弹出引导抽屉或新标签页打开
 */
export async function openQinyuanNativePortal(
  options: OpenPortalOptions,
): Promise<OpenPortalResult> {
  const platform = getRuntimePlatform();
  if (platform === 'harmony') {
    const bridge = getHarmonyBridge();
    if (!bridge?.openPortal) {
      throw new Error('HARMONY_PORTAL_UNAVAILABLE');
    }
    return new Promise<OpenPortalResult>((resolve) => {
      window.__onHarmonyPortalResult = (payloadJson: string) => {
        window.__onHarmonyPortalResult = undefined;
        try {
          resolve(JSON.parse(payloadJson) as OpenPortalResult);
        } catch {
          resolve({ extractedPayload: payloadJson });
        }
      };
      bridge.openPortal!(JSON.stringify(options));
    });
  }

  if (platform === 'android' || platform === 'ios') {
    return QinyuanPortal.openPortal(options);
  }

  throw new Error('NOT_NATIVE_MOBILE');
}
