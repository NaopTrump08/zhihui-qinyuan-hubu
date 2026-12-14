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
 * 强智教务系统页面一键提取脚本（支持浏览器控制台 copy() 特权复制 + 网页内置悬浮复制/下载兜底，彻底避免超长字符串截断）
 */
export const BOOKMARKLET_EXTRACTOR_SCRIPT = `(() => {
  const cleanHtml = (doc) => {
    const clone = doc.documentElement.cloneNode(true);
    clone.querySelectorAll('script,style,svg,link,noscript,iframe').forEach((n) => n.remove());
    if (doc.querySelector('.kbcontent')) {
      clone.querySelectorAll('.kbcontent1').forEach((n) => n.remove());
    }
    return clone.outerHTML || '';
  };
  const hasKb = (doc) => Boolean(
    doc.querySelector('#kbtable,#kbgrid_table_0,.kbcontent,table[id*="kb"]') ||
    Array.from(doc.querySelectorAll('table')).some((t) => (t.innerText || '').includes('星期一'))
  );
  const parts = [];
  const collect = (win) => {
    try {
      const doc = win.document;
      if (doc && doc.documentElement && hasKb(doc)) parts.push(cleanHtml(doc));
      for (let i = 0; i < win.frames.length; i++) collect(win.frames[i]);
    } catch (e) {}
  };
  collect(window);
  if (!parts.length && document.documentElement) parts.push(cleanHtml(document));
  const payload = JSON.stringify({ url: location.href, title: document.title, htmlParts: parts });

  let copied = false;
  try {
    if (typeof copy === 'function') {
      copy(payload);
      copied = true;
    }
  } catch (e) {}

  const fallbackCopy = (text) => {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) {
      return false;
    }
  };
  if (!copied) copied = fallbackCopy(payload);
  if (!copied && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(payload).catch(() => {});
  }

  try {
    const old = document.getElementById('hubu-qinyuan-extractor-panel');
    if (old) old.remove();
    const box = document.createElement('div');
    box.id = 'hubu-qinyuan-extractor-panel';
    box.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483647;width:320px;background:#ffffff;border:2px solid #0B7050;border-radius:14px;box-shadow:0 12px 32px rgba(0,0,0,.22);padding:12px;font-family:sans-serif;color:#0f172a;font-size:12px';
    box.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;font-weight:700;color:#0B7050;margin-bottom:6px"><span>智慧琴园 · 课表已提取</span><button id="hq-close" style="border:none;background:none;font-size:16px;cursor:pointer">✕</button></div><div id="hq-msg" style="margin-bottom:8px;color:#334155"></div><div style="display:flex;gap:6px;margin-bottom:8px"><button id="hq-copy" style="flex:1;background:#0B7050;color:#fff;border:none;border-radius:8px;padding:7px 8px;font-weight:700;cursor:pointer">📋 一键复制数据</button><button id="hq-dl" style="background:#e2f5ee;color:#0B7050;border:none;border-radius:8px;padding:7px 8px;font-weight:700;cursor:pointer">💾 下载文件</button></div><textarea id="hq-ta" readonly style="width:100%;height:62px;font-size:11px;border:1px solid #cbd5e1;border-radius:6px;padding:4px;box-sizing:border-box"></textarea>';
    (document.body || document.documentElement).appendChild(box);
    box.querySelector('#hq-ta').value = payload;
    box.querySelector('#hq-msg').textContent = copied ? '✅ 已自动写入剪贴板，切回「智慧琴园」Ctrl+V 粘贴导入即可！' : '请点击下方「一键复制数据」或「下载文件」导入到智慧琴园：';
    box.querySelector('#hq-close').onclick = () => box.remove();
    box.querySelector('#hq-copy').onclick = async () => {
      const ok = fallbackCopy(payload) || (await navigator.clipboard.writeText(payload).then(() => true, () => false));
      box.querySelector('#hq-msg').textContent = ok ? '✅ 复制成功！请切回「智慧琴园」Ctrl+V 粘贴！' : '请全选下方文本框手动 Ctrl+C 复制';
      box.querySelector('#hq-ta').select();
    };
    box.querySelector('#hq-dl').onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
      a.download = '湖北大学课表.json';
      a.click();
    };
  } catch (e) {}
  console.log('%c[智慧琴园] 课表提取完成（' + payload.length + ' 字符）' + (copied ? '，已自动复制！' : '，请点击页面右上角绿色浮窗复制！'), 'color:#0B7050;font-weight:bold');
})();`;

const GROUP_TAG_REGEX = /^[(\（]([^)\）]{1,24})[)\）]$/;
const WEEK_OR_SECTION_LINE_RE =
  /(?:\d+.*周|\(周\)|\(单周\)|\(双周\)|（周）|（单周）|（双周）|\[.*?\d+.*?节?\])/;
const TEACHER_PLACEHOLDERS = new Set(['', '待定']);
const LOCATION_PLACEHOLDERS = new Set(['', '待定', '见教务通知', '见微门户']);

/**
 * 清洗并去重教师姓名（如将强智系统导出的 "田仕兵,田仕兵" 合并为 "田仕兵"）
 */
export function cleanTeacherName(raw: string): string {
  const cleaned = (raw || '').replace(/\u00a0/g, ' ').trim();
  if (!cleaned) return '待定';
  const parts = cleaned
    .split(/[,，、;/|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return '待定';
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    if (!seen.has(part)) {
      seen.add(part);
      unique.push(part);
    }
  }
  return unique.join('、') || '待定';
}

function normalizeBaseCourseName(name: string): string {
  return (name || '')
    .replace(
      /\s*[(\（](?:[^)\）]*?(?:组|班|体育|足球|篮球|排球|羽毛球|乒乓球|网球|游泳|武术|太极|瑜伽|健美操|田径)[^)\）]*|\d{3,}[^)\）]*)[)\）]\s*$/g,
      '',
    )
    .replace(/\s+/g, '')
    .trim();
}

function isTruncatedCourseName(name: string): boolean {
  return /(?:\.{2,}|…+|。{2,})$/.test((name || '').trim());
}

function stripTruncatedCourseTail(name: string): string {
  return (name || '')
    .trim()
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/(?:\.{2,}|…+|。{2,})$/, '')
    .replace(/[(\s]+$/, '')
    .replace(/\s+/g, '');
}

function isSameCourseEntry(nameA: string, nameB: string): boolean {
  const a = normalizeBaseCourseName(nameA);
  const b = normalizeBaseCourseName(nameB);
  if (!a || !b) return false;
  if (a === b) return true;
  if (
    a.startsWith(`${b}(`) ||
    a.startsWith(`${b}（`) ||
    b.startsWith(`${a}(`) ||
    b.startsWith(`${a}（`)
  ) {
    return true;
  }

  // 兼容旧存档/窄列导入时被截断的名称（如 "高等数学(.." vs "高等数学(A1)"）
  const ta = stripTruncatedCourseTail(nameA);
  const tb = stripTruncatedCourseTail(nameB);
  if (isTruncatedCourseName(nameA) && ta.length >= 2 && tb.startsWith(ta)) return true;
  if (isTruncatedCourseName(nameB) && tb.length >= 2 && ta.startsWith(tb)) return true;
  return false;
}

function isBetterLocation(candidate: string, current: string): boolean {
  const c = (candidate || '').trim();
  const cur = (current || '').trim();
  const cEmpty = LOCATION_PLACEHOLDERS.has(c);
  const curEmpty = LOCATION_PLACEHOLDERS.has(cur);
  if (cEmpty !== curEmpty) return !cEmpty;
  const cGroupOnly = GROUP_TAG_REGEX.test(c);
  const curGroupOnly = GROUP_TAG_REGEX.test(cur);
  if (cGroupOnly !== curGroupOnly) return !cGroupOnly;
  return c.length > cur.length;
}

function isGhostOrIncompleteRecord(c: CourseItem): boolean {
  const teacherEmpty = TEACHER_PLACEHOLDERS.has(cleanTeacherName(c.teacher));
  const loc = (c.location || '').trim();
  const locEmpty = LOCATION_PLACEHOLDERS.has(loc) || GROUP_TAG_REGEX.test(loc);
  return teacherEmpty || locEmpty;
}

function weeksOverlap(a: number[], b: number[]): boolean {
  if (a.length === 0 || b.length === 0) return true;
  const setB = new Set(b);
  return a.some((w) => setB.has(w));
}

function mergeTwoCourses(existing: CourseItem, incoming: CourseItem): CourseItem {
  const existingName = existing.name.trim();
  const incomingName = incoming.name.trim();
  const existingTrunc = isTruncatedCourseName(existingName);
  const incomingTrunc = isTruncatedCourseName(incomingName);
  const mergedName =
    existingTrunc !== incomingTrunc
      ? incomingTrunc
        ? existingName
        : incomingName
      : incomingName.length > existingName.length
        ? incomingName
        : existingName;

  const existingTeacher = cleanTeacherName(existing.teacher);
  const incomingTeacher = cleanTeacherName(incoming.teacher);
  const mergedTeacher =
    TEACHER_PLACEHOLDERS.has(existingTeacher) && !TEACHER_PLACEHOLDERS.has(incomingTeacher)
      ? incomingTeacher
      : !TEACHER_PLACEHOLDERS.has(existingTeacher) && TEACHER_PLACEHOLDERS.has(incomingTeacher)
        ? existingTeacher
        : incomingTeacher.length > existingTeacher.length
          ? incomingTeacher
          : existingTeacher;

  const mergedLocation = isBetterLocation(incoming.location, existing.location)
    ? incoming.location.trim()
    : existing.location.trim();

  const existingIncomplete = isGhostOrIncompleteRecord(existing);
  const incomingIncomplete = isGhostOrIncompleteRecord(incoming);

  let mergedWeeks: number[];
  let mergedWeekText: string | undefined;
  let preferredColor = existing.color;

  if (existingIncomplete && !incomingIncomplete) {
    mergedWeeks = incoming.weeks;
    mergedWeekText = incoming.weekText || existing.weekText;
    preferredColor = incoming.color || existing.color;
  } else if (!existingIncomplete && incomingIncomplete) {
    mergedWeeks = existing.weeks;
    mergedWeekText = existing.weekText || incoming.weekText;
    preferredColor = existing.color || incoming.color;
  } else {
    mergedWeeks = Array.from(new Set([...existing.weeks, ...incoming.weeks])).sort((a, b) => a - b);
    mergedWeekText =
      (existing.weekText || '').length >= (incoming.weekText || '').length
        ? existing.weekText
        : incoming.weekText;
  }

  return {
    ...existing,
    name: mergedName,
    teacher: mergedTeacher,
    location: mergedLocation || '见教务通知',
    startSection: Math.min(existing.startSection, incoming.startSection),
    endSection: Math.max(existing.endSection, incoming.endSection),
    weeks: mergedWeeks,
    weekText: mergedWeekText,
    note: existing.note || incoming.note,
    color: preferredColor || pickCourseColor(normalizeBaseCourseName(mergedName) || mergedName),
  };
}

/**
 * 过滤掉 display:none / aria-hidden 等隐藏副本 DOM（防 .kbcontent1 产生重复课程）
 */
function extractVisibleCellHtml(cell: Element): string {
  const clone = cell.cloneNode(true) as Element;
  clone
    .querySelectorAll('[hidden], [aria-hidden="true"], [style]')
    .forEach((el) => {
      if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') {
        el.remove();
        return;
      }
      const style = el.getAttribute('style') || '';
      if (/display\s*:\s*none/i.test(style)) {
        el.remove();
      }
    });
  if (clone.querySelector('.kbcontent')) {
    clone.querySelectorAll('.kbcontent1').forEach((el) => el.remove());
  }
  const visibleText = (clone.textContent || '').replace(/\u00a0/g, ' ').trim();
  return visibleText.length > 0 ? clone.innerHTML : cell.innerHTML;
}

function extractSectionRange(
  text: string,
  fallbackRowIndex: number,
  rowHintText = '',
): [number, number] {
  const multiBracketMatch = text.match(
    /\[(\d{1,2})(?:[\s\-–~,，、]+\d{1,2})*[\s\-–~,，、]+(\d{1,2})\s*节?\]/,
  );
  if (multiBracketMatch) {
    const start = Math.max(1, Math.min(12, Number(multiBracketMatch[1])));
    const end = Math.max(start, Math.min(12, Number(multiBracketMatch[2])));
    return [start, end];
  }
  const multiPlainMatch = text.match(
    /(\d{1,2})(?:[\s\-–~,，、]+\d{1,2})*[\s\-–~,，、]+(\d{1,2})\s*节/,
  );
  if (multiPlainMatch) {
    const start = Math.max(1, Math.min(12, Number(multiPlainMatch[1])));
    const end = Math.max(start, Math.min(12, Number(multiPlainMatch[2])));
    return [start, end];
  }
  const singleMatch = text.match(/\[(\d{1,2})\s*节?\]/) || text.match(/第?\s*(\d{1,2})\s*节/);
  if (singleMatch) {
    const sec = Math.max(1, Math.min(12, Number(singleMatch[1])));
    return [sec, sec];
  }
  if (/九.*十一|九十十一/.test(rowHintText)) return [9, 11];
  const fallbackStart = Math.min(11, fallbackRowIndex * 2 + 1);
  const fallbackEnd = Math.min(12, fallbackStart + 1);
  return [fallbackStart, fallbackEnd];
}

function parseQiangzhiCellHtml(
  cellHtml: string,
  dayOfWeek: DayOfWeek,
  rowIndex: number,
  source: CourseItem['source'],
  rowHintText = '',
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

    // 通过将块级/换行标签替换为换行提取结构化文本行，兼容 <font title> 缺失的富文本粘贴
    const htmlWithNewlines = block
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:div|p|li|tr)>/gi, '\n');
    const temp = document.createElement('div');
    temp.innerHTML = htmlWithNewlines;
    const lines = (temp.textContent || '')
      .replace(/\u00a0/g, ' ')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !/^-+$/.test(l));

    if (lines.length === 0) continue;

    let name = lines[0].replace(/^[★☆●◆]\s*/, '').trim();
    if (!name || name === teacher || name === weekRaw) continue;

    const weekIdx = lines.findIndex((line, i) => i >= 1 && WEEK_OR_SECTION_LINE_RE.test(line));
    if (weekIdx >= 1) {
      if (!weekRaw) weekRaw = lines[weekIdx];
      if (!sectionRaw) sectionRaw = lines[weekIdx];
    }

    const middleEnd = weekIdx >= 1 ? weekIdx : lines.length;
    const teacherCandidates: string[] = [];
    for (let i = 1; i < middleEnd; i += 1) {
      const line = lines[i];
      if (line === teacher || line === weekRaw || line === location) continue;
      if (GROUP_TAG_REGEX.test(line) && !/\d+\s*周/.test(line)) {
        if (!name.includes(line)) {
          name = `${name} ${line}`;
        }
        continue;
      }
      teacherCandidates.push(line);
    }

    if (!teacher && teacherCandidates.length > 0) {
      teacher = teacherCandidates[teacherCandidates.length - 1];
    }

    if (!location && weekIdx >= 1 && weekIdx + 1 < lines.length) {
      const afterLines = lines
        .slice(weekIdx + 1)
        .filter((l) => l && l !== teacher && l !== weekRaw && !/^-+$/.test(l));
      if (afterLines.length > 0) {
        location = afterLines.join(' ');
      }
    }

    const weeks = parseWeekExpression(weekRaw || rawText);
    const [startSection, endSection] = extractSectionRange(
      sectionRaw || rawText,
      rowIndex,
      rowHintText,
    );

    results.push({
      id: makeCourseId('qz'),
      name,
      teacher: cleanTeacherName(teacher),
      location: location || '见教务通知',
      dayOfWeek,
      startSection,
      endSection,
      weeks: weeks.length > 0 ? weeks : Array.from({ length: 16 }, (_, i) => i + 1),
      weekText: weekRaw || formatWeeksCompact(weeks),
      color: pickCourseColor(normalizeBaseCourseName(name) || name),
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
    const rowHintText = (cells[0]?.textContent || '').replace(/\s+/g, ' ').trim();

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
          courses.push(
            ...parseQiangzhiCellHtml(
              extractVisibleCellHtml(div),
              dayOfWeek,
              sectionRowIndex,
              source,
              rowHintText,
            ),
          );
        }
      } else {
        const visibleHtml = extractVisibleCellHtml(td);
        const visibleWrap = doc.createElement('div');
        visibleWrap.innerHTML = visibleHtml;
        const tdText = (visibleWrap.textContent || '').replace(/\u00a0/g, ' ').trim();
        if (td.querySelector('font[title]') || (tdText && WEEK_OR_SECTION_LINE_RE.test(tdText))) {
          rowHadSlot = true;
          courses.push(...parseQiangzhiCellHtml(visibleHtml, dayOfWeek, sectionRowIndex, source, rowHintText));
        }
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

/**
 * 按「同星期 + 周次存在交集 + 节次重叠 + 基础课名一致」智能去重并合并残缺/跨节重复课程
 */
export function deduplicateAndMergeCourses(courses: CourseItem[]): CourseItem[] {
  const result: CourseItem[] = [];
  for (const rawCourse of courses) {
    const normalizedWeeks = Array.from(new Set(rawCourse.weeks || [])).sort((a, b) => a - b);
    const course: CourseItem = {
      ...rawCourse,
      teacher: cleanTeacherName(rawCourse.teacher),
      location: (rawCourse.location || '').trim() || '见教务通知',
      weeks: normalizedWeeks,
    };
    const matchIdx = result.findIndex(
      (existing) =>
        existing.dayOfWeek === course.dayOfWeek &&
        weeksOverlap(existing.weeks, course.weeks) &&
        existing.startSection <= course.endSection &&
        existing.endSection >= course.startSection &&
        isSameCourseEntry(existing.name, course.name),
    );
    if (matchIdx >= 0) {
      result[matchIdx] = mergeTwoCourses(result[matchIdx], course);
    } else {
      result.push(course);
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
      const rowHintText = (cells[0]?.textContent || '').replace(/\s+/g, ' ').trim();

      let rowHasSlot = false;
      dayColumnMap.forEach((dayOfWeek, colIdx) => {
        const cell = cells[colIdx];
        if (!cell) return;
        const visibleHtml = extractVisibleCellHtml(cell);
        const visibleWrap = doc.createElement('div');
        visibleWrap.innerHTML = visibleHtml;
        const txt = (visibleWrap.textContent || '').replace(/\u00a0/g, ' ').trim();
        if (!txt || txt.length < 2) return;
        if (!HEADER_DAY_REGEX.test(txt)) {
          rowHasSlot = true;
          courses.push(...parseQiangzhiCellHtml(visibleHtml, dayOfWeek, sectionRowIdx, source, rowHintText));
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
    return deduplicateAndMergeCourses(collected);
  }

  return deduplicateAndMergeCourses(parsePlainTextFallback(trimmed, source));
}

/**
 * 检测粘贴内容是否被浏览器控制台折叠省略号 `...` 截断
 */
export function isLikelyTruncatedConsolePayload(raw: string): boolean {
  return raw.includes('...') && (raw.includes('htmlParts') || raw.includes('/jsxsd/'));
}

/**
 * 从粘贴事件读取剪贴板里的富文本 HTML 课表表格（支持在教务网页直接 Ctrl+A -> Ctrl+C 后 Ctrl+V 导入）
 */
export function extractRichClipboardTimetableHtml(
  clipboardData: DataTransfer | null | undefined,
): { html: string; count: number } | null {
  const clipHtml = clipboardData?.getData('text/html') || '';
  if (!clipHtml || !/<table/i.test(clipHtml)) return null;
  const parsed = parseHubuHtmlTimetable(clipHtml, 'html');
  if (parsed.length === 0) return null;
  return { html: clipHtml, count: parsed.length };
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
    const teacher = cleanTeacherName(cols[teacherIdx] || '');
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
      color: pickCourseColor(normalizeBaseCourseName(name) || name),
      source: 'csv',
    });
  }

  return deduplicateAndMergeCourses(courses);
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

  const escapeIcsText = (text: string): string =>
    (text || '')
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n');

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//HUBU Qinyuan Schedule//CN',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:湖北大学琴园课表',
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
  ];

  const sectionMap = new Map(bellSchedule.map((p) => [p.section, p]));
  const lastBell = bellSchedule[bellSchedule.length - 1];
  const clampedLead = Math.max(0, Math.min(120, Math.round(reminderMinutes)));

  for (const course of courses) {
    const startBell = sectionMap.get(course.startSection) || bellSchedule[0];
    const endBell =
      sectionMap.get(course.endSection) ||
      (lastBell && course.endSection > lastBell.section ? lastBell : startBell || lastBell);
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
        `SUMMARY:${escapeIcsText(course.name)}`,
        `LOCATION:${escapeIcsText(course.location)}`,
        `DESCRIPTION:${escapeIcsText(`任课教师：${course.teacher}（第${week}周 · 第${course.startSection}-${course.endSection}节）`)}`,
      );
      if (clampedLead > 0) {
        lines.push(
          'BEGIN:VALARM',
          'ACTION:DISPLAY',
          `DESCRIPTION:${escapeIcsText(`还有 ${clampedLead} 分钟上课：${course.name}（${course.location}）`)}`,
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
