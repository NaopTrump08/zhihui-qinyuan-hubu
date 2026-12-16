import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Plus,
  RotateCcw,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { BellPeriod, CourseItem, DayOfWeek } from '../types/schedule';
import { findNearestCourseWeek, getIsoDayOfWeek, getWeekDates } from '../utils/weekParser';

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
  isLiquidGlass?: boolean;
  onChangeWeek: (week: number) => void;
  onToggleNonCurrent: () => void;
  onToggleWeekend: () => void;
  onBoundaryNotify?: (msg: string) => void;
  onSelectCourse: (course: CourseItem, slotCourses: CourseItem[]) => void;
  onCreateAtSlot: (dayOfWeek: DayOfWeek, startSection: number) => void;
  onEditBellSchedule?: () => void;
  onOpenImport?: () => void;
  onOpenPortal?: () => void;
  onLoadDemo?: () => void;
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

interface SwipeHintState {
  targetWeek: number;
  direction: 'prev' | 'next';
  committed: boolean;
  blocked: boolean;
}

const DAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'];
const LONG_PRESS_MS = 420;
const MOUSE_DRAG_START_PX = 6;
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

function mixRgbAlpha(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
  weightSecond: number,
  alpha: number,
): string {
  const w1 = 1 - weightSecond;
  return `rgba(${Math.round(r1 * w1 + r2 * weightSecond)}, ${Math.round(
    g1 * w1 + g2 * weightSecond,
  )}, ${Math.round(b1 * w1 + b2 * weightSecond)}, ${alpha})`;
}

export function getWakeUpCardPalette(hexColor: string, isDark: boolean, isLiquidGlass = false) {
  const [r, g, b] = parseHexRgb(hexColor);
  if (isLiquidGlass) {
    if (isDark) {
      return {
        background: `linear-gradient(165deg, rgba(255, 255, 255, 0.2) 0%, rgba(255, 255, 255, 0.04) 46%, rgba(255, 255, 255, 0.08) 100%), ${mixRgbAlpha(r, g, b, 10, 18, 36, 0.44, 0.74)}`,
        borderColor: 'rgba(255, 255, 255, 0.36)',
        color: '#F8FAFC',
        badgeBg: 'rgba(255, 255, 255, 0.24)',
      };
    }
    return {
      background: `linear-gradient(165deg, rgba(255, 255, 255, 0.44) 0%, rgba(255, 255, 255, 0.08) 48%, rgba(255, 255, 255, 0.16) 100%), ${mixRgbAlpha(r, g, b, 255, 255, 255, 0.54, 0.78)}`,
      borderColor: 'rgba(255, 255, 255, 0.86)',
      color: mixRgb(r, g, b, 15, 23, 42, 0.84),
      badgeBg: mixRgbAlpha(r, g, b, 255, 255, 255, 0.14, 0.78),
    };
  }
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

function scoreSlotCourse(course: CourseItem, weekNum: number): number {
  let score = course.weeks.includes(weekNum) ? 1000 : 0;
  const loc = (course.location || '').trim();
  const teacher = (course.teacher || '').trim();
  if (!EMPTY_LOCATIONS.has(loc)) score += 100;
  if (teacher && teacher !== '待定') score += 50;
  score += Math.max(0, course.endSection - course.startSection);
  return score;
}

function selectVisibleSlotCards(dayCourses: CourseItem[], weekNum: number): CourseItem[] {
  const ranked = [...dayCourses].sort(
    (a, b) => scoreSlotCourse(b, weekNum) - scoreSlotCourse(a, weekNum),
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
  isLiquidGlass = true,
  onChangeWeek,
  onToggleNonCurrent,
  onToggleWeekend,
  onBoundaryNotify,
  onSelectCourse,
  onCreateAtSlot,
  onEditBellSchedule,
  onOpenImport,
  onOpenPortal,
  onLoadDemo,
  onOpenWallpaper,
  onMoveCourse,
}) => {
  const daysCount = showWeekend ? 7 : 5;
  const maxSectionCount = useMemo(
    () => Math.max(1, bellSchedule.reduce((max, b) => Math.max(max, b.section), bellSchedule.length || 11)),
    [bellSchedule],
  );
  const maxSectionRef = useRef(maxSectionCount);
  maxSectionRef.current = maxSectionCount;
  const today = new Date();
  const todayIsoDay = getIsoDayOfWeek(today);
  const defaultCreateDay: DayOfWeek = !showWeekend && todayIsoDay >= 6 ? 1 : todayIsoDay;

  const visibleDays = useMemo(
    () => Array.from({ length: daysCount }, (_, i) => (i + 1) as DayOfWeek),
    [daysCount],
  );

  const hasWeekendCourseThisWeek = useMemo(
    () => courses.some((c) => c.dayOfWeek >= 6 && c.weeks.includes(selectedWeek)),
    [courses, selectedWeek],
  );

  const selectedWeekHasCourses = useMemo(
    () => courses.some((c) => c.weeks.includes(selectedWeek)),
    [courses, selectedWeek],
  );

  const courseWeekRange = useMemo(
    () => (courses.length > 0 && !selectedWeekHasCourses ? findNearestCourseWeek(courses, selectedWeek) : null),
    [courses, selectedWeek, selectedWeekHasCourses],
  );

  const timetableViewportRef = useRef<HTMLDivElement>(null);
  const timetableTrackRef = useRef<HTMLDivElement>(null);
  const timetableBodyRef = useRef<HTMLDivElement>(null);
  const floatingLensRef = useRef<HTMLDivElement>(null);
  const pressTimerRef = useRef<number | null>(null);
  const pendingRef = useRef<PendingPress | null>(null);
  const justDraggedRef = useRef(false);
  const slideSettleTimerRef = useRef<number | null>(null);
  const isAnimatingSlideRef = useRef(false);

  const [swipeHint, setSwipeHint] = useState<SwipeHintState | null>(null);
  const swipeRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    axis: 'undecided' | 'x' | 'y';
    lastDx: number;
    wasCommitted: boolean;
    viewportWidth: number;
  } | null>(null);

  const [timeAxisWidth, setTimeAxisWidth] = useState<number>(() => getResponsiveAxisWidth());
  const timeAxisWidthRef = useRef<number>(timeAxisWidth);
  timeAxisWidthRef.current = timeAxisWidth;
  const gridTemplateColumns = `${timeAxisWidth}px repeat(${daysCount}, minmax(0, 1fr))`;

  const [slotHeight, setSlotHeight] = useState<number>(68);
  const slotHeightRef = useRef<number>(68);
  slotHeightRef.current = slotHeight;

  const [dragState, setDragState] = useState<DragState | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  dragStateRef.current = dragState;

  const daysCountRef = useRef(daysCount);
  daysCountRef.current = daysCount;
  const onMoveCourseRef = useRef(onMoveCourse);
  onMoveCourseRef.current = onMoveCourse;

  // 在 React 切换 selectedWeek 后绘制前瞬间归位三联画布中心，实现 100% 零闪现衔接
  useLayoutEffect(() => {
    const track = timetableTrackRef.current;
    if (!track) return;
    track.style.transition = 'none';
    track.style.transform = 'translate3d(-33.333333%, 0, 0)';
    isAnimatingSlideRef.current = false;
  }, [selectedWeek]);

  useEffect(() => {
    return () => {
      if (slideSettleTimerRef.current !== null) {
        window.clearTimeout(slideSettleTimerRef.current);
      }
    };
  }, []);

  const commitSlideToAdjacentWeek = useCallback(
    (targetWeek: number, direction: 'prev' | 'next') => {
      const track = timetableTrackRef.current;
      if (!track || targetWeek < 1 || targetWeek > maxWeeks) return;
      if (slideSettleTimerRef.current !== null) {
        window.clearTimeout(slideSettleTimerRef.current);
      }
      isAnimatingSlideRef.current = true;
      const destTransform =
        direction === 'next' ? 'translate3d(-66.666667%, 0, 0)' : 'translate3d(0%, 0, 0)';
      track.style.transition = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)';
      track.style.transform = destTransform;

      slideSettleTimerRef.current = window.setTimeout(() => {
        slideSettleTimerRef.current = null;
        setSwipeHint(null);
        onChangeWeek(targetWeek);
      }, 265);
    },
    [maxWeeks, onChangeWeek],
  );

  const springBackTrack = useCallback(() => {
    const track = timetableTrackRef.current;
    if (!track) return;
    if (slideSettleTimerRef.current !== null) {
      window.clearTimeout(slideSettleTimerRef.current);
    }
    track.style.transition = 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)';
    track.style.transform = 'translate3d(-33.333333%, 0, 0)';
    slideSettleTimerRef.current = window.setTimeout(() => {
      slideSettleTimerRef.current = null;
      if (timetableTrackRef.current) {
        timetableTrackRef.current.style.transition = 'none';
      }
    }, 245);
  }, []);

  const handleStepWeekButton = useCallback(
    (delta: -1 | 1) => {
      if (isAnimatingSlideRef.current) return;
      const target = selectedWeek + delta;
      if (target < 1) {
        onBoundaryNotify?.('已是第 1 周');
        return;
      }
      if (target > maxWeeks) {
        onBoundaryNotify?.(`已是第 ${maxWeeks} 周（本学期最后一周）`);
        return;
      }
      commitSlideToAdjacentWeek(target, delta > 0 ? 'next' : 'prev');
    },
    [commitSlideToAdjacentWeek, maxWeeks, onBoundaryNotify, selectedWeek],
  );

  const handleWeekTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1 || dragStateRef.current || isAnimatingSlideRef.current) {
      swipeRef.current = null;
      return;
    }
    const touch = e.touches[0];
    // 避让 Android 全面屏左右边缘侧滑返回系统手势（左右 26px 边缘区）
    if (touch.clientX < 26 || touch.clientX > window.innerWidth - 26) {
      swipeRef.current = null;
      return;
    }
    if (timetableTrackRef.current) {
      timetableTrackRef.current.style.transition = 'none';
    }
    const viewportWidth = timetableViewportRef.current?.clientWidth || window.innerWidth || 360;
    swipeRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      axis: 'undecided',
      lastDx: 0,
      wasCommitted: false,
      viewportWidth,
    };
  };

  const handleWeekTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const sw = swipeRef.current;
    if (!sw) return;
    if (dragStateRef.current || e.touches.length !== 1) {
      swipeRef.current = null;
      setSwipeHint(null);
      springBackTrack();
      return;
    }
    const touch = e.touches[0];
    const dx = touch.clientX - sw.startX;
    const dy = touch.clientY - sw.startY;

    if (sw.axis === 'undecided') {
      if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
      sw.axis = Math.abs(dx) > Math.abs(dy) * 1.25 ? 'x' : 'y';
      if (sw.axis === 'y') {
        swipeRef.current = null;
        return;
      }
    }
    if (sw.axis !== 'x') return;

    sw.lastDx = dx;
    const goingNext = dx < 0;
    const blocked = (goingNext && selectedWeek >= maxWeeks) || (!goingNext && selectedWeek <= 1);
    const effectiveDx = blocked ? dx * 0.24 : dx;

    if (timetableTrackRef.current) {
      timetableTrackRef.current.style.transform = `translate3d(calc(-33.333333% + ${effectiveDx.toFixed(1)}px), 0, 0)`;
    }

    const threshold = Math.max(60, sw.viewportWidth * 0.22);
    const committedNow = !blocked && Math.abs(dx) >= threshold;
    if (committedNow !== sw.wasCommitted) {
      sw.wasCommitted = committedNow;
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(committedNow ? 12 : 6);
      }
    }

    const nextHint: SwipeHintState = {
      direction: goingNext ? 'next' : 'prev',
      targetWeek: goingNext ? Math.min(maxWeeks, selectedWeek + 1) : Math.max(1, selectedWeek - 1),
      committed: committedNow,
      blocked,
    };
    setSwipeHint((prev) =>
      prev &&
      prev.direction === nextHint.direction &&
      prev.targetWeek === nextHint.targetWeek &&
      prev.committed === nextHint.committed &&
      prev.blocked === nextHint.blocked
        ? prev
        : nextHint,
    );
  };

  const handleWeekTouchEnd = () => {
    const sw = swipeRef.current;
    swipeRef.current = null;
    if (!sw || sw.axis !== 'x') {
      setSwipeHint(null);
      return;
    }

    const dx = sw.lastDx;
    const elapsed = Math.max(1, Date.now() - sw.startTime);
    const velocity = Math.abs(dx) / elapsed;
    const threshold = Math.max(60, sw.viewportWidth * 0.22);
    const goingNext = dx < 0;
    const blocked = (goingNext && selectedWeek >= maxWeeks) || (!goingNext && selectedWeek <= 1);
    const shouldSwitch =
      !blocked && (Math.abs(dx) >= threshold || (Math.abs(dx) >= 34 && velocity >= 0.42));

    if (!shouldSwitch) {
      setSwipeHint(null);
      springBackTrack();
      if (blocked && Math.abs(dx) >= 34) {
        onBoundaryNotify?.(goingNext ? `已是第 ${maxWeeks} 周（本学期最后一周）` : '已是第 1 周');
      }
      return;
    }

    const targetWeek = goingNext ? selectedWeek + 1 : selectedWeek - 1;
    if (typeof navigator !== 'undefined' && navigator.vibrate && !sw.wasCommitted) {
      navigator.vibrate(10);
    }
    commitSlideToAdjacentWeek(targetWeek, goingNext ? 'next' : 'prev');
  };

  // 水平滑切周次锁轴后使用非 passive 监听阻止页面同步竖滚
  useEffect(() => {
    const el = timetableViewportRef.current;
    if (!el) return undefined;
    const onNativeTouchMove = (ev: TouchEvent) => {
      if (swipeRef.current?.axis === 'x' && ev.cancelable) {
        ev.preventDefault();
      }
    };
    el.addEventListener('touchmove', onNativeTouchMove, { passive: false });
    return () => el.removeEventListener('touchmove', onNativeTouchMove);
  }, []);

  // 动态自适应节次行高与时间轴宽度
  const updateSlotHeight = useCallback(() => {
    const nextAxisWidth = getResponsiveAxisWidth();
    timeAxisWidthRef.current = nextAxisWidth;
    setTimeAxisWidth(nextAxisWidth);

    const bodyEl = timetableBodyRef.current;
    if (!bodyEl) return;
    const rect = bodyEl.getBoundingClientRect();
    const bodyTopInDoc = rect.top + window.scrollY;
    const bottomReserved = window.innerWidth >= 640 ? 92 : 84;
    const avail = window.innerHeight - bottomReserved - bodyTopInDoc;
    const periodsCount = Math.max(1, bellSchedule.length);
    const nextHeight = Math.max(68, Math.min(92, Math.floor(avail / periodsCount)));
    setSlotHeight(nextHeight);
  }, [bellSchedule.length]);

  useLayoutEffect(() => {
    updateSlotHeight();
    window.addEventListener('resize', updateSlotHeight);
    return () => window.removeEventListener('resize', updateSlotHeight);
  }, [updateSlotHeight, selectedWeek, showWeekend, islandVisible]);

  const buildCoursesByDay = useCallback(
    (weekNum: number) => {
      const map = new Map<DayOfWeek, CourseItem[]>();
      visibleDays.forEach((d) => map.set(d, []));
      if (weekNum < 1 || weekNum > maxWeeks) return map;
      for (const c of courses) {
        if (c.dayOfWeek > daysCount) continue;
        const inCurrent = c.weeks.includes(weekNum);
        if (!inCurrent && !showNonCurrentWeek) continue;
        map.get(c.dayOfWeek)?.push(c);
      }
      return map;
    },
    [courses, daysCount, maxWeeks, showNonCurrentWeek, visibleDays],
  );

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
      const maxSec = maxSectionRef.current;
      const maxStart = Math.max(1, maxSec - slotSpan + 1);
      const targetStartSection = Math.max(1, Math.min(maxStart, rawSection));
      const targetEndSection = Math.min(maxSec, targetStartSection + slotSpan - 1);

      return { targetDay, targetStartSection, targetEndSection, slotSpan };
    },
    [],
  );

  const activateDrag = useCallback(
    (pending: PendingPress, currentX: number, currentY: number) => {
      clearPendingPress();
      swipeRef.current = null;
      setSwipeHint(null);
      if (timetableTrackRef.current) {
        timetableTrackRef.current.style.transition = 'none';
        timetableTrackRef.current.style.transform = 'translate3d(-33.333333%, 0, 0)';
      }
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

  const renderWeekPane = (weekNum: number, role: 'prev' | 'center' | 'next') => {
    if (weekNum < 1 || weekNum > maxWeeks) {
      return (
        <div key={`edge-${role}`} className="timetable-pane timetable-boundary-pane" aria-hidden="true">
          <div className="timetable-boundary-card">
            <div style={{ fontSize: 15, fontWeight: 800 }}>
              {weekNum < 1 ? '已是第 1 周' : `已是第 ${maxWeeks} 周`}
            </div>
            <div className="muted-text" style={{ marginTop: 4 }}>
              {weekNum < 1 ? '本学期起始周' : '本学期最后一周'}
            </div>
          </div>
        </div>
      );
    }

    const isCenter = role === 'center';
    const weekDates = getWeekDates(semesterStartMonday, weekNum);
    const coursesByDay = buildCoursesByDay(weekNum);

    return (
      <div
        key={`pane-${role}`}
        className={`timetable-pane ${isCenter ? 'is-center' : 'is-adjacent'}`}
        aria-hidden={!isCenter}
      >
        <div className="timetable-header" style={{ gridTemplateColumns }}>
          <div className="timetable-corner">
            <span>{weekDates[0].getMonth() + 1}月</span>
          </div>
          {visibleDays.map((day) => {
            const d = weekDates[day - 1];
            const isToday =
              weekNum === currentWeek &&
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
          ref={isCenter ? timetableBodyRef : undefined}
          className={`timetable-body ${isCenter && dragState ? 'is-dragging' : ''}`}
          style={{ gridTemplateColumns }}
        >
          <div className="time-axis-col">
            {bellSchedule.map((bell) => (
              <div
                key={bell.section}
                className="time-axis-cell"
                title="点击设置课时长度与时间"
                onClick={() => isCenter && onEditBellSchedule?.()}
              >
                <span className="time-axis-num">{bell.section}</span>
                <span className="time-axis-clock">{bell.startTime}</span>
                <span className="time-axis-clock end">{bell.endTime}</span>
              </div>
            ))}
          </div>

          {visibleDays.map((day) => {
            const dayCourses = coursesByDay.get(day) || [];
            const displayCards = selectVisibleSlotCards(dayCourses, weekNum);
            const showPreviewHere = isCenter && dragState && dragState.targetDay === day;

            return (
              <div key={day} className="day-column">
                {bellSchedule.map((bell) => (
                  <div
                    key={bell.section}
                    className="slot-cell"
                    onClick={() => {
                      if (isCenter && !justDraggedRef.current) {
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
                  const isCurrent = course.weeks.includes(weekNum);
                  const isOriginDragging = isCenter && dragState?.course.id === course.id;
                  const span = Math.max(1, course.endSection - course.startSection + 1);
                  const top = (course.startSection - 1) * slotHeight + 2;
                  const height = span * slotHeight - 4;

                  const overlapping = dayCourses.filter(
                    (other) =>
                      other.startSection <= course.endSection &&
                      other.endSection >= course.startSection,
                  );
                  const palette = getWakeUpCardPalette(course.color, isDarkSurface, isLiquidGlass);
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
                          '--title-lines': span >= 3 ? 6 : span === 1 ? 2 : 4,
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
                      onPointerDown={isCenter ? (e) => handleCoursePointerDown(e, course) : undefined}
                      onContextMenu={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!isCenter || justDraggedRef.current) return;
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
                      <div className={`course-block-title ${overlapping.length > 1 ? 'has-overlap' : ''}`}>
                        {course.name}
                      </div>
                      {showLocation && <div className="course-block-loc">{`@\u2060${locText}`}</div>}
                      {showTeacher && <div className="course-block-teacher">{teacherText}</div>}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div>
      <div className="week-toolbar-shell">
        <div className="week-toolbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => handleStepWeekButton(-1)}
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
              onClick={() => handleStepWeekButton(1)}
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

          <div className="week-toolbar-actions">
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
              {showNonCurrentWeek ? '全周' : '仅本周'}
            </button>
            {onOpenWallpaper && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={onOpenWallpaper}
                title="自定义课表背景"
                aria-label="自定义课表背景"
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
                aria-label="导入课表"
              >
                <Upload size={13} />
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onCreateAtSlot(defaultCreateDay, 1)}
            >
              <Plus size={14} /> 加课
            </button>
          </div>
        </div>
      </div>

      {courses.length === 0 && (
        <div className="card week-empty-onboarding">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, fontSize: 14.5 }}>
            <Sparkles size={16} color="var(--primary)" /> 还没有课表？三步快速开始
          </div>
          <div className="muted-text" style={{ fontSize: 12, marginTop: 4, lineHeight: 1.5 }}>
            直连智慧琴园一键抓取强智教务课表，或先载入湖大示例课表体验液态玻璃与桌面小组件。
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
            {onOpenPortal && (
              <button type="button" className="btn btn-primary btn-sm" onClick={onOpenPortal}>
                <Upload size={13} /> 一键导入湖大课表
              </button>
            )}
            {onLoadDemo && (
              <button type="button" className="btn btn-soft btn-sm" onClick={onLoadDemo}>
                载入湖大示例课表
              </button>
            )}
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => onCreateAtSlot(defaultCreateDay, 1)}
            >
              <Plus size={13} /> 手动加课
            </button>
          </div>
        </div>
      )}

      {courses.length > 0 && !selectedWeekHasCourses && courseWeekRange && (
        <div
          className="card"
          style={{
            padding: '10px 13px',
            marginBottom: 8,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ fontSize: 12.5, lineHeight: 1.45, color: 'var(--text-main)' }}>
            <strong>第 {selectedWeek} 周暂无排课</strong>
            <span className="muted-text" style={{ marginLeft: 6 }}>
              共 {courses.length} 门课分布在第 {courseWeekRange.minWeek}–{courseWeekRange.maxWeek} 周
            </span>
          </div>
          <button
            type="button"
            className="btn btn-soft btn-sm"
            onClick={() => onChangeWeek(courseWeekRange.nearestWeek)}
          >
            跳到第 {courseWeekRange.nearestWeek} 周
          </button>
        </div>
      )}

      <div
        ref={timetableViewportRef}
        className="timetable-wrapper timetable-viewport"
        style={{ '--slot-height': `${slotHeight}px` } as React.CSSProperties}
        onTouchStart={handleWeekTouchStart}
        onTouchMove={handleWeekTouchMove}
        onTouchEnd={handleWeekTouchEnd}
        onTouchCancel={() => {
          swipeRef.current = null;
          setSwipeHint(null);
          springBackTrack();
        }}
      >
        {swipeHint && (
          <div
            className={`week-swipe-pill ${swipeHint.committed ? 'is-committed' : ''} ${
              swipeHint.blocked ? 'is-blocked' : ''
            }`}
            aria-live="polite"
          >
            {swipeHint.blocked ? (
              <span>
                {swipeHint.direction === 'next' ? `已是第 ${maxWeeks} 周` : '已是第 1 周'}
              </span>
            ) : swipeHint.committed ? (
              <>
                <CheckCircle2 size={14} />
                <span>松手切换至 第 {swipeHint.targetWeek} 周</span>
              </>
            ) : (
              <span>
                {swipeHint.direction === 'next'
                  ? `左滑查看 第 ${swipeHint.targetWeek} 周`
                  : `右滑查看 第 ${swipeHint.targetWeek} 周`}
              </span>
            )}
          </div>
        )}

        <div
          ref={timetableTrackRef}
          className="timetable-carousel-track"
          style={{ transform: 'translate3d(-33.333333%, 0, 0)' }}
        >
          {renderWeekPane(selectedWeek - 1, 'prev')}
          {renderWeekPane(selectedWeek, 'center')}
          {renderWeekPane(selectedWeek + 1, 'next')}
        </div>
      </div>

      {dragState &&
        (() => {
          const dragPalette = getWakeUpCardPalette(
            dragState.course.color,
            isDarkSurface,
            isLiquidGlass,
          );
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
