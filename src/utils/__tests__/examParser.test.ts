import { describe, expect, it } from 'vitest';
import {
  exportExamsToIcs,
  getExamCountdownStatus,
  parseExamDateTimeText,
  parseExamSchedule,
  sortExamsForDisplay,
} from '../examParser';

describe('examParser — 湖北大学强智教务与公共课期末考核安排解析', () => {
  it('parses QZJW standard HTML exam table (#dataList)', () => {
    const html = `
      <table id="dataList">
        <tr>
          <th>序号</th><th>校区</th><th>课程编号</th><th>课程名称</th><th>考试时间</th><th>考场</th><th>座位号</th><th>考试方式</th>
        </tr>
        <tr>
          <td>1</td><td>武昌校区</td><td>0101001</td><td>高等数学A(上)</td><td>2026-12-28 08:30~10:30</td><td>教3-105</td><td>18</td><td>闭卷</td>
        </tr>
        <tr>
          <td>2</td><td>武昌校区</td><td>0201003</td><td>英语读写1(电信1组)</td><td>2026-12-30(14:00-16:00)</td><td>教4-202智慧教室</td><td>09</td><td>公共课考核</td>
        </tr>
      </table>
    `;
    const exams = parseExamSchedule(html, 'portal');
    expect(exams).toHaveLength(2);
    expect(exams[0]).toMatchObject({
      courseName: '高等数学A(上)',
      courseCode: '0101001',
      examDate: '2026-12-28',
      startTime: '08:30',
      endTime: '10:30',
      location: '教3-105',
      campus: '武昌校区',
      seatNumber: '18',
      examType: '闭卷',
    });
    expect(exams[1]).toMatchObject({
      courseName: '英语读写1(电信1组)',
      examDate: '2026-12-30',
      startTime: '14:00',
      endTime: '16:00',
      location: '教4-202智慧教室',
      seatNumber: '09',
    });
  });

  it('parses public-course assessment table with separate date & time columns inside JSON payload', () => {
    const payload = JSON.stringify({
      url: 'https://jwxt.hubu.edu.cn/jsxsd/xsks/xsksap_list',
      title: '公共课期末考核安排',
      htmlParts: [
        `<table>
          <tr><th>考核课程</th><th>考核日期</th><th>考核时间</th><th>考核地点</th><th>主讲教师</th></tr>
          <tr><td>中国近现代史纲要</td><td>2027年1月5日</td><td>09:00至11:00</td><td>逸夫楼 B301</td><td>周建华</td></tr>
        </table>`,
      ],
    });
    const exams = parseExamSchedule(payload, 'portal');
    expect(exams).toHaveLength(1);
    expect(exams[0]).toMatchObject({
      courseName: '中国近现代史纲要',
      examDate: '2027-01-05',
      startTime: '09:00',
      endTime: '11:00',
      location: '逸夫楼 B301',
      teacher: '周建华',
    });
  });

  it('parses pasted TSV table and free-form exam notice lines', () => {
    const tsv = [
      '课程名称\t考试时间\t考场\t座位号',
      '高级语言程序设计\t2026-12-29 14:30-16:30\t双创大楼801\t25',
    ].join('\n');
    const fromTsv = parseExamSchedule(tsv, 'text');
    expect(fromTsv).toHaveLength(1);
    expect(fromTsv[0].courseName).toBe('高级语言程序设计');
    expect(fromTsv[0].location).toBe('双创大楼801');
    expect(fromTsv[0].seatNumber).toBe('25');

    const freeText = '大学物理A  2026-12-31 08:30-10:30  教3-302  12座';
    const fromText = parseExamSchedule(freeText, 'text');
    expect(fromText).toHaveLength(1);
    expect(fromText[0]).toMatchObject({
      courseName: '大学物理A',
      examDate: '2026-12-31',
      startTime: '08:30',
      endTime: '10:30',
      location: '教3-302',
      seatNumber: '12',
    });
  });

  it('parses diverse date-time formats and computes exam countdown accurately', () => {
    const dt = parseExamDateTimeText('2026/12/28 19:00~21:00');
    expect(dt).toEqual({ examDate: '2026-12-28', startTime: '19:00', endTime: '21:00' });

    const exam = parseExamSchedule('线性代数  2026-12-28 08:30-10:30  教3-101', 'text')[0];
    const upcoming = getExamCountdownStatus(exam, new Date(2026, 11, 25, 10, 0, 0));
    expect(upcoming.status).toBe('upcoming');
    expect(upcoming.daysLeft).toBe(3);
    expect(upcoming.label).toBe('还有 3 天');

    const ongoing = getExamCountdownStatus(exam, new Date(2026, 11, 28, 9, 30, 0));
    expect(ongoing.status).toBe('ongoing');

    const finished = getExamCountdownStatus(exam, new Date(2026, 11, 28, 12, 0, 0));
    expect(finished.status).toBe('finished');

    const ics = exportExamsToIcs([exam], 30);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('BEGIN:VTIMEZONE');
    expect(ics).toContain('SUMMARY:【考试】线性代数');
    expect(ics).toContain('TRIGGER:-PT30M');
  });

  it('v1.6.0 fixes: exact :00 exam countdowns, no duplicate seat in location, cross-year short date & display sort', () => {
    // 1. 整点开考/结束时间（:00）不得偏移 +30 分钟
    const sharpExam = parseExamSchedule('高等数学A(上) 2026-12-28 14:00-16:00 教3-105 18座', 'text')[0];
    expect(sharpExam.location).toBe('教3-105');
    expect(sharpExam.seatNumber).toBe('18');

    const at1415 = getExamCountdownStatus(sharpExam, new Date(2026, 11, 28, 14, 15, 0));
    expect(at1415.status).toBe('ongoing');
    expect(at1415.label).toContain('考试中');

    const at1605 = getExamCountdownStatus(sharpExam, new Date(2026, 11, 28, 16, 5, 0));
    expect(at1605.status).toBe('finished');

    // 2. 12月导入无年份「1月5日」自动归入次年，且拒绝非法日期 2026-02-31
    const decNow = new Date(2026, 11, 14, 10, 0, 0);
    const janCross = parseExamDateTimeText('1月5日 09:00-11:00', undefined, 2026, decNow);
    expect(janCross?.examDate).toBe('2027-01-05');
    expect(parseExamDateTimeText('2026-02-31 09:00-11:00')).toBeNull();

    // 3. 展示排序将进行中/未考排在已结束前面
    const pastExam = parseExamSchedule('离散数学 2026-12-10 09:00-11:00 教2-101', 'text')[0];
    const sorted = sortExamsForDisplay([pastExam, sharpExam], new Date(2026, 11, 14, 12, 0, 0));
    expect(sorted[0].courseName).toBe('高等数学A(上)');
    expect(sorted[1].courseName).toBe('离散数学');
  });
});
