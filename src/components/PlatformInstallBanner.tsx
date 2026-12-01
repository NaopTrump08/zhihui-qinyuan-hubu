import React, { useEffect, useState } from 'react';
import { Download, Share2, Smartphone, X } from 'lucide-react';
import { isDesktopApp, isNativeApp } from '../native/platform';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'qinyuan_install_banner_dismissed';

export const PlatformInstallBanner: React.FC<{ onNotify: (msg: string) => void }> = ({
  onNotify,
}) => {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  if (typeof window === 'undefined' || isNativeApp() || isDesktopApp() || dismissed) return null;

  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    Boolean((window.navigator as unknown as { standalone?: boolean }).standalone);
  if (isStandalone) return null;

  const ua = window.navigator.userAgent || '';
  const isApple =
    /iPhone|iPad|iPod/i.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  const isHuawei = /HarmonyOS|OpenHarmony|ArkWeb|HUAWEI|HONOR/i.test(ua);
  const isInAppBrowser = /MicroMessenger|QQ\//i.test(ua);

  if (!isApple && !isHuawei && !isInAppBrowser && !deferredPrompt) {
    return null;
  }

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const res = await deferredPrompt.userChoice;
    if (res.outcome === 'accepted') {
      setDismissed(true);
      onNotify('正在将「智慧琴园」添加到您的手机桌面！');
    }
    setDeferredPrompt(null);
  };

  const dismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // ignore
    }
  };

  let title = '添加到手机桌面 · 独立全屏离线运行';
  let body = '点击安装即可像原生 App 一样秒开课表，无网络也能查看课程与作息。';

  if (isInAppBrowser) {
    title = '苹果 / 华为安装提示';
    body = '检测到当前为微信/QQ内置浏览器：点击右上角「···」选择在 Safari 或手机浏览器中打开，即可一键添加到桌面。';
  } else if (isApple) {
    title = '苹果 iPhone / iPad 免签安装';
    body =
      '点击 Safari 底部「分享」按钮 →「添加到主屏幕」，即可生成独立桌面图标并支持离线查看（导入页可导出 .ics 开启原生日历提醒）。';
  } else if (isHuawei) {
    title = '华为 / 鸿蒙设备安装引导';
    body =
      '支持在华为浏览器添加到桌面直接全屏运行；鸿蒙 4.2 及以下也可下载 APK，纯血鸿蒙 5.0+ 可导出 .ics 联动华为日历实况窗。';
  }

  return (
    <div
      className="card"
      style={{
        marginBottom: 10,
        padding: '11px 13px',
        display: 'flex',
        alignItems: 'flex-start',
        gap: 10,
        borderColor: 'color-mix(in srgb, var(--primary) 35%, var(--border))',
      }}
    >
      <Smartphone size={18} color="var(--primary)" style={{ flexShrink: 0, marginTop: 2 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 3 }}>{title}</div>
        <div className="muted-text" style={{ fontSize: 11.5, lineHeight: 1.5 }}>
          {body}
        </div>
        {(deferredPrompt || isApple) && (
          <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            {deferredPrompt && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleInstallClick}
              >
                <Download size={13} /> 立即安装到桌面
              </button>
            )}
            {isApple && !isInAppBrowser && (
              <span className="pill-badge" style={{ fontSize: 11 }}>
                <Share2 size={11} /> 底部 分享 → 添加到主屏幕
              </span>
            )}
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label="关闭安装提示"
        style={{
          border: 'none',
          background: 'transparent',
          color: 'var(--text-muted)',
          cursor: 'pointer',
          padding: 2,
          flexShrink: 0,
        }}
      >
        <X size={15} />
      </button>
    </div>
  );
};
