import { describe, expect, it } from 'vitest';
import {
  BELL_SCHEDULE_PRESETS,
  DEFAULT_SETTINGS,
  DEMO_HUBU_COURSES,
} from '../../constants/hubuPresets';
import {
  buildFullBackupPayload,
  normalizeScheduleState,
  parseFullBackupPayload,
} from '../../hooks/useScheduleStore';
import {
  generateBatchBellSchedule,
  getBreakAfterPeriod,
  getPeriodDuration,
  updateBreakDuration,
  updatePeriodDuration,
} from '../bellMath';
import { getTodayScheduleStatus } from '../todayEngine';
import {
  cleanTeacherName,
  deduplicateAndMergeCourses,
  exportToCsv,
  exportToIcs,
  isLikelyTruncatedConsolePayload,
  parseCsvTimetable,
  parseHubuHtmlTimetable,
} from '../timetableParser';
import {
  calculateCurrentWeek,
  formatWeeksCompact,
  parseWeekExpression,
} from '../weekParser';

describe('weekParser', () => {
  it('parses standard, odd, even, and segmented week expressions', () => {
    expect(parseWeekExpression('1-4(周)')).toEqual([1, 2, 3, 4]);
    expect(parseWeekExpression('1-7(单周)[01-02节]')).toEqual([1, 3, 5, 7]);
    expect(parseWeekExpression('2-8双')).toEqual([2, 4, 6, 8]);
    expect(parseWeekExpression('1-3,5,7-9(周)')).toEqual([1, 2, 3, 5, 7, 8, 9]);
  });

  it('formats week arrays compactly', () => {
    expect(formatWeeksCompact([1, 2, 3, 4, 5, 6])).toBe('1-6周');
    expect(formatWeeksCompact([1, 3, 5, 7, 9])).toBe('1-9单周');
    expect(formatWeeksCompact([2, 4, 6, 8])).toBe('2-8双周');
    expect(formatWeeksCompact([1, 2, 4, 6, 7])).toBe('1-2, 4, 6-7周');
  });

  it('calculates current week from semester start monday', () => {
    const start = '2026-09-07';
    expect(calculateCurrentWeek(start, new Date(2026, 8, 7))).toBe(1);
    expect(calculateCurrentWeek(start, new Date(2026, 8, 14))).toBe(2);
    expect(calculateCurrentWeek(start, new Date(2026, 8, 28))).toBe(4);
    expect(calculateCurrentWeek(start, new Date(2026, 7, 20))).toBe(1);
  });
});

describe('timetableParser', () => {
  it('parses Qiangzhi #kbtable HTML and deduplicates kbcontent1 vs kbcontent', () => {
    const html = `
      <table id="kbtable">
        <tr>
          <th>节次</th><th>星期一</th><th>星期二</th><th>星期三</th>
          <th>星期四</th><th>星期五</th><th>星期六</th><th>星期日</th>
        </tr>
        <tr>
          <td>第一大节</td>
          <td>
            <div class="kbcontent1" style="display:none;">
              高等数学A<br/>张明远<br/>1-16(周)[01-02节]
            </div>
            <div class="kbcontent">
              高等数学A<br/>
              <font title="老师">张明远</font><br/>
              <font title="周次(节次)">1-16(周)[01-02节]</font><br/>
              <font title="教室">教三 302</font><br/>
              ---------------------<br/>
              离散数学<br/>
              <font title="老师">李静雯</font><br/>
              <font title="周次(节次)">1-15(单周)[01-02节]</font><br/>
              <font title="教室">教四 201</font>
            </div>
          </td>
          <td><div class="kbcontent">&nbsp;</div></td>
          <td><div class="kbcontent">&nbsp;</div></td>
          <td><div class="kbcontent">&nbsp;</div></td>
          <td><div class="kbcontent">&nbsp;</div></td>
          <td><div class="kbcontent">&nbsp;</div></td>
          <td><div class="kbcontent">&nbsp;</div></td>
        </tr>
      </table>
    `;

    const courses = parseHubuHtmlTimetable(html);
    expect(courses).toHaveLength(2);
    expect(courses[0]).toMatchObject({
      name: '高等数学A',
      teacher: '张明远',
      location: '教三 302',
      dayOfWeek: 1,
      startSection: 1,
      endSection: 2,
    });
    expect(courses[0].weeks).toHaveLength(16);

    expect(courses[1]).toMatchObject({
      name: '离散数学',
      teacher: '李静雯',
      location: '教四 201',
      dayOfWeek: 1,
      startSection: 1,
      endSection: 2,
    });
    expect(courses[1].weeks).toEqual([1, 3, 5, 7, 9, 11, 13, 15]);
  });

  it('parses iframe JSON wrapper payload from portal extractor', () => {
    const payload = JSON.stringify({
      url: 'http://jwxt.hubu.edu.cn/jsxsd/framework/xsMain.jsp',
      title: '教务系统',
      htmlParts: [
        '<html><body><iframe src="xskb_list.do"></iframe></body></html>',
        `<table id="kbtable"><tr><td>第2大节</td><td></td><td>
          <div class="kbcontent">操作系统<br/><font title="老师">王浩然</font><br/><font title="周次(节次)">2-16(双周)[03-04节]</font><br/><font title="教室">逸夫楼 B401</font></div>
        </td><td></td><td></td><td></td><td></td><td></td></tr></table>`,
      ],
    });

    const courses = parseHubuHtmlTimetable(payload, 'portal');
    expect(courses).toHaveLength(1);
    expect(courses[0].name).toBe('操作系统');
    expect(courses[0].dayOfWeek).toBe(2);
    expect(courses[0].startSection).toBe(3);
    expect(courses[0].endSection).toBe(4);
    expect(courses[0].weeks).toEqual([2, 4, 6, 8, 10, 12, 14, 16]);
  });

  it('parses WakeUp-compatible CSV in both UTF-8 and GB18030 buffers', () => {
    const csvText = exportToCsv(DEMO_HUBU_COURSES.slice(0, 2));
    const parsedUtf8 = parseCsvTimetable(csvText);
    expect(parsedUtf8).toHaveLength(2);
    expect(parsedUtf8[0].name).toBe('高等数学 A(上)');
    expect(parsedUtf8[1].location).toBe('计科实验楼 504');

    // 模拟 Windows Excel GBK 字节流（包含非 UTF-8 中文编码字节）
    // "课程名称,星期,开始节数,结束节数,老师,地点,周数\n高数,1,1,2,张老师,教三,1-8"
    // GBK for "高数": B8 DF CA FD
    // GBK for "张": D5 C5
    const asciiPrefix = 'name,day,start,end,teacher,loc,weeks\n';
    const gbkBytes = new Uint8Array([
      ...Array.from(asciiPrefix).map((ch) => ch.charCodeAt(0)),
      0xb8, 0xdf, 0xca, 0xfd, // 高数
      0x2c, 0x31, 0x2c, 0x31, 0x2c, 0x32, 0x2c, // ,1,1,2,
      0xd5, 0xc5, // 张
      0x2c, 0x33, 0x30, 0x32, // ,302
      0x2c, 0x31, 0x2d, 0x38, // ,1-8
    ]);
    const parsedGbk = parseCsvTimetable(gbkBytes.buffer);
    expect(parsedGbk).toHaveLength(1);
    expect(parsedGbk[0].name).toBe('高数');
    expect(parsedGbk[0].teacher).toBe('张');
    expect(parsedGbk[0].weeks).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('exports valid ICS calendar text with VALARM reminder', () => {
    const ics = exportToIcs(
      [DEMO_HUBU_COURSES[0]],
      '2026-09-07',
      BELL_SCHEDULE_PRESETS[0].periods,
      20,
    );
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('SUMMARY:高等数学 A(上)');
    expect(ics).toContain('LOCATION:教三 302');
    expect(ics).toContain('DTSTART;TZID=Asia/Shanghai:20260907T080000');
    expect(ics).toContain('BEGIN:VALARM');
    expect(ics).toContain('TRIGGER:-PT20M');
  });
});

describe('todayEngine', () => {
  it('computes ongoing and upcoming courses accurately', () => {
    const bells = BELL_SCHEDULE_PRESETS[0].periods;
    // 周一 08:30（510 分钟）：高等数学 A(上) (1-2节 08:00-09:40) 正在上课，数据结构与算法 (5-6节 14:00-15:40) 下一节
    const status = getTodayScheduleStatus(DEMO_HUBU_COURSES, 1, 1, bells, 8 * 60 + 30);
    expect(status.todayCourses).toHaveLength(2);
    expect(status.ongoingCourse?.course.name).toBe('高等数学 A(上)');
    expect(status.ongoingCourse?.minutesLeft).toBe(70);
    expect(status.nextCourse?.course.name).toBe('数据结构与算法');
    expect(status.nextCourse?.minutesUntilStart).toBe(330);
    expect(status.remainingCount).toBe(2);
  });
});

describe('bellMath', () => {
  it('supports custom 50-min period 1 + 10-min break + 40-min period 2 without shifting afternoon', () => {
    const base = BELL_SCHEDULE_PRESETS[0].periods;
    const step1 = updatePeriodDuration(base, 1, 50, true);
    expect(step1[0].startTime).toBe('08:00');
    expect(step1[0].endTime).toBe('08:50');
    expect(getPeriodDuration(step1[0])).toBe(50);
    expect(getBreakAfterPeriod(step1, 1)).toBe(10);
    expect(step1[1].startTime).toBe('09:00');
    expect(step1[4].startTime).toBe('14:00');

    const step2 = updatePeriodDuration(step1, 2, 40, true);
    expect(step2[1].startTime).toBe('09:00');
    expect(step2[1].endTime).toBe('09:40');
    expect(getPeriodDuration(step2[1])).toBe(40);
    // 第 2 节后保留秋令大课间 15 分钟，第 3 节回到 09:55-10:40
    expect(step2[2].startTime).toBe('09:55');
    expect(step2[2].endTime).toBe('10:40');
  });

  it('cascades break duration changes within the same period group only', () => {
    const base = BELL_SCHEDULE_PRESETS[0].periods;
    const updated = updateBreakDuration(base, 1, 15, true);
    expect(getBreakAfterPeriod(updated, 1)).toBe(15);
    expect(updated[1].startTime).toBe('09:00');
    expect(updated[1].endTime).toBe('09:45');
    expect(updated[4].startTime).toBe('14:00');
  });

  it('generates full-day batch schedule with custom period and break durations', () => {
    const batch = generateBatchBellSchedule({
      periodMinutes: 50,
      shortBreakMinutes: 10,
      longBreakMinutes: 20,
      morningStart: '08:00',
      afternoonStart: '14:00',
      eveningStart: '19:00',
    });
    expect(batch).toHaveLength(11);
    expect(batch.find((period) => period.section === 12)).toBeUndefined();
    expect(batch[0]).toMatchObject({ section: 1, startTime: '08:00', endTime: '08:50' });
    expect(batch[1]).toMatchObject({ section: 2, startTime: '09:00', endTime: '09:50' });
    expect(batch[2]).toMatchObject({ section: 3, startTime: '10:10', endTime: '11:00' });
    expect(batch[4]).toMatchObject({ section: 5, startTime: '14:00', endTime: '14:50' });
    expect(batch[8]).toMatchObject({ section: 9, startTime: '19:00', endTime: '19:50' });
    expect(batch[10]).toMatchObject({ section: 11, periodGroup: 'evening' });
  });

  it('parses double-quoted JSON payloads and generic weekday-header tables', () => {
    const genericHtml = `
      <html><body>
        <table>
          <tr><th>节次</th><th>星期一</th><th>星期二</th><th>星期三</th><th>星期四</th><th>星期五</th></tr>
          <tr>
            <td>第1-2节</td>
            <td>线性代数<br/>李教授<br/>1-16周[01-02节]<br/>教二 105</td>
            <td></td><td></td><td></td><td></td>
          </tr>
        </table>
      </body></html>
    `;
    const wrapped = JSON.stringify(JSON.stringify({ url: 'http://jwxt.hubu.edu.cn', htmlParts: [genericHtml] }));
    const parsed = parseHubuHtmlTimetable(wrapped, 'portal');
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      name: '线性代数',
      teacher: '李教授',
      location: '教二 105',
      dayOfWeek: 1,
      startSection: 1,
      endSection: 2,
    });
  });

  it('exports and restores full backup JSON payloads cleanly', () => {
    const raw = buildFullBackupPayload({
      courses: DEMO_HUBU_COURSES.slice(0, 2),
      exams: [],
      settings: {
        ...DEFAULT_SETTINGS,
        themeId: 'shahu-azure',
      },
      customShortcuts: [
        {
          id: 'c1',
          title: '自定义',
          subtitle: 'sub',
          url: 'https://one.hubu.edu.cn',
          category: 'custom',
        },
      ],
      initialized: true,
    });
    const restored = parseFullBackupPayload(raw);
    expect(restored).not.toBeNull();
    expect(restored?.courses).toHaveLength(2);
    expect(restored?.settings?.themeId).toBe('shahu-azure');
    expect(restored?.customShortcuts).toHaveLength(1);
  });

  it('parses real HUBU courses with group lines, foreign teachers, 3-course slots, and [09-10-11节]', () => {
    const hubuRichClipboardHtml = `
      <html><body>
        <table>
          <tr>
            <th></th><th>星期一</th><th>星期二</th><th>星期三</th><th>星期四</th><th>星期五</th><th>星期六</th><th>星期日</th>
          </tr>
          <tr>
            <td>第一二节<br/>08:00-09:40</td>
            <td>高级语言程序设计<br/>陈志雄<br/>4-16(周)[01-02节]<br/>教4-403</td>
            <td>英语读写1<br/>(电信1组)<br/>仲喆（晏妮）<br/>15-16(周)[01-02节]<br/>教3-105智慧教室</td>
            <td></td>
            <td>
              电子信息技术导论<br/>杨绪明<br/>4-11(周)[01-02节]<br/>教7-108<br/>
              ---------------------<br/>
              高等数学(A1)<br/>陈立<br/>13(周)[01-02节]<br/>教4-102<br/>
              ---------------------<br/>
              高级语言程序设计<br/>陈志雄<br/>14-16(周)[01-02节]<br/>双创大楼801
            </td>
            <td>英语听说1<br/>(电信1组)<br/>Georgina Lucy Varley<br/>4-15(周)[01-02节]<br/>3栋2楼2室</td>
            <td></td>
            <td></td>
          </tr>
          <tr>
            <td>第三四节<br/>09:55-11:35</td>
            <td></td>
            <td>大学体育基础选项课<br/>(20304足球)<br/>张涛<br/>4-16(周)[03-04节]<br/>足球场1（1号场）</td>
            <td></td><td></td><td></td><td></td><td></td>
          </tr>
          <tr>
            <td>第九十一节</td>
            <td></td>
            <td>思想道德与法治<br/>田仕兵,田仕兵<br/>4-16(周)[09-10-11节]<br/>教4-102</td>
            <td></td><td></td><td></td><td></td><td></td>
          </tr>
        </table>
      </body></html>
    `;

    const parsed = parseHubuHtmlTimetable(hubuRichClipboardHtml, 'html');
    expect(parsed).toHaveLength(8);

    const engRead = parsed.find((c) => c.name.includes('英语读写1'));
    expect(engRead).toMatchObject({
      name: '英语读写1 (电信1组)',
      teacher: '仲喆（晏妮）',
      location: '教3-105智慧教室',
      dayOfWeek: 2,
      startSection: 1,
      endSection: 2,
      weeks: [15, 16],
    });

    const foreign = parsed.find((c) => c.name.includes('英语听说1'));
    expect(foreign).toMatchObject({
      name: '英语听说1 (电信1组)',
      teacher: 'Georgina Lucy Varley',
      location: '3栋2楼2室',
      dayOfWeek: 5,
      startSection: 1,
      endSection: 2,
    });

    const football = parsed.find((c) => c.name.includes('足球'));
    expect(football).toMatchObject({
      name: '大学体育基础选项课 (20304足球)',
      teacher: '张涛',
      location: '足球场1（1号场）',
      dayOfWeek: 2,
      startSection: 3,
      endSection: 4,
    });

    const thuMath = parsed.find((c) => c.name === '高等数学(A1)' && c.dayOfWeek === 4);
    expect(thuMath?.weeks).toEqual([13]);

    const politics = parsed.find((c) => c.name === '思想道德与法治');
    expect(politics).toMatchObject({
      teacher: '田仕兵',
      location: '教4-102',
      dayOfWeek: 2,
      startSection: 9,
      endSection: 11,
    });
  });

  it('cleans duplicate teacher names and strips display:none hidden duplicates', () => {
    expect(cleanTeacherName('田仕兵,田仕兵')).toBe('田仕兵');
    expect(cleanTeacherName('张老师、张老师，李老师')).toBe('张老师、李老师');

    const htmlWithHidden = `
      <table>
        <tr><th></th><th>星期一</th><th>星期二</th><th>星期三</th><th>星期四</th><th>星期五</th></tr>
        <tr>
          <td>第一二节</td>
          <td>
            <div style="display:none">高等数学(A1)<br/>陈立<br/>4-16(周)[01-02节]</div>
            <div>高等数学(A1)<br/>陈立<br/>4-16(周)[01-02节]<br/>教4-307</div>
          </td>
          <td></td><td></td><td></td><td></td>
        </tr>
      </table>
    `;
    const parsed = parseHubuHtmlTimetable(htmlWithHidden, 'html');
    expect(parsed).toHaveLength(1);
    expect(parsed[0].location).toBe('教4-307');
  });

  it('auto-merges legacy fragmented duplicates while preserving distinct multi-week slot siblings', () => {
    const legacyState = normalizeScheduleState({
      courses: [
        {
          id: 'dup-1',
          name: '思想道德与法治',
          teacher: '待定',
          location: '见教务通知',
          dayOfWeek: 3,
          startSection: 9,
          endSection: 10,
          weeks: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
          color: '#0891B2',
        },
        {
          id: 'dup-2',
          name: '思想道德与法治',
          teacher: '田仕兵,田仕兵',
          location: '教4-102',
          dayOfWeek: 3,
          startSection: 10,
          endSection: 11,
          weeks: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
          color: '#059669',
        },
        {
          id: 'eng-short',
          name: '英语读写1',
          teacher: '待定',
          location: '见教务通知',
          dayOfWeek: 3,
          startSection: 1,
          endSection: 2,
          weeks: [4, 5, 6],
          color: '#DB2777',
        },
        {
          id: 'eng-full',
          name: '英语读写1 (电信1组)',
          teacher: '仲喆',
          location: '教3-105智慧教室',
          dayOfWeek: 3,
          startSection: 1,
          endSection: 2,
          weeks: [4, 5, 6],
          color: '#DB2777',
        },
        {
          id: 'thu-1',
          name: '电子信息技术导论',
          teacher: '杨绪明',
          location: '教7-108',
          dayOfWeek: 4,
          startSection: 1,
          endSection: 2,
          weeks: [4, 5, 6, 7, 8, 9, 10, 11],
          color: '#2563EB',
        },
        {
          id: 'thu-2',
          name: '高等数学(A1)',
          teacher: '陈立',
          location: '教4-102',
          dayOfWeek: 4,
          startSection: 1,
          endSection: 2,
          weeks: [13],
          color: '#D97706',
        },
      ],
    });

    expect(legacyState.courses).toHaveLength(4);
    const mergedPolitics = legacyState.courses.find((c) => c.name === '思想道德与法治');
    expect(mergedPolitics).toMatchObject({
      teacher: '田仕兵',
      location: '教4-102',
      startSection: 9,
      endSection: 11,
    });
    const mergedEng = legacyState.courses.find((c) => c.name.includes('英语读写1'));
    expect(mergedEng).toMatchObject({
      name: '英语读写1 (电信1组)',
      teacher: '仲喆',
      location: '教3-105智慧教室',
    });
    expect(deduplicateAndMergeCourses(legacyState.courses)).toHaveLength(4);
  });

  it('merges cross-week ghost copies (1-16 weeks) into real HUBU courses (4-16 weeks)', () => {
    const state = normalizeScheduleState({
      courses: [
        {
          id: 'ghost-cpp',
          name: '高级语言程序设计',
          teacher: '待定',
          location: '见教务通知',
          dayOfWeek: 1,
          startSection: 1,
          endSection: 2,
          weeks: Array.from({ length: 16 }, (_, i) => i + 1),
          color: '#4F46E5',
        },
        {
          id: 'real-cpp',
          name: '高级语言程序设计',
          teacher: '陈志雄',
          location: '教4-403',
          dayOfWeek: 1,
          startSection: 1,
          endSection: 2,
          weeks: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
          weekText: '4-16(周)[01-02节]',
          color: '#2563EB',
        },
      ],
    });
    expect(state.courses).toHaveLength(1);
    expect(state.courses[0]).toMatchObject({
      name: '高级语言程序设计',
      teacher: '陈志雄',
      location: '教4-403',
      weeks: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
    });
  });

  it('merges truncated ellipsis ghost rows (高等数学(.., 见教务通知) into real HUBU courses', () => {
    const state = normalizeScheduleState({
      courses: [
        {
          id: 'real-math',
          name: '高等数学( A1 )',
          teacher: '陈立',
          location: '教4-403',
          dayOfWeek: 3,
          startSection: 3,
          endSection: 4,
          weeks: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
          color: '#2563EB',
        },
        {
          id: 'ghost-math-trunc',
          name: '高等数学(..',
          teacher: '待定',
          location: '见教务通知',
          dayOfWeek: 3,
          startSection: 3,
          endSection: 4,
          weeks: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
          color: '#EA580C',
        },
      ],
    });
    expect(state.courses).toHaveLength(1);
    expect(state.courses[0]).toMatchObject({
      name: '高等数学( A1 )',
      teacher: '陈立',
      location: '教4-403',
      weeks: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
    });
  });

  it('detects Chrome DevTools ellipsis truncation in pasted payloads', () => {
    const truncated =
      '{"url":"https://jwxt.hubu.edu.cn/jsxsd/xskb/xskb_list.do","htmlParts":["<html><script src=\\"/jsxsd/framework/studen...&zc="]}';
    expect(isLikelyTruncatedConsolePayload(truncated)).toBe(true);
    expect(isLikelyTruncatedConsolePayload('<table id="kbtable">...</table>')).toBe(false);
  });
});
