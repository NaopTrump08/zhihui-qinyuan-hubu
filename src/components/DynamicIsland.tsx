import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BellRing, ChevronDown, Clock, MapPin, User, X } from 'lucide-react';
import {
  clearDesktopScheduledReminders,
  clearSystemIslandNotification,
  syncNativeDayReminders,
  triggerSystemIslandNotification,
} from '../native/islandBridge';
import { isDesktopApp } from '../native/platform';
import type { BellPeriod, CourseItem, IslandReminderSettings } from '../types/schedule';
import {
  formatCompactRemain,
  getTodayScheduleStatus,
  projectCourseStart,
  resolveReminderCountdown,
} from '../utils/todayEngine';
import { getIsoDayOfWeek } from '../utils/weekParser';

export interface IslandPreviewRequest {
  nonce: number;
  course?: CourseItem;
}

interface DynamicIslandProps {
  courses: CourseItem[];
  currentWeek: number;
  bellSchedule: BellPeriod[];
  settings: IslandReminderSettings;
  previewRequest: IslandPreviewRequest | null;
  onSelectCourse: (course: CourseItem) => void;
  onVisibilityChange?: (visible: boolean) => void;
}

interface ActiveIslandState {
  course: CourseItem;
  startTime: string;
  endTime: string;
  isOngoing: boolean;
  minutesLeft: number;
  dayOffset: number;
  progressPercent: number;
  isPreview: boolean;
  key: string;
}

function clockOnDay(base: Date, dayOffset: number, hhmm: string): number {
  const [hh, mm] = hhmm.split(':').map(Number);
  return new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() + dayOffset,
    hh || 0,
    mm || 0,
    0,
    0,
  ).getTime();
}

export const DynamicIsland: React.FC<DynamicIslandProps> = ({
  courses,
  currentWeek,
  bellSchedule,
  settings,
  previewRequest,
  onSelectCourse,
  onVisibilityChange,
}) => {
  const [now, setNow] = useState(() => new Date());
  const [expanded, setExpanded] = useState(false);
  const [dismissedKeys, setDismissedKeys] = useState<string[]>([]);
  const [previewActiveUntil, setPreviewActiveUntil] = useState<number>(0);
  const [previewCourse, setPreviewCourse] = useState<CourseItem | null>(null);
  const notifiedKeyRef = useRef<string>('');

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  // 安卓走 AlarmManager。Windows 由主进程定时发系统通知，并在程序开着时定期续订。
  useEffect(() => {
    if (!settings.enabled || !settings.enableSystemNotification) {
      if (isDesktopApp()) void clearDesktopScheduledReminders();
      return;
    }
    const run = () => {
      void syncNativeDayReminders(courses, currentWeek, bellSchedule, settings.leadMinutes);
    };
    run();
    if (!isDesktopApp()) return;
    const timer = window.setInterval(run, 30 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [courses, currentWeek, bellSchedule, settings.enabled, settings.enableSystemNotification, settings.leadMinutes]);

  // 响应设置页「立即模拟预览灵动岛提醒」
  useEffect(() => {
    if (!previewRequest) return;
    const fallbackCourse: CourseItem = previewRequest.course ||
      courses[0] || {
        id: 'island-preview',
        name: '高等数学 A(上)',
        teacher: '张明远',
        location: '教三 302',
        dayOfWeek: 1,
        startSection: 1,
        endSection: 2,
        weeks: [1],
        color: '#0B7050',
      };
    setPreviewCourse(fallbackCourse);
    setPreviewActiveUntil(Date.now() + 25_000);
    setDismissedKeys((prev) => prev.filter((k) => k !== `preview-${fallbackCourse.id}`));
    setExpanded(false);

    if (settings.enableSystemNotification) {
      const day = getIsoDayOfWeek(new Date());
      const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes();
      const projected = projectCourseStart(
        fallbackCourse,
        bellSchedule,
        currentWeek,
        day,
        nowMinutes,
      );
      const minutesLeft = projected?.minutesUntilStart ?? 0;
      const startTime = projected?.startTime || '08:00';
      const endTime = projected?.endTime || '';
      const dayOffset = projected?.dayOffset ?? 0;
      const countdownText = formatCompactRemain(minutesLeft);
      triggerSystemIslandNotification({
        id: 8888,
        courseName: fallbackCourse.name,
        location: fallbackCourse.location,
        teacher: fallbackCourse.teacher,
        startTime,
        endTime,
        targetTimestamp: clockOnDay(new Date(), dayOffset, startTime),
        isOngoing: false,
        colorHex: fallbackCourse.color,
        badge: minutesLeft <= settings.leadMinutes ? '即将上课' : '下节课',
        countdownText,
        subtitle: `${fallbackCourse.location} · ${startTime}-${endTime} · ${countdownText}后上课`,
        isPreview: true,
      });
    }
  }, [
    previewRequest,
    courses,
    bellSchedule,
    currentWeek,
    settings.enableSystemNotification,
    settings.leadMinutes,
  ]);

  const activeIsland = useMemo<ActiveIslandState | null>(() => {
    const day = getIsoDayOfWeek(now);
    const nowMinutes = now.getHours() * 60 + now.getMinutes();

    if (previewCourse && Date.now() < previewActiveUntil) {
      const key = `preview-${previewCourse.id}`;
      if (!dismissedKeys.includes(key)) {
        const projected = projectCourseStart(
          previewCourse,
          bellSchedule,
          currentWeek,
          day,
          nowMinutes,
        );
        const countdown = resolveReminderCountdown({
          actualMinutesUntilStart: projected?.minutesUntilStart ?? 0,
          leadMinutes: settings.leadMinutes,
          isPreview: true,
        });
        return {
          course: previewCourse,
          startTime: projected?.startTime || '08:00',
          endTime: projected?.endTime || '',
          isOngoing: false,
          minutesLeft: countdown.minutesRemaining,
          dayOffset: projected?.dayOffset ?? 0,
          progressPercent: 28,
          isPreview: true,
          key,
        };
      }
    }

    if (!settings.enabled) return null;

    const summary = getTodayScheduleStatus(courses, currentWeek, day, bellSchedule, nowMinutes);

    if (summary.ongoingCourse && settings.showOngoingCountdown) {
      const item = summary.ongoingCourse;
      const key = `ongoing-${item.course.id}-${currentWeek}-${day}`;
      if (!dismissedKeys.includes(key)) {
        return {
          course: item.course,
          startTime: item.startTime,
          endTime: item.endTime,
          isOngoing: true,
          minutesLeft: item.minutesLeft || 1,
          dayOffset: 0,
          progressPercent: item.progressPercent || 0,
          isPreview: false,
          key,
        };
      }
    }

    if (summary.nextCourse) {
      const item = summary.nextCourse;
      const countdown = resolveReminderCountdown({
        actualMinutesUntilStart: item.minutesUntilStart ?? 0,
        leadMinutes: settings.leadMinutes,
        isPreview: false,
      });
      if (countdown.showLive) {
        const key = `upcoming-${item.course.id}-${currentWeek}-${day}-${item.dayOffset}`;
        if (!dismissedKeys.includes(key)) {
          const pct = Math.max(
            6,
            Math.min(
              100,
              Math.round(
                ((settings.leadMinutes - countdown.minutesRemaining) /
                  Math.max(1, settings.leadMinutes)) *
                  100,
              ),
            ),
          );
          return {
            course: item.course,
            startTime: item.startTime,
            endTime: item.endTime,
            isOngoing: false,
            minutesLeft: countdown.minutesRemaining,
            dayOffset: item.dayOffset,
            progressPercent: pct,
            isPreview: false,
            key,
          };
        }
      }
    }

    return null;
  }, [
    bellSchedule,
    courses,
    currentWeek,
    dismissedKeys,
    now,
    previewActiveUntil,
    previewCourse,
    settings.enabled,
    settings.leadMinutes,
    settings.showOngoingCountdown,
  ]);

  const isVisible = Boolean(activeIsland);

  useEffect(() => {
    onVisibilityChange?.(isVisible);
  }, [isVisible, onVisibilityChange]);

  // 自动触发真实系统/安卓灵动岛常驻通知（同一节课仅推送一次）
  useEffect(() => {
    if (!activeIsland || activeIsland.isPreview || !settings.enableSystemNotification) return;
    if (notifiedKeyRef.current === activeIsland.key) return;
    notifiedKeyRef.current = activeIsland.key;

    const anchor = activeIsland.isOngoing ? activeIsland.endTime : activeIsland.startTime;
    const targetTimestamp = clockOnDay(now, activeIsland.dayOffset, anchor);
    const countdownText = formatCompactRemain(activeIsland.minutesLeft);

    triggerSystemIslandNotification({
      id: 9001,
      courseName: activeIsland.course.name,
      location: activeIsland.course.location,
      teacher: activeIsland.course.teacher,
      startTime: activeIsland.startTime,
      endTime: activeIsland.endTime,
      targetTimestamp,
      isOngoing: activeIsland.isOngoing,
      colorHex: activeIsland.course.color,
      badge: activeIsland.isOngoing
        ? '正在上课'
        : activeIsland.minutesLeft <= settings.leadMinutes
          ? '即将上课'
          : '下节课',
      countdownText,
      subtitle: `${activeIsland.course.location} · ${activeIsland.startTime}-${activeIsland.endTime} · ${
        activeIsland.isOngoing ? `距下课 ${countdownText}` : `${countdownText}后上课`
      }`,
    });
  }, [activeIsland, now, settings.enableSystemNotification, settings.leadMinutes]);

  if (!activeIsland || !isVisible) return null;

  const handleDismiss = (e: React.MouseEvent) => {
    e.stopPropagation();
    setDismissedKeys((prev) => [...prev, activeIsland.key]);
    setExpanded(false);
    if (activeIsland.isPreview) {
      setPreviewActiveUntil(0);
    }
    clearSystemIslandNotification();
  };

  return (
    <div className="dynamic-island-anchor">
      <div
        className={`dynamic-island ${expanded ? 'expanded' : 'compact'}`}
        role="button"
        tabIndex={0}
        onClick={() => setExpanded((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') setExpanded((v) => !v);
        }}
      >
        {!expanded ? (
          <div className="island-compact-row">
            <span
              className="island-pulse-dot"
              style={{ backgroundColor: activeIsland.course.color }}
            />
            <span className="island-compact-title">{activeIsland.course.name}</span>
            <span className="island-compact-meta">@{activeIsland.course.location}</span>
            <span
              className="island-countdown-pill"
              style={{ color: activeIsland.isOngoing ? '#6EE7B7' : '#FCD34D' }}
            >
              {activeIsland.isOngoing
                ? `下课 ${formatCompactRemain(activeIsland.minutesLeft)}`
                : `${formatCompactRemain(activeIsland.minutesLeft)}后上课`}
            </span>
          </div>
        ) : (
          <div className="island-expanded-body" onClick={(e) => e.stopPropagation()}>
            <div className="island-exp-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <span
                  className="island-pulse-dot"
                  style={{ backgroundColor: activeIsland.course.color }}
                />
                <div style={{ minWidth: 0 }}>
                  <div className="island-exp-badge">
                    <BellRing size={11} />
                    {activeIsland.isPreview
                      ? '课前提醒预览'
                      : activeIsland.isOngoing
                        ? '正在上课'
                        : '即将上课'}
                  </div>
                  <div className="island-exp-title">{activeIsland.course.name}</div>
                </div>
              </div>
              <button
                type="button"
                className="island-icon-btn"
                onClick={() => setExpanded(false)}
                aria-label="收起灵动岛"
              >
                <ChevronDown size={16} style={{ transform: 'rotate(180deg)' }} />
              </button>
            </div>

            <div className="island-exp-meta">
              <span>
                <MapPin size={12} /> {activeIsland.course.location}
              </span>
              <span>
                <User size={12} /> {activeIsland.course.teacher}
              </span>
              <span>
                <Clock size={12} /> {activeIsland.startTime}-{activeIsland.endTime}
              </span>
            </div>

            <div className="island-progress-row">
              <div className="island-progress-track">
                <div
                  className="island-progress-fill"
                  style={{
                    width: `${activeIsland.progressPercent}%`,
                    backgroundColor: activeIsland.course.color,
                  }}
                />
              </div>
              <span className="island-exp-timer">
                {activeIsland.isOngoing
                  ? `距下课 ${formatCompactRemain(activeIsland.minutesLeft)}`
                  : `距上课 ${formatCompactRemain(activeIsland.minutesLeft)}`}
              </span>
            </div>

            <div className="island-exp-actions">
              <button
                type="button"
                className="island-action-btn primary"
                onClick={() => {
                  setExpanded(false);
                  onSelectCourse(activeIsland.course);
                }}
              >
                查看课程详情
              </button>
              <button type="button" className="island-action-btn" onClick={handleDismiss}>
                <X size={13} /> 本节不再提醒
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
