import type { BellPeriod, CourseItem, DayOfWeek } from '../types/schedule';
import { getIsoDayOfWeek } from './weekParser';

export interface TimedCourseItem {
  course: CourseItem;
  startTime: string;
  endTime: string;
  startMinutes: number;
  endMinutes: number;
  status: 'finished' | 'ongoing' | 'upcoming';
  /** 0 = 今天，1 = 明天，更大表示再往后的天数 */
  dayOffset: number;
  minutesLeft?: number;
  minutesUntilStart?: number;
  progressPercent?: number;
}

export interface UpcomingClassHit {
  course: CourseItem;
  startTime: string;
  endTime: string;
  startMinutes: number;
  endMinutes: number;
  dayOffset: number;
  minutesUntilStart: number;
}

export interface TodayScheduleSummary {
  todayCourses: TimedCourseItem[];
  tomorrowCourses: TimedCourseItem[];
  ongoingCourse: TimedCourseItem | null;
  nextCourse: TimedCourseItem | null;
  remainingCount: number;
}

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function formatDurationText(minutes: number): string {
  if (minutes <= 0) return '即将开始';
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} 天`);
  if (hours > 0) parts.push(`${hours} 小时`);
  if (mins > 0) parts.push(`${mins} 分钟`);
  return parts.join(' ');
}

/** 灵动岛/胶囊上的紧凑倒计时，按实际剩余时间，不使用课前提醒提前量。 */
export function formatCompactRemain(minutes: number): string {
  if (minutes <= 0) return '即将开始';
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}天`);
  if (hours > 0) parts.push(`${hours}小时`);
  if (mins > 0) parts.push(`${mins}分`);
  return parts.join('');
}

export function formatRemainUntil(minutes: number, dayOffset = 0): string {
  const when = minutes <= 0 ? '即将开始' : `${formatDurationText(minutes)}后`;
  if (dayOffset === 1) return `明天 ${when}`;
  return when;
}

function weekAndDay(currentWeek: number, dayOfWeek: DayOfWeek, dayOffset: number): {
  week: number;
  day: DayOfWeek;
} {
  const week = currentWeek + Math.floor((dayOfWeek - 1 + dayOffset) / 7);
  const day = (((dayOfWeek - 1 + dayOffset) % 7) + 1) as DayOfWeek;
  return { week, day };
}

function bellsForCourse(
  course: CourseItem,
  sectionMap: Map<number, BellPeriod>,
): { startTime: string; endTime: string; startMinutes: number; endMinutes: number } {
  const ordered = Array.from(sectionMap.values()).sort((a, b) => a.section - b.section);
  const firstBell = ordered[0];
  const lastBell = ordered[ordered.length - 1];
  const startBell =
    sectionMap.get(course.startSection) ||
    (course.startSection > (lastBell?.section ?? 11) ? lastBell : firstBell);
  const endBell =
    sectionMap.get(course.endSection) ||
    (course.endSection > (lastBell?.section ?? 11) ? lastBell : startBell || lastBell);

  const startTime = startBell?.startTime || '08:00';
  let endTime = endBell?.endTime || startBell?.endTime || lastBell?.endTime || '09:40';
  const startMinutes = timeToMinutes(startTime);
  let endMinutes = timeToMinutes(endTime);
  if (endMinutes <= startMinutes) {
    endMinutes = Math.min(23 * 60 + 55, startMinutes + 45);
    endTime = `${String(Math.floor(endMinutes / 60)).padStart(2, '0')}:${String(endMinutes % 60).padStart(2, '0')}`;
  }
  return {
    startTime,
    endTime,
    startMinutes,
    endMinutes,
  };
}

/**
 * 从当前时刻起，向后查找真正还没开始的课。
 * 周一 00:56、下一节周一 08:00 时返回 7 小时 4 分，而不是课前提醒的提前分钟数。
 */
export function listUpcomingClasses(
  courses: CourseItem[],
  currentWeek: number,
  dayOfWeek: DayOfWeek,
  bellSchedule: BellPeriod[],
  nowMinutes: number,
  horizonDays = 7,
): UpcomingClassHit[] {
  const sectionMap = new Map(bellSchedule.map((period) => [period.section, period]));
  const hits: UpcomingClassHit[] = [];
  const span = Math.max(1, Math.min(14, horizonDays));

  for (let dayOffset = 0; dayOffset < span; dayOffset += 1) {
    const { week, day } = weekAndDay(currentWeek, dayOfWeek, dayOffset);
    courses
      .filter((course) => course.dayOfWeek === day && course.weeks.includes(week))
      .forEach((course) => {
        const bells = bellsForCourse(course, sectionMap);
        const startAbs = dayOffset * 1440 + bells.startMinutes;
        const endAbs = dayOffset * 1440 + bells.endMinutes;
        if (endAbs <= nowMinutes) return;
        const minutesUntilStart = startAbs - nowMinutes;
        if (minutesUntilStart < 0) return;
        hits.push({
          course,
          ...bells,
          dayOffset,
          minutesUntilStart,
        });
      });
  }

  hits.sort(
    (a, b) =>
      a.minutesUntilStart - b.minutesUntilStart ||
      a.course.startSection - b.course.startSection ||
      a.course.name.localeCompare(b.course.name, 'zh'),
  );
  return hits;
}

export function projectCourseStart(
  course: CourseItem,
  bellSchedule: BellPeriod[],
  currentWeek: number,
  dayOfWeek: DayOfWeek,
  nowMinutes: number,
  horizonDays = 14,
): UpcomingClassHit | null {
  const matched = listUpcomingCoursesOf(
    [course],
    currentWeek,
    dayOfWeek,
    bellSchedule,
    nowMinutes,
    horizonDays,
    true,
  );
  if (matched) return matched;
  return listUpcomingCoursesOf(
    [course],
    currentWeek,
    dayOfWeek,
    bellSchedule,
    nowMinutes,
    horizonDays,
    false,
  );
}

function listUpcomingCoursesOf(
  courses: CourseItem[],
  currentWeek: number,
  dayOfWeek: DayOfWeek,
  bellSchedule: BellPeriod[],
  nowMinutes: number,
  horizonDays: number,
  requireWeek: boolean,
): UpcomingClassHit | null {
  const sectionMap = new Map(bellSchedule.map((period) => [period.section, period]));
  let best: UpcomingClassHit | null = null;
  for (let dayOffset = 0; dayOffset < horizonDays; dayOffset += 1) {
    const { week, day } = weekAndDay(currentWeek, dayOfWeek, dayOffset);
    courses.forEach((course) => {
      if (course.dayOfWeek !== day) return;
      if (requireWeek && !course.weeks.includes(week)) return;
      const bells = bellsForCourse(course, sectionMap);
      const minutesUntilStart = dayOffset * 1440 + bells.startMinutes - nowMinutes;
      const endAbs = dayOffset * 1440 + bells.endMinutes;
      if (endAbs <= nowMinutes || minutesUntilStart < 0) return;
      const hit: UpcomingClassHit = { course, ...bells, dayOffset, minutesUntilStart };
      if (!best || hit.minutesUntilStart < best.minutesUntilStart) best = hit;
    });
  }
  return best;
}

/**
 * 课前提醒的提前量只决定「什么时候开始提醒」。
 * 界面上的剩余时间始终是距离上课（或下课）的实际分钟数。
 */
export function resolveReminderCountdown(args: {
  actualMinutesUntilStart: number;
  leadMinutes: number;
  isPreview: boolean;
}): { showLive: boolean; minutesRemaining: number } {
  const minutesRemaining = Math.max(0, Math.round(args.actualMinutesUntilStart));
  const lead = Math.max(0, args.leadMinutes);
  return {
    showLive: args.isPreview || minutesRemaining <= lead,
    minutesRemaining,
  };
}

export function getTodayScheduleStatus(
  courses: CourseItem[],
  currentWeek: number,
  dayOfWeek: DayOfWeek,
  bellSchedule: BellPeriod[],
  nowMinutes: number,
): TodayScheduleSummary {
  const sectionMap = new Map(bellSchedule.map((p) => [p.section, p]));

  const mapAndSort = (list: CourseItem[], dayOffset: number, checkTime: boolean): TimedCourseItem[] =>
    list
      .map((course) => {
        const { startTime, endTime, startMinutes, endMinutes } = bellsForCourse(course, sectionMap);
        const minutesUntilClock = dayOffset * 1440 + startMinutes - nowMinutes;

        let status: TimedCourseItem['status'] = 'upcoming';
        let minutesLeft: number | undefined;
        let minutesUntilStart: number | undefined = Math.max(0, minutesUntilClock);
        let progressPercent: number | undefined;

        if (checkTime) {
          if (nowMinutes >= endMinutes) {
            status = 'finished';
            minutesUntilStart = undefined;
          } else if (nowMinutes >= startMinutes && nowMinutes < endMinutes) {
            status = 'ongoing';
            minutesLeft = endMinutes - nowMinutes;
            minutesUntilStart = undefined;
            const total = Math.max(1, endMinutes - startMinutes);
            progressPercent = Math.min(100, Math.max(0, Math.round(((nowMinutes - startMinutes) / total) * 100)));
          } else {
            status = 'upcoming';
            minutesUntilStart = startMinutes - nowMinutes;
          }
        }

        return {
          course,
          startTime,
          endTime,
          startMinutes,
          endMinutes,
          status,
          dayOffset,
          minutesLeft,
          minutesUntilStart,
          progressPercent,
        };
      })
      .sort(
        (a, b) =>
          a.course.startSection - b.course.startSection ||
          a.course.endSection - b.course.endSection,
      );

  const todayRaw = courses.filter(
    (c) => c.dayOfWeek === dayOfWeek && c.weeks.includes(currentWeek),
  );
  const todayCourses = mapAndSort(todayRaw, 0, true);

  const tomorrowDay = ((dayOfWeek % 7) + 1) as DayOfWeek;
  const tomorrowWeek = dayOfWeek === 7 ? currentWeek + 1 : currentWeek;
  const tomorrowRaw = courses.filter(
    (c) => c.dayOfWeek === tomorrowDay && c.weeks.includes(tomorrowWeek),
  );
  const tomorrowCourses = mapAndSort(tomorrowRaw, 1, false);

  const ongoingCourse = todayCourses.find((c) => c.status === 'ongoing') || null;
  const upcomingToday = todayCourses.find((c) => c.status === 'upcoming') || null;
  const nextHit = upcomingToday
    ? null
    : listUpcomingClasses(courses, currentWeek, dayOfWeek, bellSchedule, nowMinutes, 7)[0];
  const nextCourse: TimedCourseItem | null = upcomingToday
    ? upcomingToday
    : nextHit
      ? {
          course: nextHit.course,
          startTime: nextHit.startTime,
          endTime: nextHit.endTime,
          startMinutes: nextHit.startMinutes,
          endMinutes: nextHit.endMinutes,
          status: 'upcoming',
          dayOffset: nextHit.dayOffset,
          minutesUntilStart: nextHit.minutesUntilStart,
        }
      : null;
  const remainingCount = todayCourses.filter((c) => c.status !== 'finished').length;

  return {
    todayCourses,
    tomorrowCourses,
    ongoingCourse,
    nextCourse,
    remainingCount,
  };
}

export interface PreviewCourseTarget {
  course: CourseItem;
  startTime: string;
  endTime: string;
  isOngoing: boolean;
  dayOffset: number;
  minutesLeft: number;
  startEpochMs: number;
  targetTimestamp: number;
}

function clockTimestampOnDay(base: Date, dayOffset: number, hhmm: string): number {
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

/**
 * 为「立即测试系统灵动岛」挑选真正合理的下一节/正在上的课程：
 * - 若当前正在上课：预览本节课下课倒计时
 * - 若今日或明日有待上课程：预览真实下一节课与真实倒计时（绝不错误选成周一的 courses[0] 导致“5天8小时后”）
 * - 若未来>=2天以上才开课或课表为空：用紧邻课程/示例课程并模拟 leadMinutes 后上课
 */
export function resolvePreviewCourseTarget(
  courses: CourseItem[],
  currentWeek: number,
  bellSchedule: BellPeriod[],
  leadMinutes: number,
  now: Date = new Date(),
): PreviewCourseTarget {
  const safeLead = Math.max(1, leadMinutes || 15);
  const day = getIsoDayOfWeek(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const summary = getTodayScheduleStatus(courses, currentWeek, day, bellSchedule, nowMinutes);

  if (summary.ongoingCourse) {
    const ongoing = summary.ongoingCourse;
    const startEpochMs = clockTimestampOnDay(now, 0, ongoing.startTime);
    const targetTimestamp = clockTimestampOnDay(now, 0, ongoing.endTime);
    return {
      course: ongoing.course,
      startTime: ongoing.startTime,
      endTime: ongoing.endTime,
      isOngoing: true,
      dayOffset: 0,
      minutesLeft: Math.max(1, ongoing.minutesLeft ?? 1),
      startEpochMs,
      targetTimestamp: Math.max(now.getTime() + 60_000, targetTimestamp),
    };
  }

  if (summary.nextCourse) {
    const next = summary.nextCourse;
    if (next.dayOffset <= 1) {
      const targetTimestamp = clockTimestampOnDay(now, next.dayOffset, next.startTime);
      return {
        course: next.course,
        startTime: next.startTime,
        endTime: next.endTime,
        isOngoing: false,
        dayOffset: next.dayOffset,
        minutesLeft: Math.max(1, next.minutesUntilStart ?? safeLead),
        startEpochMs: Math.min(now.getTime() - 60_000, targetTimestamp - safeLead * 60_000),
        targetTimestamp: Math.max(now.getTime() + 60_000, targetTimestamp),
      };
    }
    const simTarget = now.getTime() + safeLead * 60_000;
    return {
      course: next.course,
      startTime: next.startTime,
      endTime: next.endTime,
      isOngoing: false,
      dayOffset: 0,
      minutesLeft: safeLead,
      startEpochMs: now.getTime() - 60_000,
      targetTimestamp: simTarget,
    };
  }

  const fallbackCourse: CourseItem = courses[0] || {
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
  const projected = projectCourseStart(fallbackCourse, bellSchedule, currentWeek, day, nowMinutes);
  return {
    course: fallbackCourse,
    startTime: projected?.startTime || '08:00',
    endTime: projected?.endTime || '09:40',
    isOngoing: false,
    dayOffset: 0,
    minutesLeft: safeLead,
    startEpochMs: now.getTime() - 60_000,
    targetTimestamp: now.getTime() + safeLead * 60_000,
  };
}
