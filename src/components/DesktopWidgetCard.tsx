import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Clock, MapPin, Sparkles } from 'lucide-react';
import { WIDGET_SKIN_PRESETS } from '../constants/hubuPresets';
import type { BellPeriod, CourseItem, WidgetSettings } from '../types/schedule';
import { formatDurationText, getTodayScheduleStatus } from '../utils/todayEngine';
import { getIsoDayOfWeek } from '../utils/weekParser';
import { getWakeUpCardPalette } from './WeekGridView';

interface DesktopWidgetCardProps {
  courses: CourseItem[];
  currentWeek: number;
  bellSchedule: BellPeriod[];
  widget: WidgetSettings;
  showWeekend?: boolean;
  leadMinutes?: number;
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
  'wakeup-macaron': '#6EE7B7',
  'sakura-blossom': '#FBCFE8',
};

const DARK_TEXT_ACCENTS: Record<string, string> = {
  'obsidian-glass': '#047857',
  'qinyuan-emerald': '#065F46',
  'morning-porcelain': '#0B7050',
  'shahu-azure': '#1D4ED8',
  'sunset-amber': '#B45309',
  'wakeup-macaron': '#0B7050',
  'sakura-blossom': '#BE185D',
};

function selectWidgetRows<T extends { status: string }>(items: T[], maxRows: number): T[] {
  if (items.length <= maxRows) return items;
  let skip = 0;
  const excess = items.length - maxRows;
  while (skip < excess && skip < items.length && items[skip].status === 'finished') {
    skip += 1;
  }
  return items.slice(skip, skip + maxRows);
}

export const DesktopWidgetCard: React.FC<DesktopWidgetCardProps> = ({
  courses,
  currentWeek,
  bellSchedule,
  widget,
  showWeekend = false,
  leadMinutes = 15,
  standalone = false,
  onSelectCourse,
  onExitStandalone,
}) => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!standalone) return undefined;
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, [standalone]);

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

  const safeLead = Math.max(1, leadMinutes);
  const activeList = summary.todayCourses;
  const todayUpcoming = summary.nextCourse?.dayOffset === 0 ? summary.nextCourse : null;
  const spotlight = summary.ongoingCourse || todayUpcoming || null;
  const todayCompleted = summary.todayCourses.length > 0 && summary.remainingCount === 0;

  const weekCourses = useMemo(() => {
    const active = courses.filter((c) => c.weeks.includes(currentWeek));
    const occupied = new Set<string>();
    const deduped: CourseItem[] = [];
    for (const c of active) {
      let clash = false;
      for (let s = c.startSection; s <= c.endSection; s += 1) {
        if (occupied.has(`${c.dayOfWeek}-${s}`)) {
          clash = true;
          break;
        }
      }
      if (clash) continue;
      for (let s = c.startSection; s <= c.endSection; s += 1) {
        occupied.add(`${c.dayOfWeek}-${s}`);
      }
      deduped.push(c);
    }
    return deduped;
  }, [courses, currentWeek]);

  const showWeekCols = showWeekend || weekCourses.some((c) => c.dayOfWeek >= 6) ? 7 : 5;
  const weekMaxSections = Math.min(
    11,
    Math.max(10, ...weekCourses.map((c) => c.endSection), bellSchedule.length || 10),
  );

  const dateStr = `${now.getMonth() + 1}/${now.getDate()} ${WEEKDAY_NAMES[day - 1]}`;
  const statusPillText =
    summary.todayCourses.length === 0
      ? '今日无课'
      : summary.remainingCount === 0
        ? '今日已修完'
        : `待上 ${summary.remainingCount} 节`;

  const renderRows = (list: typeof activeList, maxRows: number) =>
    selectWidgetRows(list, maxRows).map((item) => (
      <div
        key={`w-${item.course.id}`}
        className={`widget-course-row ${
          item.status === 'finished' ? 'is-finished' : ''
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
            <MapPin size={11} /> {item.course.location}
            {item.course.teacher && item.course.teacher !== '待定'
              ? ` · ${item.course.teacher}`
              : ''}
            {` · 第${item.course.startSection}-${item.course.endSection}节`}
          </div>
        </div>
        <span
          className="widget-row-badge"
          style={{
            color:
              item.status === 'ongoing'
                ? effectiveAccent
                : (item.minutesUntilStart ?? 9999) <= safeLead
                  ? effectiveAccent
                  : undefined,
          }}
        >
          {item.status === 'ongoing'
            ? '上课中'
            : item.status === 'finished'
              ? '已结束'
              : (item.minutesUntilStart ?? 9999) <= safeLead
                ? `${formatDurationText(item.minutesUntilStart || 0)}后`
                : '待上'}
        </span>
      </div>
    ));

  const bgPosX = Math.max(0, Math.min(100, widget.customBgPosX ?? 50));
  const bgPosY = Math.max(0, Math.min(100, widget.customBgPosY ?? 50));
  const bgZoom = Math.max(1, Math.min(2.5, widget.customBgZoom ?? 1));

  return (
    <div
      className={`desktop-widget-card ${widget.size} ${isLightText ? 'is-light-text' : 'is-dark-text'} ${
        standalone ? 'standalone' : ''
      }`}
      style={{
        background: widget.customBgImage ? '#0b1220' : skin.backgroundCss,
      }}
    >
      {widget.customBgImage && (
        <div
          className="widget-custom-bg-layer"
          style={{
            backgroundImage: `url(${widget.customBgImage})`,
            backgroundPosition: `${bgPosX}% ${bgPosY}%`,
            transform: `scale(${bgZoom})`,
            transformOrigin: `${bgPosX}% ${bgPosY}%`,
          }}
        />
      )}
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
              <Calendar size={11} />{' '}
              {widget.size === 'week'
                ? `第${currentWeek}周 · 本周课表`
                : `第${currentWeek}周 · ${dateStr}`}
            </span>
          </div>
          {standalone && onExitStandalone ? (
            <button type="button" className="widget-exit-btn" onClick={onExitStandalone}>
              返回完整课表
            </button>
          ) : (
            <span className="widget-size-tag">
              {widget.size === 'week' ? WEEKDAY_NAMES[day - 1] : statusPillText}
            </span>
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
                    : (spotlight.minutesUntilStart ?? 9999) <= safeLead
                      ? `即将上课 · ${formatDurationText(spotlight.minutesUntilStart || 0)}后 · ${spotlight.startTime}`
                      : `今日下一节 · ${spotlight.startTime}`}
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
                <span>{todayCompleted ? '今日课程已全部修完 · 好好休息' : '今日暂无排课 · 享受轻松时光'}</span>
              </div>
            )}
          </div>
        ) : widget.size === 'week' ? (
          weekCourses.length === 0 ? (
            <div className="widget-empty-box">
              <Sparkles size={16} />
              <span>本周暂无排课</span>
            </div>
          ) : (
            <div
              className="widget-week-preview"
              style={{ '--wk-cols': showWeekCols } as React.CSSProperties}
            >
              <div className="widget-week-head-row">
                <span />
                {Array.from({ length: showWeekCols }, (_, idx) => {
                  const dNum = idx + 1;
                  const isTodayCol = dNum === day;
                  return (
                    <span
                      key={`wh-${dNum}`}
                      className="widget-week-day-pill"
                      style={
                        isTodayCol
                          ? {
                              background: 'rgba(16, 185, 129, 0.2)',
                              color: effectiveAccent,
                            }
                          : { opacity: 0.72 }
                      }
                    >
                      周{['一', '二', '三', '四', '五', '六', '日'][idx]}
                    </span>
                  );
                })}
              </div>
              <div
                className="widget-week-grid-body"
                style={{ gridTemplateRows: `repeat(${weekMaxSections}, 24px)` }}
              >
                {Array.from({ length: weekMaxSections }, (_, sIdx) => (
                  <span
                    key={`ws-${sIdx + 1}`}
                    className="widget-week-sec"
                    style={{ gridColumn: 1, gridRow: sIdx + 1 }}
                  >
                    {sIdx + 1}
                  </span>
                ))}
                {weekCourses
                  .filter((c) => c.dayOfWeek <= showWeekCols)
                  .map((c) => {
                    const palette = getWakeUpCardPalette(c.color, isLightText);
                    return (
                      <div
                        key={`wc-${c.id}`}
                        className="widget-week-cell"
                        style={{
                          gridColumn: c.dayOfWeek + 1,
                          gridRow: `${c.startSection} / ${Math.min(weekMaxSections, c.endSection) + 1}`,
                          background: palette.background,
                          borderColor: palette.borderColor,
                          color: palette.color,
                        }}
                        onClick={() => onSelectCourse?.(c)}
                      >
                        <div className="widget-week-cell-name">{c.name}</div>
                        <div className="widget-week-cell-loc">@{c.location}</div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )
        ) : widget.size === 'large' ? (
          <div className="widget-medium-list">
            {spotlight && (
              <div
                className="widget-hero-box"
                onClick={() => onSelectCourse?.(spotlight.course)}
              >
                <div className="widget-compact-status" style={{ color: effectiveAccent }}>
                  <Clock size={12} />
                  {spotlight.status === 'ongoing'
                    ? `上课中 · 距下课 ${formatDurationText(spotlight.minutesLeft || 0)}`
                    : (spotlight.minutesUntilStart ?? 9999) <= safeLead
                      ? `即将上课 · ${formatDurationText(spotlight.minutesUntilStart || 0)}后 · ${spotlight.startTime}`
                      : `今日下一节 · ${spotlight.startTime}`}
                </div>
                <div className="widget-hero-title">{spotlight.course.name}</div>
                <div className="widget-row-loc">
                  <MapPin size={11} /> {spotlight.course.location} · {spotlight.startTime}-
                  {spotlight.endTime} · 第{spotlight.course.startSection}-
                  {spotlight.course.endSection}节
                </div>
              </div>
            )}
            {activeList.length === 0 ? (
              <div className="widget-empty-box">
                <Sparkles size={16} />
                <span>今日暂无排课 · 享受轻松时光</span>
              </div>
            ) : (
              renderRows(activeList, 7)
            )}
          </div>
        ) : (
          <div className="widget-medium-list">
            {activeList.length === 0 ? (
              <div className="widget-empty-box">
                <Sparkles size={16} />
                <span>今日暂无排课 · 享受轻松时光</span>
              </div>
            ) : (
              renderRows(activeList, 4)
            )}
          </div>
        )}
      </div>
    </div>
  );
};
