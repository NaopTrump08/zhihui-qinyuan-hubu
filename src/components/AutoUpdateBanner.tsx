import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Sparkles, X } from 'lucide-react';
import {
  addApkDownloadProgressListener,
  downloadAndInstallNativeApk,
  installDownloadedNativeApk,
  isAndroidNative,
  type ApkDownloadProgressEvent,
} from '../native/islandBridge';
import {
  buildApkMirrorUrls,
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
  const [dlEvent, setDlEvent] = useState<ApkDownloadProgressEvent | null>(null);
  const [downloading, setDownloading] = useState(false);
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
      const latest = await fetchLatestAppRelease(5500);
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

  useEffect(() => {
    if (!downloading || !isAndroidNative()) return undefined;
    return addApkDownloadProgressListener((ev) => {
      setDlEvent(ev);
      if (ev.state === 'ready') {
        setDownloading(false);
        setCandidate(null);
        setFadingOut(false);
        onNotify('新版安装包已下载完成，正在拉起安装界面…');
      } else if (ev.state === 'permission_required') {
        setDownloading(false);
        onNotify('安装包已就绪，请允许「安装未知应用」，返回后将自动继续安装');
      } else if (ev.state === 'failed') {
        setDownloading(false);
        onNotify(ev.message || '下载失败，请稍后在「设置」里点击检查更新重试');
      }
    });
  }, [downloading, onNotify]);

  const handleClickDownload = async () => {
    if (!candidate) return;
    clearTimers();
    if (dlEvent?.state === 'permission_required' || dlEvent?.state === 'ready') {
      await installDownloadedNativeApk();
      return;
    }
    if (downloading) return;

    const info = candidate;
    const mirrorUrls =
      info.mirrorUrls?.length > 0 ? info.mirrorUrls : buildApkMirrorUrls(info.apkUrl);
    setDownloading(true);
    setDlEvent({
      state: 'downloading',
      percent: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      mirrorLabel: '国内加速线路 1',
      message: '正在连接国内加速线路…',
    });

    const res = await downloadAndInstallNativeApk(
      info.apkUrl,
      info.apkName,
      info.version,
      mirrorUrls,
    );
    if (res.started) {
      if (res.method !== 'in_app_stream') {
        setDownloading(false);
        setCandidate(null);
        setFadingOut(false);
      }
      onNotify(`已开启国内加速下载最新版 ${info.version}，完成后自动拉起安装`);
    } else {
      setDownloading(false);
      setDlEvent(null);
      onNotify('下载启动失败，请稍后在「设置」里点击检查更新重试');
    }
  };

  if (!candidate) return null;

  const isBusy = downloading && (dlEvent?.state === 'downloading' || dlEvent?.state === 'mirror_switch');
  const pct = dlEvent?.percent ?? 0;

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
            onClick={() => {
              setDownloading(false);
              setDlEvent(null);
              dismissAndIgnore();
            }}
            aria-label="忽略此版本"
            title="忽略此版本"
          >
            <X size={14} />
          </button>
        </div>

        <div className="auto-update-desc">
          {isBusy
            ? dlEvent?.message || `正在下载 ${candidate.version}（${pct}%）…`
            : dlEvent?.state === 'permission_required'
              ? '安装包已就绪，请开启「安装未知应用」权限后点此立即安装'
              : candidate.notes
                ? candidate.notes
                : '点击立即通过国内加速线路下载安装；未点击将自动忽略此版本'}
        </div>

        <div className="auto-update-actions">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={isBusy}
            onClick={handleClickDownload}
          >
            <Download size={13} />{' '}
            {isBusy
              ? pct > 0
                ? `下载中 ${pct}%`
                : '连接线路中…'
              : dlEvent?.state === 'permission_required'
                ? '立即安装'
                : '点击更新'}
          </button>
          {!isBusy && (
            <button type="button" className="btn btn-outline btn-sm" onClick={dismissAndIgnore}>
              忽略此版本
            </button>
          )}
        </div>

        {isBusy ? (
          <div
            className="auto-update-progress"
            style={{
              animation: 'none',
              transform: `scaleX(${Math.max(0.06, Math.min(1, pct / 100))})`,
              transformOrigin: 'left center',
              transition: 'transform 0.25s ease',
            }}
            aria-hidden="true"
          />
        ) : (
          <div
            className="auto-update-progress"
            style={{ animationDuration: `${PROMPT_TIMEOUT_MS}ms` }}
            aria-hidden="true"
          />
        )}
      </div>
    </div>
  );
};
