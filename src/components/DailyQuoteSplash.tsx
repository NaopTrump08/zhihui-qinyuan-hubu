import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getDailyQuoteForDate } from '../constants/dailyQuotes';

interface DailyQuoteSplashProps {
  enabled: boolean;
  isDarkSurface?: boolean;
}

// 仅在 App 每次冷启动时展示一次；切后台再回前台或切换 Tab 绝不重复弹出
let hasShownColdStartSplash = false;

export const DailyQuoteSplash: React.FC<DailyQuoteSplashProps> = ({
  enabled,
  isDarkSurface = false,
}) => {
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
    if (phase !== 'visible') return undefined;

    // 1.25s 后自动开始柔和淡出，进入 fading 后立即释放点击穿透（pointer-events: none），零耽误查课
    timerRef.current = window.setTimeout(() => {
      setPhase('fading');
      unmountRef.current = window.setTimeout(() => {
        setPhase('hidden');
      }, 340);
    }, 1250);

    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (unmountRef.current !== null) window.clearTimeout(unmountRef.current);
    };
  }, [phase]);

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

      <div className="daily-quote-skip-hint">轻触任意处即刻进入</div>
    </div>
  );
};
