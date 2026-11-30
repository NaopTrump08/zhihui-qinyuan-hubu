import { BELL_SCHEDULE_PRESETS } from '../constants/hubuPresets';
import type { BellPeriod } from '../types/schedule';

/**
 * v1.3.2 及更早内置的 12 节推算表。只在本地作息与这两张表逐节相同时升级到本科生院 11 节。
 * 任一节被改过就视为用户自定义，原样保留。
 */
export const LEGACY_HUBU_STANDARD_PERIODS: BellPeriod[] = [
  { section: 1, startTime: '08:00', endTime: '08:45', periodGroup: 'morning' },
  { section: 2, startTime: '08:55', endTime: '09:40', periodGroup: 'morning' },
  { section: 3, startTime: '10:00', endTime: '10:45', periodGroup: 'morning' },
  { section: 4, startTime: '10:55', endTime: '11:40', periodGroup: 'morning' },
  { section: 5, startTime: '14:00', endTime: '14:45', periodGroup: 'afternoon' },
  { section: 6, startTime: '14:55', endTime: '15:40', periodGroup: 'afternoon' },
  { section: 7, startTime: '16:00', endTime: '16:45', periodGroup: 'afternoon' },
  { section: 8, startTime: '16:55', endTime: '17:40', periodGroup: 'afternoon' },
  { section: 9, startTime: '19:00', endTime: '19:45', periodGroup: 'evening' },
  { section: 10, startTime: '19:50', endTime: '20:35', periodGroup: 'evening' },
  { section: 11, startTime: '20:45', endTime: '21:30', periodGroup: 'evening' },
  { section: 12, startTime: '21:35', endTime: '22:20', periodGroup: 'evening' },
];

export const LEGACY_HUBU_SUMMER_PERIODS: BellPeriod[] = [
  { section: 1, startTime: '08:00', endTime: '08:45', periodGroup: 'morning' },
  { section: 2, startTime: '08:55', endTime: '09:40', periodGroup: 'morning' },
  { section: 3, startTime: '10:00', endTime: '10:45', periodGroup: 'morning' },
  { section: 4, startTime: '10:55', endTime: '11:40', periodGroup: 'morning' },
  { section: 5, startTime: '14:30', endTime: '15:15', periodGroup: 'afternoon' },
  { section: 6, startTime: '15:25', endTime: '16:10', periodGroup: 'afternoon' },
  { section: 7, startTime: '16:30', endTime: '17:15', periodGroup: 'afternoon' },
  { section: 8, startTime: '17:25', endTime: '18:10', periodGroup: 'afternoon' },
  { section: 9, startTime: '19:00', endTime: '19:45', periodGroup: 'evening' },
  { section: 10, startTime: '19:50', endTime: '20:35', periodGroup: 'evening' },
  { section: 11, startTime: '20:45', endTime: '21:30', periodGroup: 'evening' },
  { section: 12, startTime: '21:35', endTime: '22:20', periodGroup: 'evening' },
];

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function bellPeriodsEqual(
  left: BellPeriod[] | undefined,
  right: BellPeriod[] | undefined,
): boolean {
  if (!left || !right || left.length !== right.length) return false;
  return left.every((period, index) => {
    const other = right[index];
    return (
      period.section === other.section &&
      period.startTime === other.startTime &&
      period.endTime === other.endTime &&
      period.periodGroup === other.periodGroup
    );
  });
}

function isValidBellSchedule(list: BellPeriod[] | undefined): list is BellPeriod[] {
  if (!Array.isArray(list) || list.length < 1 || list.length > 16) return false;
  return list.every(
    (period) =>
      period &&
      Number.isInteger(period.section) &&
      period.section >= 1 &&
      TIME_RE.test(period.startTime) &&
      TIME_RE.test(period.endTime) &&
      (period.periodGroup === 'morning' ||
        period.periodGroup === 'afternoon' ||
        period.periodGroup === 'evening'),
  );
}

function clonePeriods(list: BellPeriod[]): BellPeriod[] {
  return list.map((period) => ({ ...period }));
}

/**
 * 未改过的内置 12 节表升级为本科生院秋令/夏令 11 节。
 * 已经改过任何一节的作息保持原样，并记为自定义，避免以后被官方表覆盖。
 */
export function resolveStoredBellSchedule(
  presetId: string | undefined,
  stored: BellPeriod[] | undefined,
): { bellPresetId: string; bellSchedule: BellPeriod[] } {
  const autumn = BELL_SCHEDULE_PRESETS[0];
  const summer = BELL_SCHEDULE_PRESETS[1];

  if (bellPeriodsEqual(stored, LEGACY_HUBU_STANDARD_PERIODS)) {
    return { bellPresetId: autumn.id, bellSchedule: clonePeriods(autumn.periods) };
  }
  if (bellPeriodsEqual(stored, LEGACY_HUBU_SUMMER_PERIODS)) {
    return { bellPresetId: summer.id, bellSchedule: clonePeriods(summer.periods) };
  }
  if (bellPeriodsEqual(stored, autumn.periods)) {
    return { bellPresetId: autumn.id, bellSchedule: clonePeriods(autumn.periods) };
  }
  if (bellPeriodsEqual(stored, summer.periods)) {
    return { bellPresetId: summer.id, bellSchedule: clonePeriods(summer.periods) };
  }
  if (isValidBellSchedule(stored)) {
    const keptId =
      !presetId || presetId === autumn.id || presetId === summer.id ? 'custom' : presetId;
    return { bellPresetId: keptId, bellSchedule: clonePeriods(stored) };
  }

  const fallback = BELL_SCHEDULE_PRESETS.find((preset) => preset.id === presetId) || autumn;
  return { bellPresetId: fallback.id, bellSchedule: clonePeriods(fallback.periods) };
}
