import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BellRing, ChevronDown, Clock, MapPin, User, X } from 'lucide-react';
import {
  clearSystemIslandNotification,
  isAndroidNative,
  syncNativeDayReminders,
  syncNativeIslandDaemon,
  triggerNativeIslandPreview,
  triggerSystemIslandNotification,
} from '../native/islandBridge';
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
  semesterStartMonday: string;
  maxWeeks: number;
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
  semesterStartMonday,
  maxWeeks,
  bellSchedule,
  settings,
  previewRequest,
  onSelectCourse,
  onVisibilityChange,
}) => {
  const nativeAndroid = isAndroidNative();
  const [now, setNow] = useState(() => new Date());
  const [expanded, setExpanded] = useState(false);
  const [dismissedKeys, setDismissedKeys] = useState<string[]>([]);
  const [previewActiveUntil, setPreviewActiveUntil] = useState<number>(0);
  const [previewCourse, setPreviewCourse] = useState<CourseItem | null>(null);
  const notifiedKeyRef = useRef<string>('');

  useEffect(() => {
    if (nativeAndroid) return;
    const timer = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, [nativeAndroid]);

  // 安卓原生：将完整课表与设置同步至系统后台守护进程，彻底脱离 WebView 独立常驻
  useEffect(() => {
    if (!nativeAndroid) return;
    const enabled = Boolean(settings.enabled && settings.enableSystemNotification);
    syncNativeIslandDaemon({
      enabled,
      leadMinutes: settings.leadMinutes,
      showOngoingCountdown: settings.showOngoingCountdown,
      alwaysShowTodayBar: settings.alwaysShowTodayBar ?? true,
      islandMode: settings.islandMode || 'system-hybrid',
      semesterStartMonday,
      maxWeeks,
      currentWeek,
      bellSchedule,
      courses,
    });
  }, [
    nativeAndroid,
    courses,
    bellSchedule,
    semesterStartMonday,
    maxWeeks,
    currentWeek,
    settings.enabled,
    settings.enableSystemNotification,
    settings.leadMinutes,
    settings.showOngoingCountdown,
    settings.alwaysShowTodayBar,
    settings.islandMode,
  ]);

  // 非安卓原生（iOS / 鸿蒙）：同步当日定时提醒
  useEffect(() => {
    if (nativeAndroid || !settings.enabled || !settings.enableSystemNotification) return;
    syncNativeDayReminders(courses, currentWeek, bellSchedule, settings.leadMinutes);
  }, [nativeAndroid, courses, currentWeek, bellSchedule, settings.enabled, settings.enableSystemNotification, settings.leadMinutes]);

  // 响应设置页「立即测试系统灵动岛」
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

    const baseDate = new Date();
    const day = getIsoDayOfWeek(baseDate);
    const nowMinutes = baseDate.getHours() * 60 + baseDate.getMinutes();
    const projected = projectCourseStart(
      fallbackCourse,
      bellSchedule,
      currentWeek,
      day,
      nowMinutes,
    );
    const startTime = projected?.startTime || '08:00';
    const endTime = projected?.endTime || '09:40';
    const dayOffset = projected?.dayOffset ?? 0;
    const targetTimestamp = clockOnDay(baseDate, dayOffset, startTime);

    if (nativeAndroid) {
      triggerNativeIslandPreview({
        courseName: fallbackCourse.name,
        location: fallbackCourse.location,
        teacher: fallbackCourse.teacher,
        startSection: fallbackCourse.startSection,
        endSection: fallbackCourse.endSection,
        startTime,
        endTime,
        targetTimestamp,
        durationSeconds: 180,
      });
      return;
    }

    setPreviewCourse(fallbackCourse);
    setPreviewActiveUntil(Date.now() + 25_000);
    setDismissedKeys((prev) => prev.filter((k) => k !== `preview-${fallbackCourse.id}`));
    setExpanded(false);

    if (settings.enableSystemNotification) {
      const minutesLeft = projected?.minutesUntilStart ?? 0;
      const countdownText = formatCompactRemain(minutesLeft);
      triggerSystemIslandNotification({
        id: 8888,
        courseName: fallbackCourse.name,
        location: fallbackCourse.location,
        teacher: fallbackCourse.teacher,
        startTime,
        endTime,
        targetTimestamp,
        isOngoing: false,
        colorHex: fallbackCourse.color,
        badge: minutesLeft <= settings.leadMinutes ? '即将上课' : '下节课',
        countdownText,
        subtitle: `${fallbackCourse.location} · ${startTime}-${endTime} · ${countdownText}后上课`,
      });
    }
  }, [
    nativeAndroid,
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

  const isVisible = !nativeAndroid && Boolean(activeIsland);

  useEffect(() => {
    onVisibilityChange?.(isVisible);
  }, [isVisible, onVisibilityChange]);

  // 非安卓端联动系统通知（安卓端完全由 SystemIslandService 原生后台状态机托管）
  useEffect(() => {
    if (nativeAndroid || !activeIsland || activeIsland.isPreview || !settings.enableSystemNotification) return;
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
  }, [nativeAndroid, activeIsland, now, settings.enableSystemNotification, settings.leadMinutes]);

  if (nativeAndroid || !activeIsland || !isVisible) return null;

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
