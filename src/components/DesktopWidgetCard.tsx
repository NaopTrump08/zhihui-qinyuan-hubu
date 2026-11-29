import React, { useMemo } from 'react';
import { Calendar, Clock, MapPin, Sparkles } from 'lucide-react';
import { WIDGET_SKIN_PRESETS } from '../constants/hubuPresets';
import type { BellPeriod, CourseItem, WidgetSettings } from '../types/schedule';
import { formatDurationText, getTodayScheduleStatus } from '../utils/todayEngine';
import { getIsoDayOfWeek } from '../utils/weekParser';

interface DesktopWidgetCardProps {
  courses: CourseItem[];
  currentWeek: number;
  bellSchedule: BellPeriod[];
  widget: WidgetSettings;
  standalone?: boolean;
  onSelectCourse?: (course: CourseItem) => void;
  onExitStandalone?: () => void;
}

const WEEKDAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

const LIGHT_TEXT_ACCENTS: Record<string, string> = {
  'obsidian-glass': '#34D399',
  'qinyuan-emerald': '#A7F3D0',
  'morning-porcelain': '#6EE7B7',
  'shahu-azure': '#BAE6FD',
  'sunset-amber': '#FDE68A',
};

const DARK_TEXT_ACCENTS: Record<string, string> = {
  'obsidian-glass': '#047857',
  'qinyuan-emerald': '#065F46',
  'morning-porcelain': '#0B7050',
  'shahu-azure': '#1D4ED8',
  'sunset-amber': '#B45309',
};

export const DesktopWidgetCard: React.FC<DesktopWidgetCardProps> = ({
  courses,
  currentWeek,
  bellSchedule,
  widget,
  standalone = false,
  onSelectCourse,
  onExitStandalone,
}) => {
  const now = new Date();
  const day = getIsoDayOfWeek(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const summary = useMemo(
    () => getTodayScheduleStatus(courses, currentWeek, day, bellSchedule, nowMinutes),
    [bellSchedule, courses, currentWeek, day, nowMinutes],
  );

  const skin = useMemo(
    () => WIDGET_SKIN_PRESETS.find((s) => s.id === widget.skinId) || WIDGET_SKIN_PRESETS[0],
    [widget.skinId],
  );

  const bgIsDark = widget.customBgImage
    ? (widget.customBgIsDark ?? true)
    : skin.defaultText === 'light';

  const isLightText =
    widget.textTheme === 'light' ||
    (widget.textTheme === 'auto' && bgIsDark);

  const effectiveAccent = isLightText
    ? LIGHT_TEXT_ACCENTS[skin.id] || '#34D399'
    : DARK_TEXT_ACCENTS[skin.id] || '#047857';

  const scrimBackground = (() => {
    if (widget.customBgImage) {
      if (isLightText) {
        const op = Math.max(
          widget.overlayOpacity,
          widget.textTheme === 'light' && !bgIsDark ? 0.58 : 0.25,
        );
        return `rgba(6, 13, 26, ${op})`;
      }
      const op = Math.max(widget.overlayOpacity, bgIsDark ? 0.78 : 0.35);
      return `rgba(248, 250, 252, ${op})`;
    }
    if (isLightText !== bgIsDark) {
      return isLightText
        ? 'linear-gradient(145deg, rgba(8, 15, 30, 0.78) 0%, rgba(15, 23, 42, 0.7) 100%)'
        : 'linear-gradient(145deg, rgba(255, 255, 255, 0.85) 0%, rgba(244, 248, 252, 0.78) 100%)';
    }
    return undefined;
  })();

  const isTomorrowMode =
    summary.todayCourses.length === 0 && summary.tomorrowCourses.length > 0;
  const activeList = isTomorrowMode ? summary.tomorrowCourses : summary.todayCourses;
  const spotlight = summary.ongoingCourse || summary.nextCourse || activeList[0] || null;

  const dateStr = `${now.getMonth() + 1}/${now.getDate()} ${WEEKDAY_NAMES[day - 1]}`;
  const statusPillText = isTomorrowMode
    ? `明日 ${summary.tomorrowCourses.length} 节`
    : summary.todayCourses.length === 0
      ? '今日无课'
      : summary.remainingCount === 0
        ? '今日已修完'
        : `待上 ${summary.remainingCount} 节`;

  return (
    <div
      className={`desktop-widget-card ${widget.size} ${isLightText ? 'is-light-text' : 'is-dark-text'} ${
        standalone ? 'standalone' : ''
      }`}
      style={{
        background: widget.customBgImage
          ? `url(${widget.customBgImage}) center / cover no-repeat`
          : skin.backgroundCss,
      }}
    >
      {scrimBackground && (
        <div
          className="widget-bg-scrim"
          style={{
            background: scrimBackground,
          }}
        />
      )}

      <div className="widget-inner">
        <div className="widget-top-bar">
          <div className="widget-title-group">
            <span className="widget-dot" style={{ backgroundColor: effectiveAccent }} />
            <span className="widget-date-pill">
              <Calendar size={11} /> 第{currentWeek}周 · {dateStr}
            </span>
          </div>
          {standalone && onExitStandalone ? (
            <button type="button" className="widget-exit-btn" onClick={onExitStandalone}>
              返回完整课表
            </button>
          ) : (
            <span className="widget-size-tag">{statusPillText}</span>
          )}
        </div>

        {widget.size === 'compact' ? (
          <div
            className="widget-compact-body"
            onClick={() => spotlight && onSelectCourse?.(spotlight.course)}
          >
            {spotlight ? (
              <>
                <div className="widget-compact-status" style={{ color: effectiveAccent }}>
                  <Clock size={12} />
                  {spotlight.status === 'ongoing'
                    ? `上课中 · 距下课 ${formatDurationText(spotlight.minutesLeft || 0)}`
                    : isTomorrowMode
                      ? `明日 ${spotlight.startTime}-${spotlight.endTime}`
                      : spotlight.status === 'finished'
                        ? `已结束 · ${spotlight.startTime}-${spotlight.endTime}`
                        : `${formatDurationText(spotlight.minutesUntilStart || 0)}后 · ${spotlight.startTime}`}
                </div>
                <div className="widget-compact-course">{spotlight.course.name}</div>
                <div className="widget-compact-loc">
                  <MapPin size={12} /> {spotlight.course.location} · 第
                  {spotlight.course.startSection}-{spotlight.course.endSection}节
                </div>
              </>
            ) : (
              <div className="widget-empty-box">
                <Sparkles size={16} />
                <span>今日与明日暂无排课</span>
              </div>
            )}
          </div>
        ) : (
          <div className="widget-medium-list">
            {activeList.length === 0 ? (
              <div className="widget-empty-box">
                <Sparkles size={16} />
                <span>今日与明日暂无排课</span>
              </div>
            ) : (
              activeList.slice(0, 4).map((item) => (
                <div
                  key={`w-${item.course.id}`}
                  className={`widget-course-row ${
                    item.status === 'finished' && !isTomorrowMode ? 'is-finished' : ''
                  }`}
                  onClick={() => onSelectCourse?.(item.course)}
                >
                  <span
                    className="widget-row-accent"
                    style={{ backgroundColor: item.course.color }}
                  />
                  <div className="widget-row-time">
                    <span>{item.startTime}</span>
                    <span className="widget-row-end">{item.endTime}</span>
                  </div>
                  <div className="widget-row-main">
                    <div className="widget-row-name">{item.course.name}</div>
                    <div className="widget-row-loc">
                      <MapPin size={11} /> {item.course.location} · 第
                      {item.course.startSection}-{item.course.endSection}节
                    </div>
                  </div>
                  <span
                    className="widget-row-badge"
                    style={{
                      color:
                        item.status === 'ongoing'
                          ? isLightText
                            ? '#34D399'
                            : '#047857'
                          : isTomorrowMode
                            ? effectiveAccent
                            : undefined,
                    }}
                  >
                    {isTomorrowMode
                      ? '明日'
                      : item.status === 'ongoing'
                        ? '上课中'
                        : item.status === 'finished'
                          ? '已结束'
                          : `${formatDurationText(item.minutesUntilStart || 0)}`}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};
