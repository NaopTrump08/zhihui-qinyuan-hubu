import type { BellPeriod } from '../types/schedule';

export function hhmmToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return Math.max(0, Math.min(1439, h * 60 + m));
}

export function minutesToHhmm(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * 计算单节课的课时长度（分钟）
 */
export function getPeriodDuration(period: BellPeriod): number {
  return Math.max(5, hhmmToMinutes(period.endTime) - hhmmToMinutes(period.startTime));
}

/**
 * 获取同一时间段（上午/下午/晚间）内紧邻下一节的课间休息时长（分钟），跨大段返回 null
 */
export function getBreakAfterPeriod(periods: BellPeriod[], section: number): number | null {
  const idx = periods.findIndex((p) => p.section === section);
  if (idx < 0 || idx >= periods.length - 1) return null;
  const curr = periods[idx];
  const next = periods[idx + 1];
  if (curr.periodGroup !== next.periodGroup) return null;
  return Math.max(0, hhmmToMinutes(next.startTime) - hhmmToMinutes(curr.endTime));
}

/**
 * 修改指定节次的课时长度（分钟），可选同大段后续节次顺延保持各自课间
 */
export function updatePeriodDuration(
  periods: BellPeriod[],
  section: number,
  durationMins: number,
  cascadeSameGroup = true,
): BellPeriod[] {
  const idx = periods.findIndex((p) => p.section === section);
  if (idx < 0) return periods;

  const safeDur = Math.max(5, Math.min(240, Math.round(durationMins) || 5));
  const original = periods.map((p) => ({ ...p }));

  // 若需要顺延，提前记录原课间及后续节次时长
  const durations = periods.map((p) => getPeriodDuration(p));
  const breaks = periods.map((p, i) =>
    i < periods.length - 1
      ? Math.max(0, hhmmToMinutes(periods[i + 1].startTime) - hhmmToMinutes(p.endTime))
      : 0,
  );

  const startMins = hhmmToMinutes(original[idx].startTime);
  original[idx].endTime = minutesToHhmm(startMins + safeDur);

  if (!cascadeSameGroup) return original;

  const group = original[idx].periodGroup;
  for (let i = idx + 1; i < original.length; i += 1) {
    if (original[i].periodGroup !== group) break;
    const prevEnd = hhmmToMinutes(original[i - 1].endTime);
    const nextStart = prevEnd + breaks[i - 1];
    const nextEnd = nextStart + durations[i];
    original[i].startTime = minutesToHhmm(nextStart);
    original[i].endTime = minutesToHhmm(nextEnd);
  }
  return original;
}

/**
 * 修改指定节次与下一节之间的课间时长（分钟），可选同大段后续节次顺延
 */
export function updateBreakDuration(
  periods: BellPeriod[],
  afterSection: number,
  breakMins: number,
  cascadeSameGroup = true,
): BellPeriod[] {
  const idx = periods.findIndex((p) => p.section === afterSection);
  if (idx < 0 || idx >= periods.length - 1) return periods;
  if (periods[idx].periodGroup !== periods[idx + 1].periodGroup) return periods;

  const safeBreak = Math.max(0, Math.min(180, Math.round(breakMins) || 0));
  const durations = periods.map((p) => getPeriodDuration(p));
  const breaks = periods.map((p, i) =>
    i < periods.length - 1
      ? Math.max(0, hhmmToMinutes(periods[i + 1].startTime) - hhmmToMinutes(p.endTime))
      : 0,
  );
  breaks[idx] = safeBreak;

  const next = periods.map((p) => ({ ...p }));
  const group = next[idx].periodGroup;
  const limit = cascadeSameGroup ? next.length : idx + 2;

  for (let i = idx + 1; i < Math.min(next.length, limit); i += 1) {
    if (next[i].periodGroup !== group) break;
    const prevEnd = hhmmToMinutes(next[i - 1].endTime);
    const nextStart = prevEnd + breaks[i - 1];
    const nextEnd = nextStart + durations[i];
    next[i].startTime = minutesToHhmm(nextStart);
    next[i].endTime = minutesToHhmm(nextEnd);
  }
  return next;
}

/**
 * 直接修改某一节的上课或下课时刻；改上课时若开启顺延会保持该节课时并后推同段后续节次
 */
export function updatePeriodClockTime(
  periods: BellPeriod[],
  section: number,
  field: 'startTime' | 'endTime',
  hhmm: string,
  cascadeSameGroup = true,
): BellPeriod[] {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return periods;
  const idx = periods.findIndex((p) => p.section === section);
  if (idx < 0) return periods;

  const durations = periods.map((p) => getPeriodDuration(p));
  const breaks = periods.map((p, i) =>
    i < periods.length - 1
      ? Math.max(0, hhmmToMinutes(periods[i + 1].startTime) - hhmmToMinutes(p.endTime))
      : 0,
  );

  const next = periods.map((p) => ({ ...p }));
  if (field === 'startTime') {
    const newStart = hhmmToMinutes(hhmm);
    const oldEnd = hhmmToMinutes(next[idx].endTime);
    next[idx].startTime = minutesToHhmm(newStart);
    if (cascadeSameGroup) {
      next[idx].endTime = minutesToHhmm(newStart + durations[idx]);
    } else if (oldEnd < newStart + 5) {
      next[idx].endTime = minutesToHhmm(newStart + 5);
    }
  } else {
    const startMins = hhmmToMinutes(next[idx].startTime);
    const rawEnd = hhmmToMinutes(hhmm);
    next[idx].endTime = minutesToHhmm(Math.max(startMins + 5, rawEnd));
  }

  if (!cascadeSameGroup) return next;

  const group = next[idx].periodGroup;
  for (let i = idx + 1; i < next.length; i += 1) {
    if (next[i].periodGroup !== group) break;
    const prevEnd = hhmmToMinutes(next[i - 1].endTime);
    const nextStart = prevEnd + breaks[i - 1];
    const nextEnd = nextStart + durations[i];
    next[i].startTime = minutesToHhmm(nextStart);
    next[i].endTime = minutesToHhmm(nextEnd);
  }
  return next;
}

/**
 * 按湖大作息结构生成全天节次：上午 4 节、下午 4 节、晚间 3 节。
 * 第 2 节与第 6 节后使用大课间，同段其余课间使用常规课间。
 * 晚间只有 3 节，与本科生院公告一致，不推算第 12 节。
 */
export function generateBatchBellSchedule(opts: {
  periodMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  morningStart: string;
  afternoonStart: string;
  eveningStart: string;
}): BellPeriod[] {
  const periodLen = Math.max(5, Math.min(240, Math.round(opts.periodMinutes) || 45));
  const shortBreak = Math.max(0, Math.min(180, Math.round(opts.shortBreakMinutes) || 0));
  const longBreak = Math.max(0, Math.min(180, Math.round(opts.longBreakMinutes) || 0));

  const result: BellPeriod[] = [];
  const groups: Array<{
    group: BellPeriod['periodGroup'];
    count: number;
    anchorTime: string;
    longBreakAfter?: number;
  }> = [
    { group: 'morning', count: 4, anchorTime: opts.morningStart, longBreakAfter: 2 },
    { group: 'afternoon', count: 4, anchorTime: opts.afternoonStart, longBreakAfter: 6 },
    { group: 'evening', count: 3, anchorTime: opts.eveningStart },
  ];

  let section = 1;
  for (const g of groups) {
    let cursor = hhmmToMinutes(g.anchorTime);
    for (let offset = 0; offset < g.count; offset += 1) {
      const startTime = minutesToHhmm(cursor);
      const endTime = minutesToHhmm(cursor + periodLen);
      result.push({
        section,
        startTime,
        endTime,
        periodGroup: g.group,
      });
      const brk = section === g.longBreakAfter ? longBreak : shortBreak;
      cursor += periodLen + brk;
      section += 1;
    }
  }

  return result;
}
