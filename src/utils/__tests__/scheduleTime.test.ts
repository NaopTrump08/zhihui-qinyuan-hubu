import { describe, expect, it } from 'vitest';
import { BELL_SCHEDULE_PRESETS, DEFAULT_SETTINGS, HUBU_OFFICIAL_SHORTCUTS } from '../../constants/hubuPresets';
import { DAILY_QUOTES, getDailyQuoteForDate } from '../../constants/dailyQuotes';
import { normalizeScheduleState } from '../../hooks/useScheduleStore';
import { buildApkMirrorUrls, compareVersions, isRemoteReleaseNewer } from '../appUpdater';
import { computeSemesterMondayFromCurrentWeek, findNearestCourseWeek } from '../weekParser';
import { generateBatchBellSchedule, getBreakAfterPeriod } from '../bellMath';
import {
  LEGACY_HUBU_STANDARD_PERIODS,
  LEGACY_HUBU_SUMMER_PERIODS,
  resolveStoredBellSchedule,
} from '../bellScheduleMigrate';
import {
  formatCompactRemain,
  formatDurationText,
  getTodayScheduleStatus,
  projectCourseStart,
  resolvePreviewCourseTarget,
  resolveReminderCountdown,
} from '../todayEngine';
import type { CourseItem, IslandDisplayMode } from '../../types/schedule';

const autumn = BELL_SCHEDULE_PRESETS[0].periods;
const summer = BELL_SCHEDULE_PRESETS[1].periods;

const cpp: CourseItem = {
  id: 'cpp',
  name: '高级语言程序设计',
  teacher: '王老师',
  location: '教4-403',
  dayOfWeek: 1,
  startSection: 1,
  endSection: 2,
  weeks: [14],
  color: '#7C3AED',
};

describe('official Hubei University bell schedule', () => {
  it('matches the autumn table from 2026-10-08 and has no period 12', () => {
    expect(autumn).toHaveLength(11);
    expect(autumn.map((period) => [period.startTime, period.endTime])).toEqual([
      ['08:00', '08:45'],
      ['08:55', '09:40'],
      ['09:55', '10:40'],
      ['10:50', '11:35'],
      ['14:00', '14:45'],
      ['14:55', '15:40'],
      ['15:55', '16:40'],
      ['16:50', '17:35'],
      ['19:00', '19:45'],
      ['19:55', '20:40'],
      ['20:50', '21:35'],
    ]);
    expect(getBreakAfterPeriod(autumn, 2)).toBe(15);
    expect(getBreakAfterPeriod(autumn, 6)).toBe(15);
    expect(getBreakAfterPeriod(autumn, 9)).toBe(10);
    expect(getBreakAfterPeriod(autumn, 10)).toBe(10);
    expect(getBreakAfterPeriod(autumn, 4)).toBeNull();
    expect(autumn.some((period) => period.section === 12)).toBe(false);
  });

  it('matches the summer afternoon shift while keeping morning and evening', () => {
    expect(summer).toHaveLength(11);
    expect(summer.slice(0, 4)).toEqual(autumn.slice(0, 4));
    expect(summer.slice(8)).toEqual(autumn.slice(8));
    expect(summer.slice(4, 8).map((period) => [period.startTime, period.endTime])).toEqual([
      ['14:30', '15:15'],
      ['15:25', '16:10'],
      ['16:25', '17:10'],
      ['17:20', '18:05'],
    ]);
    expect(getBreakAfterPeriod(summer, 6)).toBe(15);
  });

  it('reproduces both official tables from 45-minute periods and a 15-minute long break', () => {
    const generatedAutumn = generateBatchBellSchedule({
      periodMinutes: 45,
      shortBreakMinutes: 10,
      longBreakMinutes: 15,
      morningStart: '08:00',
      afternoonStart: '14:00',
      eveningStart: '19:00',
    });
    const generatedSummer = generateBatchBellSchedule({
      periodMinutes: 45,
      shortBreakMinutes: 10,
      longBreakMinutes: 15,
      morningStart: '08:00',
      afternoonStart: '14:30',
      eveningStart: '19:00',
    });
    expect(generatedAutumn).toEqual(autumn);
    expect(generatedSummer).toEqual(summer);
  });
});

describe('stored bell schedule migration', () => {
  it('upgrades an untouched legacy 12-period preset to the official 11-period table', () => {
    const autumnResult = resolveStoredBellSchedule('hubu-standard', LEGACY_HUBU_STANDARD_PERIODS);
    expect(autumnResult.bellPresetId).toBe('hubu-standard');
    expect(autumnResult.bellSchedule).toEqual(autumn);

    const summerResult = resolveStoredBellSchedule('hubu-summer-1430', LEGACY_HUBU_SUMMER_PERIODS);
    expect(summerResult.bellPresetId).toBe('hubu-summer-1430');
    expect(summerResult.bellSchedule).toEqual(summer);
  });

  it('keeps a schedule the user has already customized', () => {
    const custom = LEGACY_HUBU_STANDARD_PERIODS.map((period) => ({ ...period }));
    custom[2] = { ...custom[2], startTime: '10:05', endTime: '10:50' };
    const kept = resolveStoredBellSchedule('hubu-standard', custom);
    expect(kept.bellPresetId).toBe('custom');
    expect(kept.bellSchedule).toHaveLength(12);
    expect(kept.bellSchedule[2].startTime).toBe('10:05');
    expect(kept.bellSchedule[11].startTime).toBe('21:35');
  });

  it('migrates legacy data when the saved app state is loaded', () => {
    const state = normalizeScheduleState({
      courses: [],
      settings: {
        ...DEFAULT_SETTINGS,
        bellPresetId: 'hubu-standard',
        bellSchedule: LEGACY_HUBU_STANDARD_PERIODS,
      },
      initialized: true,
    });
    expect(state.settings.bellSchedule).toHaveLength(11);
    expect(state.settings.bellSchedule[2]).toMatchObject({
      startTime: '09:55',
      endTime: '10:40',
    });
    expect(state.settings.bellSchedule.some((period) => period.section === 12)).toBe(false);
  });
});

describe('next-class countdown around midnight', () => {
  it('counts hours until Monday 08:00 at 00:56 instead of the 30-minute lead', () => {
    const status = getTodayScheduleStatus([cpp], 14, 1, autumn, 56);
    expect(status.nextCourse?.course.name).toBe('高级语言程序设计');
    expect(status.nextCourse?.startTime).toBe('08:00');
    expect(status.nextCourse?.endTime).toBe('09:40');
    expect(status.nextCourse?.dayOffset).toBe(0);
    expect(status.nextCourse?.minutesUntilStart).toBe(7 * 60 + 4);
    expect(formatDurationText(status.nextCourse?.minutesUntilStart || 0)).toBe('7 小时 4 分钟');
    expect(formatCompactRemain(status.nextCourse?.minutesUntilStart || 0)).toBe('7小时4分');

    const projected = projectCourseStart(cpp, autumn, 14, 1, 56);
    expect(projected?.minutesUntilStart).toBe(424);

    expect(
      resolveReminderCountdown({
        actualMinutesUntilStart: 424,
        leadMinutes: 30,
        isPreview: false,
      }),
    ).toEqual({ showLive: false, minutesRemaining: 424 });
    expect(
      resolveReminderCountdown({
        actualMinutesUntilStart: 424,
        leadMinutes: 30,
        isPreview: true,
      }),
    ).toEqual({ showLive: true, minutesRemaining: 424 });
  });

  it('crosses from Sunday night into Monday morning', () => {
    const status = getTodayScheduleStatus([cpp], 13, 7, autumn, 23 * 60 + 30);
    expect(status.ongoingCourse).toBeNull();
    expect(status.nextCourse?.dayOffset).toBe(1);
    expect(status.nextCourse?.startTime).toBe('08:00');
    expect(status.nextCourse?.minutesUntilStart).toBe(8 * 60 + 30);
    expect(formatDurationText(510)).toBe('8 小时 30 分钟');
  });

  it('shows the real minutes left inside the lead window', () => {
    const status = getTodayScheduleStatus([cpp], 14, 1, autumn, 7 * 60 + 31);
    expect(status.nextCourse?.minutesUntilStart).toBe(29);
    expect(
      resolveReminderCountdown({
        actualMinutesUntilStart: 29,
        leadMinutes: 30,
        isPreview: false,
      }),
    ).toEqual({ showLive: true, minutesRemaining: 29 });
  });
});

describe('v1.5.3 native system notification mode migration and preview target selection', () => {
  it('migrates legacy overlay/floating-island modes cleanly to system-hybrid', () => {
    const state = normalizeScheduleState({
      courses: [],
      settings: {
        ...DEFAULT_SETTINGS,
        islandReminder: {
          ...DEFAULT_SETTINGS.islandReminder,
          islandMode: 'floating-island' as unknown as IslandDisplayMode,
        },
      },
      initialized: true,
    });
    expect(state.settings.islandReminder.islandMode).toBe('system-hybrid');
  });

  it('picks Wednesday morning next course instead of Monday courses[0] on Tuesday night', () => {
    const englishWed: CourseItem = {
      id: 'eng-wed',
      name: '英语读写1 (电信1组)',
      teacher: '任喆',
      location: '教3-105智慧教室',
      dayOfWeek: 3,
      startSection: 1,
      endSection: 2,
      weeks: [14],
      color: '#EC4899',
    };
    const tuesdayNight = new Date(2026, 11, 1, 23, 20, 0); // 2026-12-01 (周二) 23:20
    const preview = resolvePreviewCourseTarget([cpp, englishWed], 14, autumn, 15, tuesdayNight);
    expect(preview.course.name).toBe('英语读写1 (电信1组)');
    expect(preview.isOngoing).toBe(false);
    expect(preview.dayOffset).toBe(1);
    expect(preview.minutesLeft).toBe(8 * 60 + 40);
    expect(preview.targetTimestamp).toBe(new Date(2026, 11, 2, 8, 0, 0).getTime());
  });
});

describe('v1.4.5 HUBU official shortcuts HTTPS & session continuity', () => {
  it('uses https:// across all official HUBU shortcuts to preserve Secure SSO cookies', () => {
    expect(HUBU_OFFICIAL_SHORTCUTS.length).toBeGreaterThan(0);
    for (const item of HUBU_OFFICIAL_SHORTCUTS) {
      expect(item.url.startsWith('https://')).toBe(true);
    }
    expect(HUBU_OFFICIAL_SHORTCUTS.some((s) => s.id === 'hubu-webvpn')).toBe(true);
  });
});

describe('v1.5.4 calm reminders, default weekend hide, and literary daily quote', () => {
  it('disables legacy overnight alwaysShowTodayBar on upgrade and defaults showWeekend to false', () => {
    expect(DEFAULT_SETTINGS.showWeekend).toBe(false);
    expect(DEFAULT_SETTINGS.showDailyQuoteSplash).toBe(true);
    expect(DEFAULT_SETTINGS.islandReminder.alwaysShowTodayBar).toBe(false);

    const upgraded = normalizeScheduleState({
      courses: [],
      settings: {
        ...DEFAULT_SETTINGS,
        islandReminder: {
          ...DEFAULT_SETTINGS.islandReminder,
          alwaysShowTodayBar: true,
        },
      },
      initialized: true,
    });
    expect(upgraded.settings.islandReminder.alwaysShowTodayBar).toBe(false);
    expect(upgraded.settings.showDailyQuoteSplash).toBe(true);
  });

  it('rotates literary daily quotes deterministically at Beijing midnight', () => {
    expect(DAILY_QUOTES.some((q) => q.zh.includes('莫道桑榆晚，为霞尚满天'))).toBe(true);
    const day1Late = getDailyQuoteForDate(new Date('2026-12-10T15:59:00Z')); // 北京时间 12-10 23:59
    const day2Early = getDailyQuoteForDate(new Date('2026-12-10T16:01:00Z')); // 北京时间 12-11 00:01
    expect(day1Late.beijingDateLabel).toBe('2026.12.10');
    expect(day2Early.beijingDateLabel).toBe('2026.12.11');
    expect(day1Late.quote.zh).not.toBe(day2Early.quote.zh);
  });
});

describe('v1.5.5 version updater comparison & quote splash pacing', () => {
  it('compares semantic versions and versionCode accurately without false positives', () => {
    expect(compareVersions('v1.6.8', 'v1.6.7')).toBe(1);
    expect(compareVersions('v1.5.5', 'v1.5.5')).toBe(0);
    expect(compareVersions('v1.5.4', 'v1.5.5')).toBe(-1);
    expect(compareVersions('v1.10.0', 'v1.5.5')).toBe(1);
    expect(isRemoteReleaseNewer({ version: 'v1.6.9', versionCode: 37 })).toBe(true);
    expect(isRemoteReleaseNewer({ version: 'v1.6.8', versionCode: 36 })).toBe(false);
    expect(isRemoteReleaseNewer({ version: 'v1.6.7', versionCode: 35 })).toBe(false);

    const mirrors = buildApkMirrorUrls(
      'https://github.com/NaopTrump08/zhihui-qinyuan-hubu/releases/download/v1.6.5/zhihui-qinyuan-v1.6.5.apk',
    );
    expect(mirrors[0]).toBe(
      'https://edgeone.gh-proxy.com/https://github.com/NaopTrump08/zhihui-qinyuan-hubu/releases/download/v1.6.5/zhihui-qinyuan-v1.6.5.apk',
    );
    expect(mirrors[1]).toBe(
      'https://ghfast.top/https://github.com/NaopTrump08/zhihui-qinyuan-hubu/releases/download/v1.6.5/zhihui-qinyuan-v1.6.5.apk',
    );
    expect(mirrors[2]).toBe(
      'https://gh-proxy.com/https://github.com/NaopTrump08/zhihui-qinyuan-hubu/releases/download/v1.6.5/zhihui-qinyuan-v1.6.5.apk',
    );
    expect(mirrors[4]).toBe(
      'https://github.com/NaopTrump08/zhihui-qinyuan-hubu/releases/download/v1.6.5/zhihui-qinyuan-v1.6.5.apk',
    );
  });

  it('clamps out-of-range section 12 on 11-period bell schedule so evening classes stay upcoming in daytime', () => {
    const eveningCourse: CourseItem = {
      id: 'eve-11-12',
      name: '晚间选修课',
      teacher: '陈老师',
      location: '教4-301',
      dayOfWeek: 2,
      startSection: 11,
      endSection: 12,
      weeks: [15],
      weekText: '15周',
      color: '#0B7050',
      source: 'manual',
    };
    const summary = getTodayScheduleStatus([eveningCourse], 15, 2, DEFAULT_SETTINGS.bellSchedule, 10 * 60);
    expect(summary.todayCourses).toHaveLength(1);
    expect(summary.todayCourses[0].status).toBe('upcoming');
    expect(summary.todayCourses[0].endMinutes).toBeGreaterThan(summary.todayCourses[0].startMinutes);
  });

  it('defaults dailyQuoteDurationSec to 3.2 and preserves valid pacing options', () => {
    expect(DEFAULT_SETTINGS.dailyQuoteDurationSec).toBe(3.2);
    const restored = normalizeScheduleState({
      courses: [],
      settings: {
        ...DEFAULT_SETTINGS,
        dailyQuoteDurationSec: 4.5,
      },
      initialized: true,
    });
    expect(restored.settings.dailyQuoteDurationSec).toBe(4.5);
  });

  it('computes semester Monday accurately from current week and finds nearest active week', () => {
    // 2026-12-16 is Wednesday; Week 15 -> 14 weeks earlier Monday = 2026-09-07
    expect(computeSemesterMondayFromCurrentWeek(15, new Date(2026, 11, 16))).toBe('2026-09-07');
    // Sunday edge case: 2026-12-20 is still Week 15 -> still 2026-09-07
    expect(computeSemesterMondayFromCurrentWeek(15, new Date(2026, 11, 20))).toBe('2026-09-07');
    // Cross-year edge case: 2027-01-04 (Monday) Week 18 -> 2026-09-07
    expect(computeSemesterMondayFromCurrentWeek(18, new Date(2027, 0, 4))).toBe('2026-09-07');

    expect(
      findNearestCourseWeek([{ weeks: [1, 2, 3, 16] }, { weeks: [5, 8] }], 18),
    ).toEqual({ minWeek: 1, maxWeek: 16, nearestWeek: 16 });
    expect(
      findNearestCourseWeek([{ weeks: [3, 4, 5] }], 1),
    ).toEqual({ minWeek: 3, maxWeek: 5, nearestWeek: 3 });
    expect(findNearestCourseWeek([], 1)).toBeNull();
  });
});
