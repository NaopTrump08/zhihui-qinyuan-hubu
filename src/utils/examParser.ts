import type { ExamItem, ExtractedWebPayload } from '../types/schedule';

const EXAM_COLORS = [
  '#DC2626',
  '#EA580C',
  '#D97706',
  '#0B7050',
  '#0891B2',
  '#2563EB',
  '#7C3AED',
  '#DB2777',
];

function pickExamColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return EXAM_COLORS[hash % EXAM_COLORS.length];
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function makeExamId(courseName: string, examDate: string, startTime: string): string {
  const key = `${courseName}|${examDate}|${startTime}`;
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `exam-${(h >>> 0).toString(36)}`;
}

interface ParsedDateTime {
  examDate: string;
  startTime: string;
  endTime: string;
}

function isValidCalendarDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

/**
 * 解析各类教务系统与通知中的考试日期与时间段：
 * - "2026-12-28 08:30~10:30"
 * - "2026-12-28(08:30-10:30)"
 * - "2026年12月28日 14:00至16:00"
 * - "2026/12/28 09:00-11:00"
 * - "12月28日 08:30-10:30"（自动补齐当前/临近年份，跨年 12 月导入 1 月考试自动推至次年）
 */
export function parseExamDateTimeText(
  raw: string,
  fallbackDateRaw?: string,
  referenceYear = new Date().getFullYear(),
  referenceNow = new Date(),
): ParsedDateTime | null {
  const combined = `${fallbackDateRaw || ''} ${raw || ''}`
    .replace(/\u00a0/g, ' ')
    .replace(/[：]/g, ':')
    .replace(/[～—–]/g, '~')
    .trim();

  if (!combined) return null;

  let examDate = '';
  const fullDateMatch = combined.match(
    /(20\d{2})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?/,
  );
  if (fullDateMatch) {
    const y = Number(fullDateMatch[1]);
    const m = Number(fullDateMatch[2]);
    const d = Number(fullDateMatch[3]);
    if (isValidCalendarDate(y, m, d)) {
      examDate = `${y}-${pad2(m)}-${pad2(d)}`;
    }
  } else {
    const shortDateMatch = combined.match(/(?:^|\s|第\d+周\s*)(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?/);
    if (shortDateMatch) {
      const m = Number(shortDateMatch[1]);
      const d = Number(shortDateMatch[2]);
      let inferredYear = referenceYear;
      // 跨年学期保护：若当前在 10-12 月而导入 1-3 月的无年份考试，自动归入次年
      if (referenceNow.getMonth() >= 9 && m <= 3) {
        inferredYear = referenceYear + 1;
      }
      if (isValidCalendarDate(inferredYear, m, d)) {
        examDate = `${inferredYear}-${pad2(m)}-${pad2(d)}`;
      }
    }
  }

  let startTime = '08:30';
  let endTime = '10:30';
  const timeRangeMatch = combined.match(
    /(\d{1,2}):(\d{2})\s*(?:~|-|至|到)\s*(\d{1,2}):(\d{2})/,
  );
  if (timeRangeMatch) {
    startTime = `${pad2(Number(timeRangeMatch[1]))}:${timeRangeMatch[2]}`;
    endTime = `${pad2(Number(timeRangeMatch[3]))}:${timeRangeMatch[4]}`;
  } else {
    const singleTimeMatch = combined.match(/(\d{1,2}):(\d{2})/);
    if (singleTimeMatch) {
      const sh = Number(singleTimeMatch[1]);
      const sm = Number(singleTimeMatch[2]);
      startTime = `${pad2(sh)}:${pad2(sm)}`;
      const endTotal = Math.min(23 * 60 + 55, sh * 60 + sm + 120);
      endTime = `${pad2(Math.floor(endTotal / 60))}:${pad2(endTotal % 60)}`;
    }
  }

  if (!examDate) return null;
  return { examDate, startTime, endTime };
}

function cleanCellText(el: Element): string {
  return (el.textContent || '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface ColumnMap {
  courseName: number;
  courseCode: number;
  examTime: number;
  examDate: number;
  location: number;
  campus: number;
  seatNumber: number;
  examType: number;
  teacher: number;
  note: number;
}

function detectHeaderColumns(headerCells: string[]): ColumnMap | null {
  const map: ColumnMap = {
    courseName: -1,
    courseCode: -1,
    examTime: -1,
    examDate: -1,
    location: -1,
    campus: -1,
    seatNumber: -1,
    examType: -1,
    teacher: -1,
    note: -1,
  };

  headerCells.forEach((raw, idx) => {
    const h = raw.replace(/\s+/g, '').toLowerCase();
    if (!h) return;
    if (map.courseName < 0 && /(课程名称|课程名|考试课程|考核课程|科目|课程)$/.test(h) && !/编号|代码|性质|类别/.test(h)) {
      map.courseName = idx;
    } else if (map.courseName < 0 && h.includes('课程') && !/编号|代码|性质|类别|学分|老师|教师/.test(h)) {
      map.courseName = idx;
    } else if (map.courseCode < 0 && /(课程编号|课程代码|课号)/.test(h)) {
      map.courseCode = idx;
    } else if (map.examDate < 0 && /(考试日期|考核日期|日期)$/.test(h)) {
      map.examDate = idx;
    } else if (map.examTime < 0 && /(考试时间|考核时间|时间安排|时间)$/.test(h)) {
      map.examTime = idx;
    } else if (map.location < 0 && /(考场|考试地点|考核地点|考场地点|教室|地点)/.test(h) && !/校区/.test(h)) {
      map.location = idx;
    } else if (map.campus < 0 && h.includes('校区')) {
      map.campus = idx;
    } else if (map.seatNumber < 0 && /(座位|座号)/.test(h)) {
      map.seatNumber = idx;
    } else if (map.examType < 0 && /(考试方式|考核方式|考试形式|考核形式|考试类型|开闭卷)/.test(h)) {
      map.examType = idx;
    } else if (map.teacher < 0 && /(教师|老师|主考|监考)/.test(h)) {
      map.teacher = idx;
    } else if (map.note < 0 && /(备注|场次|准考证|说明)/.test(h)) {
      map.note = idx;
    }
  });

  // 至少识别到课程名 +（时间/日期/考场之一）
  if (
    map.courseName >= 0 &&
    (map.examTime >= 0 || map.examDate >= 0 || map.location >= 0)
  ) {
    return map;
  }
  return null;
}

function parseTableRows(rows: string[][], source: ExamItem['source']): ExamItem[] {
  if (rows.length < 2) return [];
  let headerIdx = -1;
  let colMap: ColumnMap | null = null;

  for (let i = 0; i < Math.min(4, rows.length); i += 1) {
    const detected = detectHeaderColumns(rows[i]);
    if (detected) {
      headerIdx = i;
      colMap = detected;
      break;
    }
  }
  if (!colMap || headerIdx < 0) return [];

  const results: ExamItem[] = [];
  for (let r = headerIdx + 1; r < rows.length; r += 1) {
    const cells = rows[r];
    if (!cells || cells.length === 0) continue;
    const get = (idx: number) => (idx >= 0 && idx < cells.length ? cells[idx].trim() : '');

    const courseName = get(colMap.courseName);
    if (!courseName || /^(暂无|没有|未查到|无数据|课程名称|合计)/.test(courseName)) {
      continue;
    }

    const timeCell = get(colMap.examTime);
    const dateCell = get(colMap.examDate);
    let parsedDT = parseExamDateTimeText(timeCell, dateCell);
    if (!parsedDT) {
      // 兜底扫整行找日期与时间
      parsedDT = parseExamDateTimeText(cells.join(' '));
    }
    if (!parsedDT) continue;

    const location = get(colMap.location) || '待定考场';
    const campus = get(colMap.campus) || undefined;
    const seatNumber = get(colMap.seatNumber) || undefined;
    const examType = get(colMap.examType) || undefined;
    const teacher = get(colMap.teacher) || undefined;
    const courseCode = get(colMap.courseCode) || undefined;
    const note = get(colMap.note) || undefined;

    results.push({
      id: makeExamId(courseName, parsedDT.examDate, parsedDT.startTime),
      courseName,
      courseCode,
      examDate: parsedDT.examDate,
      startTime: parsedDT.startTime,
      endTime: parsedDT.endTime,
      location,
      campus,
      seatNumber,
      examType,
      teacher,
      note,
      color: pickExamColor(courseName),
      source,
    });
  }
  return results;
}

function parseExamsFromSingleHtml(html: string, source: ExamItem['source']): ExamItem[] {
  if (!html || typeof DOMParser === 'undefined') return [];
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const tables = Array.from(doc.querySelectorAll('table'));
  const collected: ExamItem[] = [];

  for (const table of tables) {
    const trs = Array.from(table.querySelectorAll('tr'));
    if (trs.length < 2) continue;
    const rows = trs.map((tr) =>
      Array.from(tr.querySelectorAll('th,td')).map((cell) => cleanCellText(cell)),
    );
    const parsed = parseTableRows(rows, source);
    if (parsed.length > 0) {
      collected.push(...parsed);
    }
  }
  return collected;
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  if (delimiter === '\t') {
    return line.split('\t').map((c) => c.trim());
  }
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/**
 * 解析粘贴的纯文本 / 强智教务复制表格 (TSV) / CSV / 通知行
 */
function parseExamsFromPlainText(text: string, source: ExamItem['source']): ExamItem[] {
  const lines = text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  // 1. 尝试 Tab 分隔（网页 Ctrl+A Ctrl+C 复制强智教务表格最常见格式）
  if (lines.some((l) => l.includes('\t'))) {
    const tabRows = lines.map((l) => splitDelimitedLine(l, '\t'));
    const fromTab = parseTableRows(tabRows, source);
    if (fromTab.length > 0) return fromTab;
  }

  // 2. 尝试 CSV 逗号分隔
  if (lines.some((l) => l.includes(','))) {
    const csvRows = lines.map((l) => splitDelimitedLine(l, ','));
    const fromCsv = parseTableRows(csvRows, source);
    if (fromCsv.length > 0) return fromCsv;
  }

  // 3. 逐行自由文本智能提取（例：高等数学A(上) 2026-12-28 08:30-10:30 教3-105 18座）
  const freeResults: ExamItem[] = [];
  for (const line of lines) {
    const dt = parseExamDateTimeText(line);
    if (!dt) continue;

    // 剥离日期和时间后提取课程名、地点与座位
    const stripped = line
      .replace(/20\d{2}\s*[-/.年]\s*\d{1,2}\s*[-/.月]\s*\d{1,2}\s*日?/g, ' | ')
      .replace(/\d{1,2}\s*月\s*\d{1,2}\s*日/g, ' | ')
      .replace(/\d{1,2}:\d{2}\s*(?:[~-]|至|到)\s*\d{1,2}:\d{2}/g, ' | ')
      .replace(/[()（）]/g, (m) => m);

    const seatPattern = /(?:座位号?|座号|第)\s*[:：]?\s*(\d{1,3})\s*(?:号座|号|座)?|(\d{1,3})\s*(?:号座|座)/;
    const seatMatch = line.match(seatPattern);
    const seatNumber = seatMatch ? (seatMatch[1] || seatMatch[2]) : undefined;

    const strippedWithoutSeat = seatMatch
      ? stripped.replace(new RegExp(seatPattern.source, 'g'), ' | ')
      : stripped;

    const tokens = strippedWithoutSeat
      .split(/[\t|,，]+|\s{2,}/)
      .map((t) => t.replace(/^\d+[.、]\s*/, '').trim())
      .filter((t) => t.length >= 2 && !/^(周[一二三四五六日天]|星期[一二三四五六日天]|第\d+周)$/.test(t));

    if (tokens.length === 0) continue;

    let courseName = tokens[0];
    let location = '待定考场';
    for (let i = 1; i < tokens.length; i += 1) {
      const tk = tokens[i];
      if (/(教\d|楼|室|馆|场|区|栋|\d{3,4}|机房|考场)/.test(tk)) {
        location = tk.replace(/^(考场|地点|教室)[:：]?\s*/, '').trim();
        break;
      }
    }
    if (location === '待定考场' && tokens.length >= 2) {
      location = tokens[1];
    }
    if (seatNumber) {
      location = location
        .replace(new RegExp(`\\s*(?:座位号?|座号|第)?\\s*[:：]?\\s*${seatNumber}\\s*(?:号座|号|座)?\\s*$`), '')
        .trim() || '待定考场';
    }

    // 若首段是单纯编号（如 010203），顺延取下一段作课程名
    if (/^[A-Za-z0-9_-]{5,}$/.test(courseName) && tokens.length >= 2) {
      courseName = tokens[1];
    }

    freeResults.push({
      id: makeExamId(courseName, dt.examDate, dt.startTime),
      courseName,
      examDate: dt.examDate,
      startTime: dt.startTime,
      endTime: dt.endTime,
      location,
      seatNumber,
      color: pickExamColor(courseName),
      source,
    });
  }

  return freeResults;
}

export function deduplicateAndSortExams(exams: ExamItem[]): ExamItem[] {
  const map = new Map<string, ExamItem>();
  for (const raw of exams) {
    if (!raw || !raw.courseName || !raw.examDate) continue;
    const key = `${raw.courseName.trim()}|${raw.examDate.trim()}|${(raw.startTime || '').trim()}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        ...raw,
        id: raw.id || makeExamId(raw.courseName, raw.examDate, raw.startTime || '08:30'),
        courseName: raw.courseName.trim(),
        examDate: raw.examDate.trim(),
        startTime: raw.startTime || '08:30',
        endTime: raw.endTime || '10:30',
        location: (raw.location || '待定考场').trim(),
        color: raw.color || pickExamColor(raw.courseName),
      });
    } else {
      map.set(key, {
        ...existing,
        location: existing.location === '待定考场' && raw.location ? raw.location : existing.location,
        seatNumber: existing.seatNumber || raw.seatNumber,
        campus: existing.campus || raw.campus,
        examType: existing.examType || raw.examType,
        teacher: existing.teacher || raw.teacher,
        note: existing.note || raw.note,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const ka = `${a.examDate} ${a.startTime}`;
    const kb = `${b.examDate} ${b.startTime}`;
    return ka.localeCompare(kb);
  });
}

/**
 * 统一入口：支持提取脚本 JSON、完整 HTML、TSV/CSV 表格与纯文本通知
 */
export function parseExamSchedule(
  rawInput: string,
  source: ExamItem['source'] = 'html',
): ExamItem[] {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return [];

  let collected: ExamItem[] = [];

  // 1. JSON payload（来自内置教务浏览器一键提取）
  if (trimmed.startsWith('{')) {
    try {
      const payload = JSON.parse(trimmed) as Partial<ExtractedWebPayload>;
      if (Array.isArray(payload.htmlParts)) {
        for (const part of payload.htmlParts) {
          if (typeof part === 'string') {
            collected.push(...parseExamsFromSingleHtml(part, source));
          }
        }
      }
    } catch {
      // fall through
    }
  }

  // 2. HTML 表格
  if (collected.length === 0 && /<table|<tr|<td/i.test(trimmed)) {
    collected.push(...parseExamsFromSingleHtml(trimmed, source));
  }

  // 3. 纯文本 / TSV / CSV
  if (collected.length === 0) {
    collected.push(...parseExamsFromPlainText(trimmed, source === 'html' ? 'text' : source));
  }

  return deduplicateAndSortExams(collected);
}

export function getExamCountdownStatus(
  exam: ExamItem,
  now = new Date(),
): {
  status: 'upcoming' | 'ongoing' | 'finished';
  daysLeft: number;
  label: string;
} {
  const [y, m, d] = exam.examDate.split('-').map(Number);
  const [sh, sm] = (exam.startTime || '08:30').split(':').map(Number);
  const [eh, em] = (exam.endTime || '10:30').split(':').map(Number);

  const safeY = Number.isFinite(y) ? y : now.getFullYear();
  const safeM = Number.isFinite(m) ? m : 1;
  const safeD = Number.isFinite(d) ? d : 1;
  const safeSh = Number.isFinite(sh) ? sh : 8;
  const safeSm = Number.isFinite(sm) ? sm : 0;
  const safeEh = Number.isFinite(eh) ? eh : 10;
  const safeEm = Number.isFinite(em) ? em : 0;

  const startDt = new Date(safeY, safeM - 1, safeD, safeSh, safeSm, 0);
  const endDt = new Date(safeY, safeM - 1, safeD, safeEh, safeEm, 0);

  if (now.getTime() > endDt.getTime()) {
    return { status: 'finished', daysLeft: -1, label: '已结束' };
  }
  if (now.getTime() >= startDt.getTime()) {
    const minsLeft = Math.max(1, Math.ceil((endDt.getTime() - now.getTime()) / 60_000));
    return { status: 'ongoing', daysLeft: 0, label: `考试中 · 剩${minsLeft}分` };
  }

  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const examMid = new Date(startDt.getFullYear(), startDt.getMonth(), startDt.getDate());
  const daysLeft = Math.round((examMid.getTime() - todayMid.getTime()) / (24 * 3600 * 1000));

  if (daysLeft <= 0) {
    const minsUntil = Math.max(1, Math.ceil((startDt.getTime() - now.getTime()) / 60_000));
    if (minsUntil < 60) {
      return { status: 'upcoming', daysLeft: 0, label: `${minsUntil}分钟后开考` };
    }
    const hrs = Math.floor(minsUntil / 60);
    return { status: 'upcoming', daysLeft: 0, label: `今天 · ${hrs}小时后` };
  }
  if (daysLeft === 1) {
    return { status: 'upcoming', daysLeft: 1, label: '明天考试' };
  }
  return { status: 'upcoming', daysLeft, label: `还有 ${daysLeft} 天` };
}

function escapeIcs(text: string): string {
  return (text || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

export function buildExamIcsEvents(exams: ExamItem[], leadMinutes = 30): string[] {
  const lines: string[] = [];
  const safeLead = Math.max(5, Math.min(1440, leadMinutes || 30));

  for (const ex of exams) {
    const dateCompact = ex.examDate.replace(/-/g, '');
    if (!/^\d{8}$/.test(dateCompact)) continue;
    const startCompact = `${(ex.startTime || '08:30').replace(':', '')}00`;
    const endCompact = `${(ex.endTime || '10:30').replace(':', '')}00`;
    const loc = [ex.campus, ex.location, ex.seatNumber ? `座位 ${ex.seatNumber}` : '']
      .filter(Boolean)
      .join(' · ');
    const desc = [
      ex.examType ? `考核方式：${ex.examType}` : '',
      ex.teacher ? `教师：${ex.teacher}` : '',
      ex.courseCode ? `课程编号：${ex.courseCode}` : '',
      ex.note ? `备注：${ex.note}` : '',
    ]
      .filter(Boolean)
      .join(' | ');

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${ex.id}@zhihui-qinyuan.hubu`);
    lines.push(`SUMMARY:${escapeIcs(`【考试】${ex.courseName}`)}`);
    lines.push(`DTSTART;TZID=Asia/Shanghai:${dateCompact}T${startCompact}`);
    lines.push(`DTEND;TZID=Asia/Shanghai:${dateCompact}T${endCompact}`);
    if (loc) lines.push(`LOCATION:${escapeIcs(loc)}`);
    if (desc) lines.push(`DESCRIPTION:${escapeIcs(desc)}`);
    lines.push('BEGIN:VALARM');
    lines.push('ACTION:DISPLAY');
    lines.push(`TRIGGER:-PT${safeLead}M`);
    lines.push(`DESCRIPTION:${escapeIcs(`距离「${ex.courseName}」开考还有 ${safeLead} 分钟，考场：${loc || '请确认'}`)}`);
    lines.push('END:VALARM');
    lines.push('END:VEVENT');
  }
  return lines;
}

export function sortExamsForDisplay(exams: ExamItem[], now = new Date()): ExamItem[] {
  return [...exams].sort((a, b) => {
    const sa = getExamCountdownStatus(a, now).status;
    const sb = getExamCountdownStatus(b, now).status;
    const rank = (s: 'ongoing' | 'upcoming' | 'finished') =>
      s === 'ongoing' ? 0 : s === 'upcoming' ? 1 : 2;
    const diff = rank(sa) - rank(sb);
    if (diff !== 0) return diff;
    const ka = `${a.examDate} ${a.startTime}`;
    const kb = `${b.examDate} ${b.startTime}`;
    // 未考/考试中按时间升序；已结束按时间降序（最近刚考完的在前）
    return sa === 'finished' ? kb.localeCompare(ka) : ka.localeCompare(kb);
  });
}

export function exportExamsToIcs(exams: ExamItem[], leadMinutes = 30): string {
  const events = buildExamIcsEvents(exams, leadMinutes);
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Zhihui Qinyuan//HUBU Exam Schedule//CN',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:智慧琴园期末考试安排',
    'X-WR-TIMEZONE:Asia/Shanghai',
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Shanghai',
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:+0800',
    'TZOFFSETTO:+0800',
    'TZNAME:CST',
    'END:STANDARD',
    'END:VTIMEZONE',
    ...events,
    'END:VCALENDAR',
  ].join('\r\n');
}
