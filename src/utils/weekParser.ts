/**
 * 解析中文高校课表常见周次表达式，支持：
 * - "1-16(周)" / "1-16周" / "1-16"
 * - "1-15(单周)" / "1-15单" / "1-15(单)"
 * - "2-16(双周)" / "2-16双" / "2-16(双)"
 * - "1-8,10-16(周)" / "1-5单,7-15(周)" / "3,5,7周"
 */
export function parseWeekExpression(expr: string, maxWeek = 30): number[] {
  if (!expr) return [];

  // 去掉节次括号如 [01-02节] 或 (01-02节)
  let cleaned = expr
    .replace(/\[[^\]]*节[^\]]*\]/g, ' ')
    .replace(/\([^)]*节[^)]*\)/g, ' ')
    .replace(/（[^）]*节[^）]*）/g, ' ')
    .trim();

  // 全局单双周标记（如 "1-15(单周)" 或 "2-16双"）
  const globalParity: 'all' | 'odd' | 'even' =
    /单/.test(cleaned) && !/双/.test(cleaned) && !/,/.test(cleaned)
      ? 'odd'
      : /双/.test(cleaned) && !/单/.test(cleaned) && !/,/.test(cleaned)
        ? 'even'
        : 'all';

  cleaned = cleaned
    .replace(/第/g, '')
    .replace(/周次[:：]?/g, '')
    .replace(/[\[\]()（）]/g, ' ')
    .replace(/[，、;；]/g, ',');

  const result = new Set<number>();
  const segments = cleaned.split(',').map((s) => s.trim()).filter(Boolean);

  for (const seg of segments) {
    const segOdd = /单/.test(seg) || globalParity === 'odd';
    const segEven = /双/.test(seg) || globalParity === 'even';
    const numericPart = seg.replace(/[^\d\-–~]/g, '');
    if (!numericPart) continue;

    const rangeMatch = numericPart.match(/^(\d+)[\-–~]+(\d+)$/);
    if (rangeMatch) {
      let start = Number(rangeMatch[1]);
      let end = Number(rangeMatch[2]);
      if (start > end) [start, end] = [end, start];
      start = Math.max(1, start);
      end = Math.min(maxWeek, end);
      for (let w = start; w <= end; w += 1) {
        if (segOdd && !segEven && w % 2 === 0) continue;
        if (segEven && !segOdd && w % 2 === 1) continue;
        result.add(w);
      }
    } else {
      const singleMatches = numericPart.match(/\d+/g);
      if (singleMatches) {
        for (const numStr of singleMatches) {
          const w = Number(numStr);
          if (w >= 1 && w <= maxWeek) {
            result.add(w);
          }
        }
      }
    }
  }

  return Array.from(result).sort((a, b) => a - b);
}

/**
 * 将周次数组格式化为紧凑可读文案，例如 [1,2,3,4,6,8] -> "1-4, 6, 8周"
 */
export function formatWeeksCompact(weeks: number[]): string {
  if (!weeks || weeks.length === 0) return '未设置周次';
  const sorted = Array.from(new Set(weeks)).sort((a, b) => a - b);

  // 检查是否纯连续单周或纯连续双周
  if (sorted.length >= 3) {
    const allOdd = sorted.every((w) => w % 2 === 1);
    const allEven = sorted.every((w) => w % 2 === 0);
    const isStepTwo = sorted.every((w, idx) => idx === 0 || w - sorted[idx - 1] === 2);
    if (isStepTwo && (allOdd || allEven)) {
      return `${sorted[0]}-${sorted[sorted.length - 1]}${allOdd ? '单' : '双'}周`;
    }
  }

  const parts: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];

  for (let i = 1; i <= sorted.length; i += 1) {
    const cur = sorted[i];
    if (cur === prev + 1) {
      prev = cur;
    } else {
      parts.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = cur;
      prev = cur;
    }
  }

  return `${parts.join(', ')}周`;
}

/**
 * 根据开学第一周周一（YYYY-MM-DD）自动推算当前教学周
 */
export function calculateCurrentWeek(
  semesterStartMonday: string,
  now: Date = new Date(),
  maxWeeks = 20,
): number {
  const parsed = semesterStartMonday.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!parsed) return 1;

  const startDate = new Date(
    Number(parsed[1]),
    Number(parsed[2]) - 1,
    Number(parsed[3]),
    0,
    0,
    0,
    0,
  );
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.floor(
    (todayMidnight.getTime() - startDate.getTime()) / (24 * 60 * 60 * 1000),
  );

  if (diffDays < 0) return 1;
  const week = Math.floor(diffDays / 7) + 1;
  return Math.min(Math.max(week, 1), maxWeeks);
}

/**
 * 获取指定教学周周一至周日的日期数组
 */
export function getWeekDates(semesterStartMonday: string, weekNumber: number): Date[] {
  const parsed = semesterStartMonday.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const base = parsed
    ? new Date(Number(parsed[1]), Number(parsed[2]) - 1, Number(parsed[3]))
    : new Date();
  const monday = new Date(base.getTime() + (weekNumber - 1) * 7 * 24 * 60 * 60 * 1000);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday.getTime());
    d.setDate(monday.getDate() + i);
    return d;
  });
}

export function getIsoDayOfWeek(date: Date = new Date()): 1 | 2 | 3 | 4 | 5 | 6 | 7 {
  const day = date.getDay();
  return (day === 0 ? 7 : day) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
}

/**
 * 已知「今天处于第 targetWeek 周」，精确反推本学期第一周周一（YYYY-MM-DD）
 */
export function computeSemesterMondayFromCurrentWeek(
  targetWeek: number,
  now: Date = new Date(),
): string {
  const safeWeek = Math.max(1, Math.min(30, Math.round(targetWeek || 1)));
  const isoDay = getIsoDayOfWeek(now);
  const offsetDays = (isoDay - 1) + (safeWeek - 1) * 7;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offsetDays);
  const yyyy = monday.getFullYear();
  const mm = String(monday.getMonth() + 1).padStart(2, '0');
  const dd = String(monday.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * 查找所有课程分布的最小周、最大周，以及距离 selectedWeek 最近的有课周（优先向未来靠拢）
 */
export function findNearestCourseWeek(
  courses: Array<{ weeks: number[] }>,
  selectedWeek: number,
): { minWeek: number; maxWeek: number; nearestWeek: number } | null {
  const weekSet = new Set<number>();
  for (const c of courses) {
    for (const w of c.weeks || []) {
      if (Number.isInteger(w) && w >= 1) weekSet.add(w);
    }
  }
  if (weekSet.size === 0) return null;
  const sorted = Array.from(weekSet).sort((a, b) => a - b);
  const minWeek = sorted[0];
  const maxWeek = sorted[sorted.length - 1];
  let nearestWeek = sorted[0];
  let bestDist = Math.abs(nearestWeek - selectedWeek);
  for (const w of sorted) {
    const dist = Math.abs(w - selectedWeek);
    if (dist < bestDist || (dist === bestDist && w > nearestWeek)) {
      bestDist = dist;
      nearestWeek = w;
    }
  }
  return { minWeek, maxWeek, nearestWeek };
}
