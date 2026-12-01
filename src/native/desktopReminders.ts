import type { BellPeriod, CourseItem, DayOfWeek } from '../types/schedule';
import { getIsoDayOfWeek } from '../utils/weekParser';

export type DesktopReminderKind = 'lead' | 'start' | 'end';

export interface DesktopReminderItem {
  id: string;
  kind: DesktopReminderKind;
  title: string;
  body: string;
  triggerAtMillis: number;
  dedupeKey: string;
}

export interface BuildWindowsRemindersArgs {
  courses: CourseItem[];
  currentWeek: number;
  bellSchedule: BellPeriod[];
  leadMinutes: number;
  now?: Date;
  /** 从今天起向后覆盖的天数，含今天。默认 2，与安卓当日预约的视野一致。 */
  horizonDays?: number;
}

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function clockAt(now: Date, dayOffset: number, minutes: number): number {
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + dayOffset,
    Math.floor(minutes / 60),
    minutes % 60,
    0,
    0,
  ).getTime();
}

function weekAndDay(currentWeek: number, dayOfWeek: DayOfWeek, dayOffset: number): {
  week: number;
  day: DayOfWeek;
} {
  const week = currentWeek + Math.floor((dayOfWeek - 1 + dayOffset) / 7);
  const day = (((dayOfWeek - 1 + dayOffset) % 7) + 1) as DayOfWeek;
  return { week, day };
}

function bellsFor(
  course: CourseItem,
  sectionMap: Map<number, BellPeriod>,
): { startTime: string; endTime: string; startMinutes: number; endMinutes: number } {
  const startBell = sectionMap.get(course.startSection);
  const endBell = sectionMap.get(course.endSection);
  const startTime = startBell?.startTime || '08:00';
  const endTime = endBell?.endTime || '09:40';
  return {
    startTime,
    endTime,
    startMinutes: timeToMinutes(startTime),
    endMinutes: timeToMinutes(endTime),
  };
}

function placeLine(course: CourseItem, startTime: string, endTime: string, suffix = ''): string {
  const parts = [course.location, `${startTime}-${endTime}${suffix}`, course.teacher].filter(Boolean);
  return parts.join(' · ');
}

/**
 * 为 Windows 主进程生成未来两天内的系统通知：
 * 课前（沿用设置里的提前分钟）、开始上课、下课。已经结束的课不发。
 */
export function buildWindowsDayReminders(args: BuildWindowsRemindersArgs): DesktopReminderItem[] {
  const now = args.now ?? new Date();
  const nowMs = now.getTime();
  const earliest = nowMs + 1000;
  const lead = Math.max(0, Math.min(180, Math.round(args.leadMinutes)));
  const span = Math.max(1, Math.min(7, args.horizonDays ?? 2));
  const today = getIsoDayOfWeek(now);
  const sectionMap = new Map(args.bellSchedule.map((period) => [period.section, period]));
  const items: DesktopReminderItem[] = [];

  for (let dayOffset = 0; dayOffset < span; dayOffset += 1) {
    const { week, day } = weekAndDay(args.currentWeek, today, dayOffset);
    args.courses.forEach((course) => {
      if (course.dayOfWeek !== day || !course.weeks.includes(week)) return;
      const bells = bellsFor(course, sectionMap);
      const startAt = clockAt(now, dayOffset, bells.startMinutes);
      let endAt = clockAt(now, dayOffset, bells.endMinutes);
      if (endAt <= startAt) endAt += 24 * 60 * 60 * 1000;
      if (endAt <= earliest) return;

      const keyBase = `${course.name}:${bells.startTime}:${dayOffset}`;
      const during = placeLine(course, bells.startTime, bells.endTime);

      if (lead > 0) {
        const leadAt = startAt - lead * 60_000;
        if (leadAt > earliest && startAt - leadAt >= 60_000) {
          items.push({
            id: `lead-${course.id}-${dayOffset}-${bells.startTime}`,
            kind: 'lead',
            title: `即将上课：${course.name}`,
            body: during,
            triggerAtMillis: leadAt,
            dedupeKey: `lead:${keyBase}`,
          });
        }
      }

      if (startAt > earliest) {
        items.push({
          id: `start-${course.id}-${dayOffset}-${bells.startTime}`,
          kind: 'start',
          title: `开始上课：${course.name}`,
          body: during,
          triggerAtMillis: startAt,
          dedupeKey: `start:${keyBase}`,
        });
      }

      items.push({
        id: `end-${course.id}-${dayOffset}-${bells.startTime}`,
        kind: 'end',
        title: `已经下课：${course.name}`,
        body: placeLine(course, bells.startTime, bells.endTime, ' 已结束'),
        triggerAtMillis: endAt,
        dedupeKey: `end:${keyBase}`,
      });
    });
  }

  items.sort((a, b) => a.triggerAtMillis - b.triggerAtMillis || a.title.localeCompare(b.title, 'zh'));
  return items;
}
