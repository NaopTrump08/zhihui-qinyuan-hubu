import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Plus,
  RotateCcw,
  Upload,
} from 'lucide-react';
import type { BellPeriod, CourseItem, DayOfWeek } from '../types/schedule';
import { getIsoDayOfWeek, getWeekDates } from '../utils/weekParser';

interface WeekGridViewProps {
  courses: CourseItem[];
  selectedWeek: number;
  currentWeek: number;
  maxWeeks: number;
  semesterStartMonday: string;
  showNonCurrentWeek: boolean;
  showWeekend: boolean;
  bellSchedule: BellPeriod[];
  islandVisible?: boolean;
  isDarkSurface?: boolean;
  onChangeWeek: (week: number) => void;
  onToggleNonCurrent: () => void;
  onToggleWeekend: () => void;
  onBoundaryNotify?: (msg: string) => void;
  onSelectCourse: (course: CourseItem, slotCourses: CourseItem[]) => void;
  onCreateAtSlot: (dayOfWeek: DayOfWeek, startSection: number) => void;
  onEditBellSchedule?: () => void;
  onOpenImport?: () => void;
  onOpenWallpaper?: () => void;
  onMoveCourse: (
    course: CourseItem,
    targetDay: DayOfWeek,
    targetStartSection: number,
    targetEndSection: number,
  ) => void;
}

interface PendingPress {
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  grabOffsetX: number;
  grabOffsetY: number;
  cardWidth: number;
  cardHeight: number;
  course: CourseItem;
}

interface DragState {
  course: CourseItem;
  pointerX: number;
  pointerY: number;
  grabOffsetX: number;
  grabOffsetY: number;
  cardWidth: number;
  cardHeight: number;
  slotSpan: number;
  targetDay: DayOfWeek;
  targetStartSection: number;
  targetEndSection: number;
}

const DAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'];
const LONG_PRESS_MS = 220;
const MOUSE_DRAG_START_PX = 5;
const TOUCH_CANCEL_PX = 10;

const EMPTY_LOCATIONS = new Set(['', '待定', '见教务通知', '见微门户']);

function parseHexRgb(hex: string): [number, number, number] {
  const clean = (hex || '').replace('#', '').trim();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return [11, 112, 80];
}

function mixRgb(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
  weightSecond: number,
): string {
  const w1 = 1 - weightSecond;
  return `rgb(${Math.round(r1 * w1 + r2 * weightSecond)}, ${Math.round(
    g1 * w1 + g2 * weightSecond,
  )}, ${Math.round(b1 * w1 + b2 * weightSecond)})`;
}

export function getWakeUpCardPalette(hexColor: string, isDark: boolean) {
  const [r, g, b] = parseHexRgb(hexColor);
  if (isDark) {
    return {
      background: mixRgb(r, g, b, 11, 19, 36, 0.52),
      borderColor: mixRgb(r, g, b, 255, 255, 255, 0.25),
      color: '#F8FAFC',
      badgeBg: 'rgba(255, 255, 255, 0.22)',
    };
  }
  return {
    background: mixRgb(r, g, b, 255, 255, 255, 0.62),
    borderColor: mixRgb(r, g, b, 255, 255, 255, 0.18),
    color: mixRgb(r, g, b, 15, 23, 42, 0.8),
    badgeBg: mixRgb(r, g, b, 255, 255, 255, 0.12),
  };
}

function scoreSlotCourse(course: CourseItem, selectedWeek: number): number {
  let score = course.weeks.includes(selectedWeek) ? 1000 : 0;
  const loc = (course.location || '').trim();
  const teacher = (course.teacher || '').trim();
  if (!EMPTY_LOCATIONS.has(loc)) score += 100;
  if (teacher && teacher !== '待定') score += 50;
  score += Math.max(0, course.endSection - course.startSection);
  return score;
}

function selectVisibleSlotCards(dayCourses: CourseItem[], selectedWeek: number): CourseItem[] {
  const ranked = [...dayCourses].sort(
    (a, b) => scoreSlotCourse(b, selectedWeek) - scoreSlotCourse(a, selectedWeek),
  );
  const picked: CourseItem[] = [];
  for (const candidate of ranked) {
    const overlapsPicked = picked.some(
      (p) => p.startSection <= candidate.endSection && p.endSection >= candidate.startSection,
    );
    if (!overlapsPicked) {
      picked.push(candidate);
    }
  }
  return picked.sort((a, b) => a.startSection - b.startSection);
}

function getResponsiveAxisWidth(): number {
  if (typeof window === 'undefined') return 32;
  if (window.innerWidth >= 640) return 48;
  if (window.innerWidth < 420) return 28;
  return 32;
}

export const WeekGridView: React.FC<WeekGridViewProps> = ({
  courses,
  selectedWeek,
  currentWeek,
  maxWeeks,
  semesterStartMonday,
  showNonCurrentWeek,
  showWeekend,
  bellSchedule,
  islandVisible = false,
  isDarkSurface = false,
  onChangeWeek,
  onToggleNonCurrent,
  onToggleWeekend,
  onBoundaryNotify,
  onSelectCourse,
  onCreateAtSlot,
  onEditBellSchedule,
  onOpenImport,
  onOpenWallpaper,
  onMoveCourse,
}) => {
  const daysCount = showWeekend ? 7 : 5;
  const weekDates = useMemo(
    () => getWeekDates(semesterStartMonday, selectedWeek),
    [semesterStartMonday, selectedWeek],
  );
  const today = new Date();
  const todayIsoDay = getIsoDayOfWeek(today);

  const visibleDays = Array.from({ length: daysCount }, (_, i) => (i + 1) as DayOfWeek);

  const hasWeekendCourseThisWeek = useMemo(
    () => courses.some((c) => c.dayOfWeek >= 6 && c.weeks.includes(selectedWeek)),
    [courses, selectedWeek],
  );

  const timetableWrapperRef = useRef<HTMLDivElement>(null);
  const timetableBodyRef = useRef<HTMLDivElement>(null);
  const floatingLensRef = useRef<HTMLDivElement>(null);
  const pressTimerRef = useRef<number | null>(null);
  const pendingRef = useRef<PendingPress | null>(null);
  const justDraggedRef = useRef(false);
  const prevWeekRef = useRef<number>(selectedWeek);
  const [weekSlideDir, setWeekSlideDir] = useState<'next' | 'prev' | 'none'>('none');

  const swipeRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    axis: 'undecided' | 'x' | 'y';
    lastDx: number;
  } | null>(null);

  useEffect(() => {
    if (selectedWeek === prevWeekRef.current) return;
    setWeekSlideDir(selectedWeek > prevWeekRef.current ? 'next' : 'prev');
    prevWeekRef.current = selectedWeek;
    const t = window.setTimeout(() => setWeekSlideDir('none'), 240);
    return () => window.clearTimeout(t);
  }, [selectedWeek]);

  const resetSwipeTransform = useCallback((animated: boolean) => {
    const el = timetableWrapperRef.current;
    if (!el) return;
    el.style.transition = animated ? 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)' : '';
    el.style.transform = '';
    if (animated) {
      window.setTimeout(() => {
        if (timetableWrapperRef.current) {
          timetableWrapperRef.current.style.transition = '';
        }
      }, 190);
    }
  }, []);

  const handleWeekTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1 || dragStateRef.current) {
      swipeRef.current = null;
      return;
    }
    const touch = e.touches[0];
    // 避让 Android 全面屏左右边缘侧滑返回系统手势（左右 26px 边缘区）
    if (touch.clientX < 26 || touch.clientX > window.innerWidth - 26) {
      swipeRef.current = null;
      return;
    }
    if (timetableWrapperRef.current) {
      timetableWrapperRef.current.style.transition = '';
    }
    swipeRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      axis: 'undecided',
      lastDx: 0,
    };
  };

  const handleWeekTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const sw = swipeRef.current;
    if (!sw) return;
    if (dragStateRef.current || e.touches.length !== 1) {
      swipeRef.current = null;
      resetSwipeTransform(false);
      return;
    }
    const touch = e.touches[0];
    const dx = touch.clientX - sw.startX;
    const dy = touch.clientY - sw.startY;

    if (sw.axis === 'undecided') {
      if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
      sw.axis = Math.abs(dx) > Math.abs(dy) * 1.3 ? 'x' : 'y';
    }
    if (sw.axis !== 'x') return;

    sw.lastDx = dx;
    const atBoundary = (dx > 0 && selectedWeek <= 1) || (dx < 0 && selectedWeek >= maxWeeks);
    const damped = Math.max(-88, Math.min(88, dx * (atBoundary ? 0.2 : 0.52)));
    if (timetableWrapperRef.current) {
      timetableWrapperRef.current.style.transform = `translate3d(${damped.toFixed(1)}px, 0, 0)`;
    }
  };

  const handleWeekTouchEnd = () => {
    const sw = swipeRef.current;
    swipeRef.current = null;
    if (!sw || sw.axis !== 'x') {
      resetSwipeTransform(false);
      return;
    }
    const dx = sw.lastDx;
    const elapsed = Math.max(1, Date.now() - sw.startTime);
    const velocity = Math.abs(dx) / elapsed;
    const shouldSwitch = Math.abs(dx) >= 52 || (Math.abs(dx) >= 30 && velocity >= 0.45);

    if (!shouldSwitch) {
      resetSwipeTransform(true);
      return;
    }

    if (dx < 0) {
      if (selectedWeek < maxWeeks) {
        resetSwipeTransform(false);
        onChangeWeek(selectedWeek + 1);
      } else {
        resetSwipeTransform(true);
        onBoundaryNotify?.(`已是第 ${maxWeeks} 周（本学期最后一周）`);
      }
    } else if (selectedWeek > 1) {
      resetSwipeTransform(false);
      onChangeWeek(selectedWeek - 1);
    } else {
      resetSwipeTransform(true);
      onBoundaryNotify?.('已是第 1 周');
    }
  };

  const [timeAxisWidth, setTimeAxisWidth] = useState<number>(() => getResponsiveAxisWidth());
  const timeAxisWidthRef = useRef<number>(timeAxisWidth);
  timeAxisWidthRef.current = timeAxisWidth;
  const gridTemplateColumns = `${timeAxisWidth}px repeat(${daysCount}, minmax(0, 1fr))`;

  const [slotHeight, setSlotHeight] = useState<number>(52);
  const slotHeightRef = useRef<number>(52);
  slotHeightRef.current = slotHeight;

  const [dragState, setDragState] = useState<DragState | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  dragStateRef.current = dragState;

  const daysCountRef = useRef(daysCount);
  daysCountRef.current = daysCount;
  const onMoveCourseRef = useRef(onMoveCourse);
  onMoveCourseRef.current = onMoveCourse;

  // 动态自适应节次行高与时间轴宽度：适配超窄手机、标准手机、平板与桌面宽屏
  const updateSlotHeight = useCallback(() => {
    const nextAxisWidth = getResponsiveAxisWidth();
    timeAxisWidthRef.current = nextAxisWidth;
    setTimeAxisWidth(nextAxisWidth);

    const bodyEl = timetableBodyRef.current;
    if (!bodyEl) return;
    const rect = bodyEl.getBoundingClientRect();
    const bodyTopInDoc = rect.top + window.scrollY;
    const bottomReserved = window.innerWidth >= 640 ? 92 : 76;
    const avail = window.innerHeight - bottomReserved - bodyTopInDoc;
    const periodsCount = Math.max(1, bellSchedule.length);
    const nextHeight = Math.max(68, Math.min(96, Math.floor(avail / periodsCount)));
    setSlotHeight(nextHeight);
  }, [bellSchedule.length]);

  useLayoutEffect(() => {
    updateSlotHeight();
    window.addEventListener('resize', updateSlotHeight);
    return () => window.removeEventListener('resize', updateSlotHeight);
  }, [updateSlotHeight, selectedWeek, showWeekend, islandVisible]);

  const coursesByDay = useMemo(() => {
    const map = new Map<DayOfWeek, CourseItem[]>();
    visibleDays.forEach((d) => map.set(d, []));
    for (const c of courses) {
      if (c.dayOfWeek > daysCount) continue;
      const inCurrent = c.weeks.includes(selectedWeek);
      if (!inCurrent && !showNonCurrentWeek) continue;
      map.get(c.dayOfWeek)?.push(c);
    }
    return map;
  }, [courses, daysCount, selectedWeek, showNonCurrentWeek]);

  const clearPendingPress = useCallback(() => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
    pendingRef.current = null;
  }, []);

  const computeTargetSlot = useCallback(
    (
      clientX: number,
      clientY: number,
      grabOffsetX: number,
      grabOffsetY: number,
      cardWidth: number,
      course: CourseItem,
    ): { targetDay: DayOfWeek; targetStartSection: number; targetEndSection: number; slotSpan: number } => {
      const slotSpan = Math.max(1, course.endSection - course.startSection + 1);
      const bodyEl = timetableBodyRef.current;
      if (!bodyEl) {
        return {
          targetDay: course.dayOfWeek,
          targetStartSection: course.startSection,
          targetEndSection: course.endSection,
          slotSpan,
        };
      }

      const count = daysCountRef.current;
      const currentSlotH = slotHeightRef.current;
      const axisWidth = timeAxisWidthRef.current;
      const rect = bodyEl.getBoundingClientRect();
      const cardCenterX = clientX - grabOffsetX + cardWidth / 2;
      const relX = Math.max(0, cardCenterX - rect.left - axisWidth);
      const colWidth = Math.max(1, (rect.width - axisWidth) / count);
      const dayIndex = Math.max(0, Math.min(count - 1, Math.floor(relX / colWidth)));
      const targetDay = (dayIndex + 1) as DayOfWeek;

      const cardTopY = clientY - grabOffsetY;
      const rawSection = Math.round((cardTopY - rect.top - 2) / currentSlotH) + 1;
      const maxStart = Math.max(1, 12 - slotSpan + 1);
      const targetStartSection = Math.max(1, Math.min(maxStart, rawSection));
      const targetEndSection = Math.min(12, targetStartSection + slotSpan - 1);

      return { targetDay, targetStartSection, targetEndSection, slotSpan };
    },
    [],
  );

  const activateDrag = useCallback(
    (pending: PendingPress, currentX: number, currentY: number) => {
      clearPendingPress();
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(20);
      }
      const target = computeTargetSlot(
        currentX,
        currentY,
        pending.grabOffsetX,
        pending.grabOffsetY,
        pending.cardWidth,
        pending.course,
      );
      const nextDrag: DragState = {
        course: pending.course,
        pointerX: currentX,
        pointerY: currentY,
        grabOffsetX: pending.grabOffsetX,
        grabOffsetY: pending.grabOffsetY,
        cardWidth: pending.cardWidth,
        cardHeight: pending.cardHeight,
        ...target,
      };
      dragStateRef.current = nextDrag;
      setDragState(nextDrag);
    },
    [clearPendingPress, computeTargetSlot],
  );

  const handleCoursePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    course: CourseItem,
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    clearPendingPress();

    const startX = e.clientX;
    const startY = e.clientY;
    const cardRect = e.currentTarget.getBoundingClientRect();
    const pending: PendingPress = {
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      startX,
      startY,
      grabOffsetX: startX - cardRect.left,
      grabOffsetY: startY - cardRect.top,
      cardWidth: cardRect.width,
      cardHeight: cardRect.height,
      course,
    };
    pendingRef.current = pending;

    pressTimerRef.current = window.setTimeout(() => {
      if (pendingRef.current && pendingRef.current.pointerId === pending.pointerId) {
        activateDrag(pending, pending.startX, pending.startY);
      }
    }, LONG_PRESS_MS);
  };

  // 常驻全局监听：悬浮卡片采用直接 DOM translate3d 更新（零重渲染），仅跨格时更新吸附预览
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const currDrag = dragStateRef.current;
      if (currDrag) {
        const edgeZone = 72;
        if (e.clientY < edgeZone) {
          window.scrollBy({ top: -12 });
        } else if (e.clientY > window.innerHeight - edgeZone) {
          window.scrollBy({ top: 12 });
        }

        currDrag.pointerX = e.clientX;
        currDrag.pointerY = e.clientY;

        if (floatingLensRef.current) {
          const tx = e.clientX - currDrag.grabOffsetX;
          const ty = e.clientY - currDrag.grabOffsetY;
          floatingLensRef.current.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(1.03)`;
        }

        const target = computeTargetSlot(
          e.clientX,
          e.clientY,
          currDrag.grabOffsetX,
          currDrag.grabOffsetY,
          currDrag.cardWidth,
          currDrag.course,
        );

        if (
          target.targetDay !== currDrag.targetDay ||
          target.targetStartSection !== currDrag.targetStartSection
        ) {
          const updatedDrag: DragState = {
            ...currDrag,
            pointerX: e.clientX,
            pointerY: e.clientY,
            ...target,
          };
          dragStateRef.current = updatedDrag;
          setDragState(updatedDrag);
        }
        return;
      }

      const pending = pendingRef.current;
      if (!pending || e.pointerId !== pending.pointerId) return;

      const dist = Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY);
      if (pending.pointerType === 'mouse') {
        if (dist >= MOUSE_DRAG_START_PX) {
          activateDrag(pending, e.clientX, e.clientY);
        }
      } else if (dist > TOUCH_CANCEL_PX) {
        clearPendingPress();
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (dragStateRef.current) {
        e.preventDefault();
      }
    };

    const handlePointerUp = () => {
      const currDrag = dragStateRef.current;
      if (currDrag) {
        dragStateRef.current = null;
        setDragState(null);
        justDraggedRef.current = true;
        window.setTimeout(() => {
          justDraggedRef.current = false;
        }, 120);

        if (
          currDrag.targetDay !== currDrag.course.dayOfWeek ||
          currDrag.targetStartSection !== currDrag.course.startSection
        ) {
          onMoveCourseRef.current(
            currDrag.course,
            currDrag.targetDay,
            currDrag.targetStartSection,
            currDrag.targetEndSection,
          );
        }
        return;
      }
      clearPendingPress();
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    window.addEventListener('touchmove', handleTouchMove, { passive: false });

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
      window.removeEventListener('touchmove', handleTouchMove);
    };
  }, [activateDrag, clearPendingPress, computeTargetSlot]);

  const previewHasConflict = useMemo(() => {
    if (!dragState) return false;
    return courses.some(
      (c) =>
        c.id !== dragState.course.id &&
        c.dayOfWeek === dragState.targetDay &&
        c.weeks.includes(selectedWeek) &&
        c.startSection <= dragState.targetEndSection &&
        c.endSection >= dragState.targetStartSection,
    );
  }, [courses, dragState, selectedWeek]);

  return (
    <div>
      <div className="week-toolbar-shell">
        <div className="week-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => onChangeWeek(Math.max(1, selectedWeek - 1))}
              aria-label="上一周"
            >
              <ChevronLeft size={15} />
            </button>

            <div className="week-jump-pill" title="点击快速切换周次">
              <span className="week-jump-label">
                第 {selectedWeek} 周
                <ChevronDown size={13} />
              </span>
              {selectedWeek === currentWeek && <span className="week-current-tag">本周</span>}
              <select
                aria-label="选择教学周次"
                className="week-jump-select"
                value={selectedWeek}
                onChange={(e) => onChangeWeek(Number(e.target.value))}
              >
                {Array.from({ length: maxWeeks }, (_, i) => i + 1).map((w) => (
                  <option key={w} value={w}>
                    第 {w} 周{w === currentWeek ? ' (本周)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => onChangeWeek(Math.min(maxWeeks, selectedWeek + 1))}
              aria-label="下一周"
            >
              <ChevronRight size={15} />
            </button>
            {selectedWeek !== currentWeek && (
              <button
                type="button"
                className="btn btn-soft btn-sm"
                onClick={() => onChangeWeek(currentWeek)}
              >
                <RotateCcw size={12} /> 回本周
              </button>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`btn btn-sm ${
                !showWeekend && hasWeekendCourseThisWeek ? 'btn-soft' : 'btn-outline'
              }`}
              onClick={onToggleWeekend}
              title={
                showWeekend
                  ? '隐藏周六、周日，让周一至周五课表更宽敞'
                  : '展开显示周六、周日两列'
              }
            >
              <CalendarRange size={13} />
              {showWeekend ? '隐周末' : '显周末'}
              {!showWeekend && hasWeekendCourseThisWeek && (
                <span className="weekend-has-course-dot" title="当前周的周六或周日有排课">
                  有课
                </span>
              )}
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={onToggleNonCurrent}
              title="切换是否显示非本周课程"
            >
              {showNonCurrentWeek ? <Eye size={13} /> : <EyeOff size={13} />}
              {showNonCurrentWeek ? '含非本周' : '仅本周'}
            </button>
            {onOpenWallpaper && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={onOpenWallpaper}
                title="自定义课表背景"
              >
                <ImageIcon size={13} />
              </button>
            )}
            {onOpenImport && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={onOpenImport}
                title="导入课表"
              >
                <Upload size={13} />
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onCreateAtSlot(todayIsoDay, 1)}
            >
              <Plus size={14} /> 加课
            </button>
          </div>
        </div>
      </div>

      <div
        ref={timetableWrapperRef}
        className={`timetable-wrapper ${
          weekSlideDir === 'next'
            ? 'is-sliding-next'
            : weekSlideDir === 'prev'
              ? 'is-sliding-prev'
              : ''
        }`}
        style={{ '--slot-height': `${slotHeight}px` } as React.CSSProperties}
        onTouchStart={handleWeekTouchStart}
        onTouchMove={handleWeekTouchMove}
        onTouchEnd={handleWeekTouchEnd}
        onTouchCancel={() => {
          swipeRef.current = null;
          resetSwipeTransform(true);
        }}
      >
        <div className="timetable-header" style={{ gridTemplateColumns }}>
          <div className="timetable-corner">
            <span>{weekDates[0].getMonth() + 1}月</span>
          </div>
          {visibleDays.map((day) => {
            const d = weekDates[day - 1];
            const isToday =
              selectedWeek === currentWeek &&
              d.getDate() === today.getDate() &&
              d.getMonth() === today.getMonth();
            const dateLabel =
              d.getDate() === 1 ? `${d.getMonth() + 1}/1` : `${d.getDate()}`;
            return (
              <div key={day} className={`day-header-cell ${isToday ? 'is-today' : ''}`}>
                <div style={{ fontWeight: 700 }}>{DAY_LABELS[day - 1]}</div>
                <div style={{ fontSize: 10, opacity: 0.78 }}>{dateLabel}</div>
              </div>
            );
          })}
        </div>

        <div
          ref={timetableBodyRef}
          className={`timetable-body ${dragState ? 'is-dragging' : ''}`}
          style={{ gridTemplateColumns }}
        >
          <div className="time-axis-col">
            {bellSchedule.map((bell) => (
              <div
                key={bell.section}
                className="time-axis-cell"
                title="点击设置课时长度与时间"
                onClick={() => onEditBellSchedule?.()}
              >
                <span className="time-axis-num">{bell.section}</span>
                <span className="time-axis-clock">{bell.startTime}</span>
                <span className="time-axis-clock end">{bell.endTime}</span>
              </div>
            ))}
          </div>

          {visibleDays.map((day) => {
            const dayCourses = coursesByDay.get(day) || [];
            const displayCards = selectVisibleSlotCards(dayCourses, selectedWeek);
            const showPreviewHere = dragState && dragState.targetDay === day;

            return (
              <div key={day} className="day-column">
                {bellSchedule.map((bell) => (
                  <div
                    key={bell.section}
                    className="slot-cell"
                    onClick={() => {
                      if (!justDraggedRef.current) {
                        onCreateAtSlot(day, bell.section);
                      }
                    }}
                  />
                ))}

                {showPreviewHere && dragState && (
                  <div
                    className={`drag-slot-preview ${previewHasConflict ? 'has-conflict' : ''}`}
                    style={
                      {
                        top: (dragState.targetStartSection - 1) * slotHeight + 2,
                        height: dragState.slotSpan * slotHeight - 4,
                        '--slot-span': dragState.slotSpan,
                      } as React.CSSProperties
                    }
                  >
                    {Array.from({ length: dragState.slotSpan }, (_, idx) => (
                      <div key={idx} className="drag-slot-cell">
                        {idx === 0 ? (
                          <span>
                            {previewHasConflict ? '叠加 · ' : ''}
                            周{DAY_LABELS[dragState.targetDay - 1]} 第
                            {dragState.targetStartSection}节
                          </span>
                        ) : (
                          <span>第{dragState.targetStartSection + idx}节</span>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {displayCards.map((course) => {
                  const isCurrent = course.weeks.includes(selectedWeek);
                  const isOriginDragging = dragState?.course.id === course.id;
                  const span = Math.max(1, course.endSection - course.startSection + 1);
                  const top = (course.startSection - 1) * slotHeight + 2;
                  const height = span * slotHeight - 4;

                  const overlapping = dayCourses.filter(
                    (other) =>
                      other.startSection <= course.endSection &&
                      other.endSection >= course.startSection,
                  );
                  const palette = getWakeUpCardPalette(course.color, isDarkSurface);
                  const locText = (course.location || '').trim();
                  const showLocation = !EMPTY_LOCATIONS.has(locText);
                  const teacherText = (course.teacher || '').trim();
                  const showTeacher = Boolean(teacherText) && teacherText !== '待定';

                  return (
                    <div
                      key={course.id}
                      draggable={false}
                      className={`course-block ${isCurrent ? '' : 'non-current'} ${
                        isOriginDragging ? 'is-dragging-origin' : ''
                      }`}
                      style={
                        {
                          top,
                          height,
                          '--title-lines': span >= 3 ? 6 : span === 1 ? 2 : 5,
                          ...(isCurrent
                            ? {
                                background: palette.background,
                                borderColor: palette.borderColor,
                                color: palette.color,
                              }
                            : undefined),
                        } as React.CSSProperties
                      }
                      onDragStart={(e) => e.preventDefault()}
                      onPointerDown={(e) => handleCoursePointerDown(e, course)}
                      onContextMenu={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (justDraggedRef.current) return;
                        onSelectCourse(course, overlapping);
                      }}
                    >
                      {overlapping.length > 1 && (
                        <span
                          className="overlap-badge"
                          style={isCurrent ? { background: palette.badgeBg } : undefined}
                        >
                          +{overlapping.length - 1}
                        </span>
                      )}
                      {!isCurrent && <div className="course-noncurrent-tag">非本周</div>}
                      <div className="course-block-title">{course.name}</div>
                      {showLocation && (
                        <div className="course-block-loc">@{locText}</div>
                      )}
                      {showTeacher && (
                        <div className="course-block-teacher">{teacherText}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {dragState &&
        (() => {
          const dragPalette = getWakeUpCardPalette(dragState.course.color, isDarkSurface);
          return createPortal(
            <div
              ref={floatingLensRef}
              className="floating-drag-lens"
              style={{
                left: 0,
                top: 0,
                width: dragState.cardWidth,
                height: dragState.slotSpan * slotHeight - 4,
                transform: `translate3d(${dragState.pointerX - dragState.grabOffsetX}px, ${
                  dragState.pointerY - dragState.grabOffsetY
                }px, 0) scale(1.03)`,
                background: dragPalette.background,
                borderColor: dragPalette.borderColor,
                color: dragPalette.color,
              }}
            >
              <span className="overlap-badge" style={{ background: dragPalette.badgeBg }}>
                周{DAY_LABELS[dragState.targetDay - 1]} {dragState.targetStartSection}-
                {dragState.targetEndSection}
              </span>
              <div className="course-block-title">{dragState.course.name}</div>
              {!EMPTY_LOCATIONS.has((dragState.course.location || '').trim()) && (
                <div className="course-block-loc">@{dragState.course.location}</div>
              )}
              {dragState.course.teacher && dragState.course.teacher !== '待定' && (
                <div className="course-block-teacher">{dragState.course.teacher}</div>
              )}
            </div>,
            document.body,
          );
        })()}
    </div>
  );
};
