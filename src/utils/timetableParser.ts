import { COURSE_COLOR_PALETTE } from '../constants/hubuPresets';
import type { BellPeriod, CourseItem, DayOfWeek, ExtractedWebPayload } from '../types/schedule';
import { formatWeeksCompact, parseWeekExpression } from './weekParser';

/**
 * 生成稳定的课程卡片配色（同一门课程名称始终保持相同颜色）
 */
export function pickCourseColor(courseName: string): string {
  let hash = 0;
  for (let i = 0; i < courseName.length; i += 1) {
    hash = (hash * 31 + courseName.charCodeAt(i)) | 0;
  }
  const index = Math.abs(hash) % COURSE_COLOR_PALETTE.length;
  return COURSE_COLOR_PALETTE[index];
}

function makeCourseId(prefix = 'c'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * 强智教务系统页面一键提取脚本（可在桌面浏览器控制台/书签栏中执行，支持穿透同源 iframe）
 */
export const BOOKMARKLET_EXTRACTOR_SCRIPT = `(() => {
  const parts = [];
  const collect = (win) => {
    try {
      if (win.document && win.document.documentElement) {
        parts.push(win.document.documentElement.outerHTML);
      }
      for (let i = 0; i < win.frames.length; i++) {
        collect(win.frames[i]);
      }
    } catch (e) {}
  };
  collect(window);
  const payload = JSON.stringify({
    url: location.href,
    title: document.title,
    htmlParts: parts
  });
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(payload)
      .then(() => alert('已复制湖大课表数据（含 ' + parts.length + ' 个页面层），请切回「琴园课表」粘贴导入！'))
      .catch(() => prompt('请全选复制以下课表数据并粘贴到「琴园课表」：', payload));
  } else {
    prompt('请全选复制以下课表数据并粘贴到「琴园课表」：', payload);
  }
})();`;

function extractSectionRange(text: string, fallbackRowIndex: number): [number, number] {
  const match = text.match(/\[(\d{1,2})\s*[-–~]\s*(\d{1,2})节?\]/) ||
    text.match(/(\d{1,2})\s*[-–~]\s*(\d{1,2})\s*节/);
  if (match) {
    const start = Math.max(1, Math.min(12, Number(match[1])));
    const end = Math.max(start, Math.min(12, Number(match[2])));
    return [start, end];
  }
  const singleMatch = text.match(/\[(\d{1,2})节\]/);
  if (singleMatch) {
    const sec = Math.max(1, Math.min(12, Number(singleMatch[1])));
    return [sec, sec];
  }
  const fallbackStart = Math.min(11, fallbackRowIndex * 2 + 1);
  const fallbackEnd = Math.min(12, fallbackStart + 1);
  return [fallbackStart, fallbackEnd];
}

function parseQiangzhiCellHtml(
  cellHtml: string,
  dayOfWeek: DayOfWeek,
  rowIndex: number,
  source: CourseItem['source'],
): CourseItem[] {
  const results: CourseItem[] = [];
  // 强智教务中同一格多门课常用 --------------------- 分隔
  const blocks = cellHtml
    .split(/-{5,}/)
    .map((b) => b.trim())
    .filter((b) => b.length > 0 && b !== '&nbsp;');

  for (const block of blocks) {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = block;

    const rawText = (wrapper.textContent || '').replace(/\u00a0/g, ' ').trim();
    if (!rawText) continue;

    let teacher = '';
    let location = '';
    let weekRaw = '';
    let sectionRaw = '';

    const fonts = Array.from(wrapper.querySelectorAll('font'));
    for (const f of fonts) {
      const titleAttr = (f.getAttribute('title') || '').trim();
      const val = (f.textContent || '').replace(/\u00a0/g, ' ').trim();
      if (!val) continue;
      if (/老师|教师/.test(titleAttr)) {
        teacher = val;
      } else if (/教室|地点|场地/.test(titleAttr)) {
        location = val;
      } else if (/周次|节次/.test(titleAttr)) {
        weekRaw = val;
        sectionRaw = val;
      }
    }

    // 通过将 <br> 替换为换行提取结构化文本行，寻找课程名与缺失字段
    const htmlWithNewlines = block.replace(/<br\s*\/?>/gi, '\n');
    const temp = document.createElement('div');
    temp.innerHTML = htmlWithNewlines;
    const lines = (temp.textContent || '')
      .replace(/\u00a0/g, ' ')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !/^-+$/.test(l));

    if (lines.length === 0) continue;

    let name = lines[0];
    // 去掉常见的强智课表前缀符号或通知标记
    name = name.replace(/^[★☆●◆]\s*/, '').trim();
    if (!name || name === teacher || name === weekRaw) continue;

    // 兜底提取未通过 font[title] 标注的字段
    for (let i = 1; i < lines.length; i += 1) {
      const line = lines[i];
      if (!weekRaw && (/\d+[-–~]\d+.*周/.test(line) || /\(周\)|\[.*节\]/.test(line))) {
        weekRaw = line;
        sectionRaw = line;
      } else if (!teacher && i === 1 && !/\d/.test(line) && line.length <= 12) {
        teacher = line;
      } else if (!location && line !== teacher && line !== weekRaw) {
        location = line;
      }
    }

    const weeks = parseWeekExpression(weekRaw || rawText);
    const [startSection, endSection] = extractSectionRange(
      sectionRaw || rawText,
      rowIndex,
    );

    results.push({
      id: makeCourseId('qz'),
      name,
      teacher: teacher || '待定',
      location: location || '见教务通知',
      dayOfWeek,
      startSection,
      endSection,
      weeks: weeks.length > 0 ? weeks : Array.from({ length: 16 }, (_, i) => i + 1),
      weekText: weekRaw || formatWeeksCompact(weeks),
      color: pickCourseColor(name),
      source,
    });
  }

  return results;
}

function parseQiangzhiDocument(doc: Document, source: CourseItem['source']): CourseItem[] {
  const table =
    doc.querySelector('#kbtable') ||
    doc.querySelector('table.kbcontent_table') ||
    doc.querySelector('table[id*="kb"]');
  if (!table) return [];

  const courses: CourseItem[] = [];
  const rows = Array.from(table.querySelectorAll('tr'));
  let sectionRowIndex = 0;

  for (const row of rows) {
    const cells = Array.from(row.querySelectorAll('td'));
    if (cells.length === 0) continue;

    // 强智课表一般每行有 1 个节次列 + 7 个星期列，或仅 7 个星期列
    const dayCells = cells.length >= 8 ? cells.slice(cells.length - 7) : cells.slice(0, 7);
    if (dayCells.length < 5) continue;

    let rowHadSlot = false;
    dayCells.forEach((td, colIdx) => {
      const dayOfWeek = (colIdx + 1) as DayOfWeek;
      if (dayOfWeek < 1 || dayOfWeek > 7) return;

      // 关键去重规则：强智页面同时存在隐藏/精简版的 div.kbcontent1 与完整版的 div.kbcontent
      // 必须优先精确选择 class 包含 kbcontent (非 kbcontent1) 的节点；仅在完全没有 kbcontent 时才回退 kbcontent1
      const allDivs = Array.from(td.querySelectorAll('div'));
      const fullDivs = allDivs.filter((div) => div.classList.contains('kbcontent'));
      const fallbackDivs = allDivs.filter((div) => div.classList.contains('kbcontent1'));
      const targetDivs = fullDivs.length > 0 ? fullDivs : fallbackDivs;

      if (targetDivs.length > 0) {
        rowHadSlot = true;
        for (const div of targetDivs) {
          courses.push(...parseQiangzhiCellHtml(div.innerHTML, dayOfWeek, sectionRowIndex, source));
        }
      } else if (td.querySelector('font[title]')) {
        rowHadSlot = true;
        courses.push(...parseQiangzhiCellHtml(td.innerHTML, dayOfWeek, sectionRowIndex, source));
      }
    });

    if (rowHadSlot) {
      sectionRowIndex += 1;
    }
  }

  return courses;
}

function parseZhengfangDocument(doc: Document, source: CourseItem['source']): CourseItem[] {
  const grid = doc.querySelector('#kbgrid_table_0') || doc.querySelector('.timetable_con');
  if (!grid) return [];

  const courses: CourseItem[] = [];
  const cells = Array.from(doc.querySelectorAll('td[id]'));
  for (const td of cells) {
    const idMatch = (td.getAttribute('id') || '').match(/^(\d)-(\d+)$/);
    if (!idMatch) continue;
    const dayOfWeek = Number(idMatch[1]) as DayOfWeek;
    const baseSection = Number(idMatch[2]);
    if (dayOfWeek < 1 || dayOfWeek > 7) continue;

    const items = Array.from(td.querySelectorAll('.timetable_con'));
    for (const item of items) {
      const titleEl = item.querySelector('.title') || item.querySelector('span');
      const name = (titleEl?.textContent || '').trim();
      if (!name) continue;
      const text = (item.textContent || '').replace(/\s+/g, ' ').trim();
      const weeks = parseWeekExpression(text);
      const secMatch = text.match(/\((\d{1,2})-(\d{1,2})节\)/);
      const startSection = secMatch ? Number(secMatch[1]) : baseSection;
      const endSection = secMatch ? Number(secMatch[2]) : Math.min(12, baseSection + 1);
      const locMatch = text.match(/上课地点[:：]\s*([^\s]+)/);
      const teacherMatch = text.match(/教师[:：]\s*([^\s]+)/);

      courses.push({
        id: makeCourseId('zf'),
        name,
        teacher: teacherMatch?.[1] || '待定',
        location: locMatch?.[1] || '见教务通知',
        dayOfWeek,
        startSection,
        endSection,
        weeks: weeks.length > 0 ? weeks : Array.from({ length: 16 }, (_, i) => i + 1),
        weekText: formatWeeksCompact(weeks),
        color: pickCourseColor(name),
        source,
      });
    }
  }
  return courses;
}

const WEEKDAY_MAP: Record<string, DayOfWeek> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  日: 7,
  天: 7,
};

/**
 * 通用文本兜底解析（支持用户从微信微门户「智慧琴园」手动复制的文本块）
 */
function parsePlainTextFallback(rawText: string, source: CourseItem['source']): CourseItem[] {
  const lines = rawText
    .replace(/<[^>]+>/g, '\n')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const courses: CourseItem[] = [];
  for (const line of lines) {
    // 例：高等数学 星期一 1-2节 1-16周 张三 教三302
    const dayMatch = line.match(/(?:星期|周)([一二三四五六日天])/);
    const secMatch = line.match(/(\d{1,2})\s*[-–~]\s*(\d{1,2})\s*节/);
    if (!dayMatch || !secMatch) continue;

    const dayOfWeek = WEEKDAY_MAP[dayMatch[1]];
    const startSection = Math.max(1, Math.min(12, Number(secMatch[1])));
    const endSection = Math.max(startSection, Math.min(12, Number(secMatch[2])));
    const weeks = parseWeekExpression(line);

    const tokens = line
      .replace(dayMatch[0], ' ')
      .replace(secMatch[0], ' ')
      .replace(/\d+[-–~]\d+.*周/g, ' ')
      .split(/[\s|/]+/)
      .filter(Boolean);

    if (tokens.length === 0) continue;
    const name = tokens[0];
    const teacher = tokens.length >= 2 ? tokens[1] : '待定';
    const location = tokens.length >= 3 ? tokens.slice(2).join(' ') : '见微门户';

    courses.push({
      id: makeCourseId('txt'),
      name,
      teacher,
      location,
      dayOfWeek,
      startSection,
      endSection,
      weeks: weeks.length > 0 ? weeks : Array.from({ length: 16 }, (_, i) => i + 1),
      weekText: formatWeeksCompact(weeks),
      color: pickCourseColor(name),
      source,
    });
  }

  return courses;
}

function deduplicateCourses(courses: CourseItem[]): CourseItem[] {
  const seen = new Set<string>();
  const result: CourseItem[] = [];
  for (const c of courses) {
    const key = [
      c.name,
      c.dayOfWeek,
      c.startSection,
      c.endSection,
      c.location,
      c.weeks.join(','),
    ].join('|');
    if (!seen.has(key)) {
      seen.add(key);
      result.push(c);
    }
  }
  return result;
}

const HEADER_DAY_REGEX = /(?:星期|周)([一二三四五六日天])/;

/**
 * 通用课表表格兜底解析（兼容改版强智/移动门户内嵌课表等无 #kbtable ID 的 HTML 表格）
 */
function parseGenericTableDocument(doc: Document, source: CourseItem['source']): CourseItem[] {
  const tables = Array.from(doc.querySelectorAll('table'));
  for (const table of tables) {
    const rows = Array.from(table.querySelectorAll('tr'));
    let dayColumnMap = new Map<number, DayOfWeek>();
    let headerRowIdx = -1;

    for (let r = 0; r < rows.length; r += 1) {
      const cols = Array.from(rows[r].querySelectorAll('th, td'));
      const candidate = new Map<number, DayOfWeek>();
      cols.forEach((cell, cIdx) => {
        const text = (cell.textContent || '').trim();
        const m = text.match(HEADER_DAY_REGEX);
        if (m && WEEKDAY_MAP[m[1]]) {
          candidate.set(cIdx, WEEKDAY_MAP[m[1]]);
        }
      });
      if (candidate.size >= 5) {
        dayColumnMap = candidate;
        headerRowIdx = r;
        break;
      }
    }

    if (dayColumnMap.size < 5 || headerRowIdx < 0) continue;

    const courses: CourseItem[] = [];
    let sectionRowIdx = 0;
    for (let r = headerRowIdx + 1; r < rows.length; r += 1) {
      const cells = Array.from(rows[r].querySelectorAll('td, th'));
      if (cells.length === 0) continue;

      let rowHasSlot = false;
      dayColumnMap.forEach((dayOfWeek, colIdx) => {
        const cell = cells[colIdx];
        if (!cell) return;
        const txt = (cell.textContent || '').replace(/\u00a0/g, ' ').trim();
        if (!txt || txt.length < 2) return;
        if (!HEADER_DAY_REGEX.test(txt)) {
          rowHasSlot = true;
          courses.push(...parseQiangzhiCellHtml(cell.innerHTML, dayOfWeek, sectionRowIdx, source));
        }
      });

      if (rowHasSlot || /\d|第.*节|上午|下午|晚上/.test(cells[0]?.textContent || '')) {
        sectionRowIdx += 1;
      }
    }

    if (courses.length > 0) {
      return courses;
    }
  }
  return [];
}

/**
 * 解析湖大教务 HTML、内置浏览器提取 JSON ({ htmlParts }) 或复制的纯文本课表
 */
export function parseHubuHtmlTimetable(
  rawInput: string,
  source: CourseItem['source'] = 'html',
): CourseItem[] {
  let trimmed = rawInput.trim();
  if (!trimmed) return [];

  // 解包被二次 JSON.stringify 转义的字符串（常见于 WebView evaluateJavascript 返回值）
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const unwrapped = JSON.parse(trimmed);
      if (typeof unwrapped === 'string') {
        trimmed = unwrapped.trim();
      }
    } catch {
      // ignore
    }
  }

  let htmlParts: string[] = [trimmed];
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as ExtractedWebPayload;
      if (Array.isArray(parsed.htmlParts) && parsed.htmlParts.length > 0) {
        htmlParts = parsed.htmlParts;
      }
    } catch {
      // 非 JSON，按常规 HTML/文本继续处理
    }
  }

  const domParser = new DOMParser();
  const collected: CourseItem[] = [];

  for (const part of htmlParts) {
    const doc = domParser.parseFromString(part, 'text/html');
    const qzCourses = parseQiangzhiDocument(doc, source);
    if (qzCourses.length > 0) {
      collected.push(...qzCourses);
      continue;
    }
    const zfCourses = parseZhengfangDocument(doc, source);
    if (zfCourses.length > 0) {
      collected.push(...zfCourses);
      continue;
    }
    const genericCourses = parseGenericTableDocument(doc, source);
    if (genericCourses.length > 0) {
      collected.push(...genericCourses);
    }
  }

  if (collected.length > 0) {
    return deduplicateCourses(collected);
  }

  return deduplicateCourses(parsePlainTextFallback(trimmed, source));
}

function splitCsvRow(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function decodeCsvBuffer(bufferOrText: ArrayBuffer | string): string {
  if (typeof bufferOrText === 'string') return bufferOrText;
  const bytes = new Uint8Array(bufferOrText);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('gb18030').decode(bytes);
  }
}

/**
 * 解析 WakeUp 课程表兼容格式 CSV（支持 UTF-8 与 Windows Excel 保存的 GBK/GB18030 编码）
 * 标准表头：课程名称,星期,开始节数,结束节数,老师,地点,周数
 */
export function parseCsvTimetable(bufferOrText: ArrayBuffer | string): CourseItem[] {
  const raw = decodeCsvBuffer(bufferOrText).replace(/^\uFEFF/, '');
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  const headerCells = splitCsvRow(lines[0]).map((h) => h.replace(/\s+/g, '').toLowerCase());
  const hasHeader = headerCells.some((h) =>
    /课程|星期|开始|周数|course|name|weekday|start|weeks/.test(h),
  );
  const dataLines = hasHeader ? lines.slice(1) : lines;

  const findCol = (keywords: string[], fallbackIndex: number): number => {
    if (!hasHeader) return fallbackIndex;
    const idx = headerCells.findIndex((h) => keywords.some((kw) => h.includes(kw)));
    return idx >= 0 ? idx : fallbackIndex;
  };

  const nameIdx = findCol(['课程', 'course', 'name'], 0);
  const dayIdx = findCol(['星期', '周几', 'day', 'weekday'], 1);
  const startIdx = findCol(['开始节', 'start'], 2);
  const endIdx = findCol(['结束节', 'end'], 3);
  const teacherIdx = findCol(['老师', '教师', 'teacher'], 4);
  const locationIdx = findCol(['地点', '教室', 'loc', 'room'], 5);
  const weekIdx = findCol(['周数', '周次', 'week'], 6);

  const courses: CourseItem[] = [];

  for (const line of dataLines) {
    const cols = splitCsvRow(line);
    const name = (cols[nameIdx] || '').trim();
    if (!name) continue;

    const rawDay = (cols[dayIdx] || '1').trim();
    let dayNum = Number(rawDay);
    if (Number.isNaN(dayNum)) {
      const chineseDayMatch = rawDay.match(/[一二三四五六日天]/);
      dayNum = chineseDayMatch ? WEEKDAY_MAP[chineseDayMatch[0]] : 1;
    }
    const dayOfWeek = Math.max(1, Math.min(7, dayNum)) as DayOfWeek;

    const startSection = Math.max(1, Math.min(12, Number(cols[startIdx]) || 1));
    const endSection = Math.max(startSection, Math.min(12, Number(cols[endIdx]) || startSection + 1));
    const teacher = (cols[teacherIdx] || '待定').trim() || '待定';
    const location = (cols[locationIdx] || '待定').trim() || '待定';
    const weekRaw = (cols[weekIdx] || '1-16').trim();
    const weeks = parseWeekExpression(weekRaw);

    courses.push({
      id: makeCourseId('csv'),
      name,
      teacher,
      location,
      dayOfWeek,
      startSection,
      endSection,
      weeks: weeks.length > 0 ? weeks : Array.from({ length: 16 }, (_, i) => i + 1),
      weekText: weekRaw || formatWeeksCompact(weeks),
      color: pickCourseColor(name),
      source: 'csv',
    });
  }

  return deduplicateCourses(courses);
}

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function exportToCsv(courses: CourseItem[]): string {
  const header = '课程名称,星期,开始节数,结束节数,老师,地点,周数';
  const rows = courses.map((c) =>
    [
      escapeCsvCell(c.name),
      String(c.dayOfWeek),
      String(c.startSection),
      String(c.endSection),
      escapeCsvCell(c.teacher),
      escapeCsvCell(c.location),
      escapeCsvCell(formatWeeksCompact(c.weeks).replace(/周$/, '')),
    ].join(','),
  );
  return `\uFEFF${[header, ...rows].join('\r\n')}`;
}

export const CSV_TEMPLATE_CONTENT = `\uFEFF课程名称,星期,开始节数,结束节数,老师,地点,周数\r\n高等数学 A(上),1,1,2,张明远,教三 302,1-16\r\n大学英语(三),2,3,4,陈思琪,教四 205,1-15单\r\n数据结构与算法,3,5,6,李静雯,计科实验楼 504,2-16双\r\n`;

function formatIcsDateTime(date: Date, timeStr: string): string {
  const [hh, mm] = timeStr.split(':').map(Number);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const h = String(hh || 0).padStart(2, '0');
  const min = String(mm || 0).padStart(2, '0');
  return `${y}${m}${d}T${h}${min}00`;
}

export function exportToIcs(
  courses: CourseItem[],
  semesterStartMonday: string,
  bellSchedule: BellPeriod[],
  reminderMinutes = 15,
): string {
  const parsed = semesterStartMonday.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const baseMonday = parsed
    ? new Date(Number(parsed[1]), Number(parsed[2]) - 1, Number(parsed[3]))
    : new Date();

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//HUBU Qinyuan Schedule//CN',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:湖北大学琴园课表',
    'X-WR-TIMEZONE:Asia/Shanghai',
  ];

  const sectionMap = new Map(bellSchedule.map((p) => [p.section, p]));
  const clampedLead = Math.max(0, Math.min(120, Math.round(reminderMinutes)));

  for (const course of courses) {
    const startBell = sectionMap.get(course.startSection);
    const endBell = sectionMap.get(course.endSection);
    const startTime = startBell?.startTime || '08:00';
    const endTime = endBell?.endTime || '09:40';

    for (const week of course.weeks) {
      const eventDate = new Date(baseMonday.getTime());
      eventDate.setDate(baseMonday.getDate() + (week - 1) * 7 + (course.dayOfWeek - 1));
      const dtStart = formatIcsDateTime(eventDate, startTime);
      const dtEnd = formatIcsDateTime(eventDate, endTime);

      lines.push(
        'BEGIN:VEVENT',
        `UID:${course.id}-w${week}@qinyuan.hubu.edu.cn`,
        `DTSTART;TZID=Asia/Shanghai:${dtStart}`,
        `DTEND;TZID=Asia/Shanghai:${dtEnd}`,
        `SUMMARY:${course.name}`,
        `LOCATION:${course.location}`,
        `DESCRIPTION:任课教师：${course.teacher}（第${week}周 · 第${course.startSection}-${course.endSection}节）`,
      );
      if (clampedLead > 0) {
        lines.push(
          'BEGIN:VALARM',
          'ACTION:DISPLAY',
          `DESCRIPTION:还有 ${clampedLead} 分钟上课：${course.name}（${course.location}）`,
          `TRIGGER:-PT${clampedLead}M`,
          'END:VALARM',
        );
      }
      lines.push('END:VEVENT');
    }
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
