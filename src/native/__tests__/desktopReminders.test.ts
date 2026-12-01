import { describe, expect, it } from 'vitest';
import { BELL_SCHEDULE_PRESETS } from '../../constants/hubuPresets';
import type { CourseItem } from '../../types/schedule';
import { buildWindowsDayReminders } from '../desktopReminders';

const autumn = BELL_SCHEDULE_PRESETS[0].periods;

const cpp: CourseItem = {
  id: 'cpp',
  name: '高级语言程序设计',
  teacher: '王老师',
  location: '教4-403',
  dayOfWeek: 2,
  startSection: 1,
  endSection: 2,
  weeks: [14],
  color: '#7C3AED',
};

const tomorrowLab: CourseItem = {
  id: 'lab',
  name: '大学物理实验',
  teacher: '李老师',
  location: '实验楼 201',
  dayOfWeek: 3,
  startSection: 5,
  endSection: 6,
  weeks: [14],
  color: '#0B7050',
};

const nextWeekMonday: CourseItem = {
  id: 'eng',
  name: '大学英语',
  teacher: '赵老师',
  location: '教二 101',
  dayOfWeek: 1,
  startSection: 1,
  endSection: 1,
  weeks: [15],
  color: '#2563EB',
};

describe('buildWindowsDayReminders', () => {
  it('schedules lead, start, and end before class begins', () => {
    const now = new Date(2026, 11, 1, 7, 30, 0);
    const items = buildWindowsDayReminders({
      courses: [cpp],
      currentWeek: 14,
      bellSchedule: autumn,
      leadMinutes: 10,
      now,
      horizonDays: 2,
    });

    expect(items.map((item) => item.kind)).toEqual(['lead', 'start', 'end']);
    expect(items[0].title).toBe('即将上课：高级语言程序设计');
    expect(items[1].title).toBe('开始上课：高级语言程序设计');
    expect(items[2].title).toBe('已经下课：高级语言程序设计');
    expect(items[0].body).toContain('教4-403');
    expect(items[0].body).toContain('08:00-09:40');
    expect(items[2].body).toContain('已结束');
    expect(items[0].triggerAtMillis).toBe(new Date(2026, 11, 1, 7, 50, 0).getTime());
    expect(items[1].triggerAtMillis).toBe(new Date(2026, 11, 1, 8, 0, 0).getTime());
    expect(items[2].triggerAtMillis).toBe(new Date(2026, 11, 1, 9, 40, 0).getTime());
  });

  it('keeps only the dismissal notice while class is ongoing', () => {
    const now = new Date(2026, 11, 1, 8, 20, 0);
    const items = buildWindowsDayReminders({
      courses: [cpp],
      currentWeek: 14,
      bellSchedule: autumn,
      leadMinutes: 15,
      now,
    });
    expect(items.map((item) => item.kind)).toEqual(['end']);
  });

  it('drops a lead reminder that is already due', () => {
    const now = new Date(2026, 11, 1, 7, 55, 0);
    const items = buildWindowsDayReminders({
      courses: [cpp],
      currentWeek: 14,
      bellSchedule: autumn,
      leadMinutes: 10,
      now,
    });
    expect(items.map((item) => item.kind)).toEqual(['start', 'end']);
  });

  it('omits the lead reminder when lead minutes is zero', () => {
    const now = new Date(2026, 11, 1, 7, 0, 0);
    const items = buildWindowsDayReminders({
      courses: [cpp],
      currentWeek: 14,
      bellSchedule: autumn,
      leadMinutes: 0,
      now,
    });
    expect(items.map((item) => item.kind)).toEqual(['start', 'end']);
  });

  it('includes tomorrow and skips a class that already ended', () => {
    const now = new Date(2026, 11, 1, 22, 0, 0);
    const items = buildWindowsDayReminders({
      courses: [cpp, tomorrowLab],
      currentWeek: 14,
      bellSchedule: autumn,
      leadMinutes: 10,
      now,
    });
    expect(items.every((item) => item.title.includes('大学物理实验'))).toBe(true);
    expect(items.map((item) => item.kind)).toEqual(['lead', 'start', 'end']);
    expect(items[1].triggerAtMillis).toBe(new Date(2026, 11, 2, 14, 0, 0).getTime());
    expect(items[2].triggerAtMillis).toBe(new Date(2026, 11, 2, 15, 40, 0).getTime());
  });

  it('rolls the week forward for Monday classes seen on Sunday', () => {
    const now = new Date(2026, 11, 6, 21, 0, 0);
    expect(now.getDay()).toBe(0);
    const items = buildWindowsDayReminders({
      courses: [nextWeekMonday],
      currentWeek: 14,
      bellSchedule: autumn,
      leadMinutes: 5,
      now,
      horizonDays: 2,
    });
    expect(items.map((item) => item.kind)).toEqual(['lead', 'start', 'end']);
    expect(items[1].triggerAtMillis).toBe(new Date(2026, 11, 7, 8, 0, 0).getTime());
  });
});
