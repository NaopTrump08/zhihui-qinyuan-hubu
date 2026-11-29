import type { BellPeriod, CourseItem, DayOfWeek } from '../types/schedule';

export interface TimedCourseItem {
  course: CourseItem;
  startTime: string;
  endTime: string;
  startMinutes: number;
  endMinutes: number;
  status: 'finished' | 'ongoing' | 'upcoming';
  minutesLeft?: number;
  minutesUntilStart?: number;
  progressPercent?: number;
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
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} 分钟`;
  if (m === 0) return `${h} 小时`;
  return `${h} 小时 ${m} 分钟`;
}

export function getTodayScheduleStatus(
  courses: CourseItem[],
  currentWeek: number,
  dayOfWeek: DayOfWeek,
  bellSchedule: BellPeriod[],
  nowMinutes: number,
): TodayScheduleSummary {
  const sectionMap = new Map(bellSchedule.map((p) => [p.section, p]));

  const mapAndSort = (list: CourseItem[], checkTime: boolean): TimedCourseItem[] =>
    list
      .map((course) => {
        const startBell = sectionMap.get(course.startSection);
        const endBell = sectionMap.get(course.endSection);
        const startTime = startBell?.startTime || '08:00';
        const endTime = endBell?.endTime || '09:40';
        const startMinutes = timeToMinutes(startTime);
        const endMinutes = timeToMinutes(endTime);

        let status: TimedCourseItem['status'] = 'upcoming';
        let minutesLeft: number | undefined;
        let minutesUntilStart: number | undefined;
        let progressPercent: number | undefined;

        if (checkTime) {
          if (nowMinutes >= endMinutes) {
            status = 'finished';
          } else if (nowMinutes >= startMinutes && nowMinutes < endMinutes) {
            status = 'ongoing';
            minutesLeft = endMinutes - nowMinutes;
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
  const todayCourses = mapAndSort(todayRaw, true);

  const tomorrowDay = ((dayOfWeek % 7) + 1) as DayOfWeek;
  const tomorrowWeek = dayOfWeek === 7 ? currentWeek + 1 : currentWeek;
  const tomorrowRaw = courses.filter(
    (c) => c.dayOfWeek === tomorrowDay && c.weeks.includes(tomorrowWeek),
  );
  const tomorrowCourses = mapAndSort(tomorrowRaw, false);

  const ongoingCourse = todayCourses.find((c) => c.status === 'ongoing') || null;
  const nextCourse = todayCourses.find((c) => c.status === 'upcoming') || null;
  const remainingCount = todayCourses.filter((c) => c.status !== 'finished').length;

  return {
    todayCourses,
    tomorrowCourses,
    ongoingCourse,
    nextCourse,
    remainingCount,
  };
}
