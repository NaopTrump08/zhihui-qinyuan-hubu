import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getDailyQuoteForDate } from '../constants/dailyQuotes';

interface DailyQuoteSplashProps {
  enabled: boolean;
  durationSec?: number;
  isDarkSurface?: boolean;
  onVisibilityChange?: (visible: boolean) => void;
}

declare global {
  interface Window {
    __qinyuanDismissSplash?: () => boolean;
  }
}

// 仅在 App 每次冷启动时展示一次；切后台再回前台或切换 Tab 绝不重复弹出
let hasShownColdStartSplash = false;

export const DailyQuoteSplash: React.FC<DailyQuoteSplashProps> = ({
  enabled,
  durationSec = 3.2,
  isDarkSurface = false,
  onVisibilityChange,
}) => {
  const safeDurationMs = Math.max(1600, Math.min(6000, Math.round(durationSec * 1000)));
  const [phase, setPhase] = useState<'visible' | 'fading' | 'hidden'>(() => {
    if (!enabled || hasShownColdStartSplash) return 'hidden';
    hasShownColdStartSplash = true;
    return 'visible';
  });

  const timerRef = useRef<number | null>(null);
  const unmountRef = useRef<number | null>(null);

  const { quote, beijingDateLabel } = useMemo(() => getDailyQuoteForDate(new Date()), []);

  const dismissNow = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (unmountRef.current !== null) {
      window.clearTimeout(unmountRef.current);
      unmountRef.current = null;
    }
    setPhase('hidden');
  }, []);

  useEffect(() => {
    const isVisible = phase !== 'hidden';
    onVisibilityChange?.(isVisible);
    if (isVisible) {
      window.__qinyuanDismissSplash = () => {
        dismissNow();
        return true;
      };
    } else if (window.__qinyuanDismissSplash) {
      delete window.__qinyuanDismissSplash;
    }
    return () => {
      if (window.__qinyuanDismissSplash) {
        delete window.__qinyuanDismissSplash;
      }
    };
  }, [dismissNow, onVisibilityChange, phase]);

  useEffect(() => {
    if (phase === 'visible') {
      // 驻留 durationSec 秒后柔和淡出，进入 fading 后立即释放点击穿透（pointer-events: none）
      timerRef.current = window.setTimeout(() => {
        setPhase('fading');
      }, safeDurationMs);
      return () => {
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
          timerRef.current = null;
        }
      };
    }
    if (phase === 'fading') {
      // 独立 effect 驱动 480ms 淡出销毁，防止 phase 变化时 cleanup 误取消 unmountRef 导致开屏卡死
      unmountRef.current = window.setTimeout(() => {
        setPhase('hidden');
      }, 480);
      return () => {
        if (unmountRef.current !== null) {
          window.clearTimeout(unmountRef.current);
          unmountRef.current = null;
        }
      };
    }
    return undefined;
  }, [phase, safeDurationMs]);

  if (phase === 'hidden') return null;

  return (
    <div
      className={`daily-quote-splash ${isDarkSurface ? 'is-dark' : ''} ${
        phase === 'fading' ? 'is-fading' : ''
      }`}
      role="dialog"
      aria-label="每日一言开屏"
      onPointerDown={dismissNow}
      onClick={dismissNow}
    >
      <div className="daily-quote-inner">
        <div className="daily-quote-eyebrow">
          <span>每日一言</span>
          <span className="daily-quote-dot">·</span>
          <span>{beijingDateLabel}</span>
        </div>

        <blockquote className="daily-quote-text">{quote.zh}</blockquote>

        <div className="daily-quote-author">— {quote.author}</div>

        {quote.en && <p className="daily-quote-en">{quote.en}</p>}
      </div>

      <div className="daily-quote-footer">
        <div
          className="daily-quote-progress"
          style={{ animationDuration: `${safeDurationMs}ms` }}
          aria-hidden="true"
        />
        <div className="daily-quote-skip-hint">轻触任意处进入课表</div>
      </div>
    </div>
  );
};
