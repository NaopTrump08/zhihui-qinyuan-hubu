import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Sparkles, X } from 'lucide-react';
import { downloadAndInstallNativeApk, isAndroidNative } from '../native/islandBridge';
import {
  fetchLatestAppRelease,
  getIgnoredUpdateVersion,
  isRemoteReleaseNewer,
  setIgnoredUpdateVersion,
  type RemoteReleaseInfo,
} from '../utils/appUpdater';

interface AutoUpdateBannerProps {
  onNotify: (msg: string) => void;
  /** 开屏每日一言尚未关闭时暂缓弹出与自动忽略计时，避免被遮挡后误忽略 */
  waitForSplash?: boolean;
}

const PROMPT_TIMEOUT_MS = 8000;

// 单次冷启动只执行一次后台检测，切页不重复请求
let hasCheckedThisLaunch = false;

export const AutoUpdateBanner: React.FC<AutoUpdateBannerProps> = ({
  onNotify,
  waitForSplash = false,
}) => {
  const [candidate, setCandidate] = useState<RemoteReleaseInfo | null>(null);
  const [fadingOut, setFadingOut] = useState(false);
  const autoIgnoreTimerRef = useRef<number | null>(null);
  const unmountTimerRef = useRef<number | null>(null);
  const candidateRef = useRef<RemoteReleaseInfo | null>(null);
  candidateRef.current = candidate;

  const clearTimers = useCallback(() => {
    if (autoIgnoreTimerRef.current !== null) {
      window.clearTimeout(autoIgnoreTimerRef.current);
      autoIgnoreTimerRef.current = null;
    }
    if (unmountTimerRef.current !== null) {
      window.clearTimeout(unmountTimerRef.current);
      unmountTimerRef.current = null;
    }
  }, []);

  const dismissAndIgnore = useCallback(() => {
    clearTimers();
    const ver = candidateRef.current?.version;
    if (ver) {
      setIgnoredUpdateVersion(ver);
    }
    setFadingOut(true);
    unmountTimerRef.current = window.setTimeout(() => {
      setCandidate(null);
      setFadingOut(false);
    }, 260);
  }, [clearTimers]);

  useEffect(() => {
    if (!isAndroidNative() || waitForSplash || hasCheckedThisLaunch) return undefined;
    hasCheckedThisLaunch = true;

    let cancelled = false;
    // 开屏每日一言结束后再延迟 800ms 静默探测，断网/超时完全静默不提示
    const delayId = window.setTimeout(async () => {
      const latest = await fetchLatestAppRelease(3500);
      if (cancelled || !latest || !isRemoteReleaseNewer(latest)) return;
      if (getIgnoredUpdateVersion().toLowerCase() === latest.version.toLowerCase()) return;

      setCandidate(latest);
      autoIgnoreTimerRef.current = window.setTimeout(() => {
        if (!cancelled) {
          dismissAndIgnore();
        }
      }, PROMPT_TIMEOUT_MS);
    }, 800);

    return () => {
      cancelled = true;
      window.clearTimeout(delayId);
      clearTimers();
    };
  }, [clearTimers, dismissAndIgnore, waitForSplash]);

  const handleClickDownload = async () => {
    if (!candidate) return;
    clearTimers();
    const info = candidate;
    setCandidate(null);
    setFadingOut(false);

    const res = await downloadAndInstallNativeApk(info.apkUrl, info.apkName, info.version);
    if (res.started) {
      onNotify(
        res.method === 'download_manager'
          ? `已开始后台下载最新版 ${info.version}（状态栏可看进度），完成后自动安装`
          : `正在下载最新版 ${info.version} 安装包…`,
      );
    } else {
      onNotify('下载启动失败，请稍后在「设置」里点击检查更新重试');
    }
  };

  if (!candidate) return null;

  return (
    <div className="auto-update-anchor" role="status" aria-live="polite">
      <div className={`auto-update-banner ${fadingOut ? 'is-fading' : ''}`}>
        <div className="auto-update-head">
          <span className="auto-update-badge">
            <Sparkles size={12} /> 发现新版本 {candidate.version}
          </span>
          <button
            type="button"
            className="auto-update-close"
            onClick={dismissAndIgnore}
            aria-label="忽略此版本"
            title="忽略此版本"
          >
            <X size={14} />
          </button>
        </div>

        <div className="auto-update-desc">
          {candidate.notes
            ? candidate.notes
            : '点击立即后台下载最新版安装包；若暂不更新，未点击将自动忽略此版本'}
        </div>

        <div className="auto-update-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={handleClickDownload}>
            <Download size={13} /> 点击更新
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={dismissAndIgnore}>
            忽略此版本
          </button>
        </div>

        <div
          className="auto-update-progress"
          style={{ animationDuration: `${PROMPT_TIMEOUT_MS}ms` }}
          aria-hidden="true"
        />
      </div>
    </div>
  );
};
