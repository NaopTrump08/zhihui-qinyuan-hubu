import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Clock,
  MapPin,
  Sparkles,
  User,
  BookOpen,
  ArrowRight,
  GraduationCap,
  Plus,
} from 'lucide-react';
import type { BellPeriod, CourseItem, ExamItem } from '../types/schedule';
import { getExamCountdownStatus, sortExamsForDisplay } from '../utils/examParser';
import { formatDurationText, getTodayScheduleStatus } from '../utils/todayEngine';
import { getIsoDayOfWeek } from '../utils/weekParser';

interface TodayViewProps {
  courses: CourseItem[];
  exams: ExamItem[];
  currentWeek: number;
  bellSchedule: BellPeriod[];
  leadMinutes?: number;
  onSelectCourse: (course: CourseItem) => void;
  onSelectExam: (exam: ExamItem) => void;
  onAddExam: () => void;
  onGoToImportExams: () => void;
  onGoToPortal: () => void;
  onLoadDemo: () => void;
}

const WEEKDAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export const TodayView: React.FC<TodayViewProps> = ({
  courses,
  exams,
  currentWeek,
  bellSchedule,
  leadMinutes = 15,
  onSelectCourse,
  onSelectExam,
  onAddExam,
  onGoToImportExams,
  onGoToPortal,
  onLoadDemo,
}) => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const dayOfWeek = getIsoDayOfWeek(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const summary = getTodayScheduleStatus(
    courses,
    currentWeek,
    dayOfWeek,
    bellSchedule,
    nowMinutes,
  );

  const dateText = `${now.getMonth() + 1}月${now.getDate()}日 ${WEEKDAY_NAMES[dayOfWeek - 1]}`;
  const todayNextCourse = summary.nextCourse?.dayOffset === 0 ? summary.nextCourse : null;
  const inLeadWindow =
    Boolean(todayNextCourse) &&
    (todayNextCourse?.minutesUntilStart ?? 9999) <= Math.max(1, leadMinutes);

  return (
    <div>
      <div className="hero-header">
        <div className="hero-top-row">
          <div className="hero-brand-row">
            <img src="./logo.png" alt="智慧琴园" className="hero-app-logo" />
            <h1 className="hero-title">智慧琴园</h1>
          </div>
          <span className="pill-badge">
            <Calendar size={13} />第 {currentWeek} 周 · {dateText}
          </span>
        </div>

        <div className="status-spotlight">
          {summary.ongoingCourse ? (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <span>正在上课 · 距下课 {formatDurationText(summary.ongoingCourse.minutesLeft || 0)}</span>
                <span>{summary.ongoingCourse.progressPercent}%</span>
              </div>
              <div style={{ fontSize: 17, fontWeight: 700, marginTop: 4 }}>
                {summary.ongoingCourse.course.name}
              </div>
              <div style={{ fontSize: 12, opacity: 0.9, marginTop: 2 }}>
                {summary.ongoingCourse.course.location} · {summary.ongoingCourse.startTime}-
                {summary.ongoingCourse.endTime}
              </div>
              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{ width: `${summary.ongoingCourse.progressPercent || 0}%` }}
                />
              </div>
            </div>
          ) : todayNextCourse ? (
            <div>
              <div style={{ fontSize: 12, opacity: 0.9 }}>
                {inLeadWindow
                  ? `即将上课 · ${formatDurationText(todayNextCourse.minutesUntilStart || 0)}后`
                  : `今日下一节 · ${todayNextCourse.startTime} 开始`}
              </div>
              <div style={{ fontSize: 17, fontWeight: 700, marginTop: 4 }}>
                {todayNextCourse.course.name}
              </div>
              <div style={{ fontSize: 12, opacity: 0.92, marginTop: 2 }}>
                {todayNextCourse.course.location} · 第{' '}
                {todayNextCourse.course.startSection}-{todayNextCourse.course.endSection} 节（
                {todayNextCourse.startTime}-{todayNextCourse.endTime}）
              </div>
            </div>
          ) : summary.todayCourses.length > 0 ? (
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>
                今日课程已全部结束（共 {summary.todayCourses.length} 门）
              </div>
              <div style={{ fontSize: 12, opacity: 0.9, marginTop: 3 }}>
                {summary.tomorrowCourses.length > 0
                  ? `明日共 ${summary.tomorrowCourses.length} 门课 · 首节 ${summary.tomorrowCourses[0].startTime} ${summary.tomorrowCourses[0].course.name}`
                  : '明日无排课，好好休息'}
              </div>
            </div>
          ) : (
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>今日无排课</div>
              <div style={{ fontSize: 12, opacity: 0.9, marginTop: 3 }}>
                {summary.tomorrowCourses.length > 0
                  ? `明日共 ${summary.tomorrowCourses.length} 门课 · 首节 ${summary.tomorrowCourses[0].startTime} ${summary.tomorrowCourses[0].course.name}`
                  : '享受轻松自在的一天'}
              </div>
            </div>
          )}
        </div>
      </div>

      {courses.length === 0 && (
        <div className="card">
          <div className="card-title-row">
            <h2 className="card-title">
              <Sparkles size={16} color="var(--primary)" /> 导入课表
            </h2>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" onClick={onGoToPortal}>
              连接智慧琴园导入 <ArrowRight size={14} />
            </button>
            <button type="button" className="btn btn-soft" onClick={onLoadDemo}>
              载入湖大示例课表
            </button>
          </div>
        </div>
      )}

      <div className="responsive-two-col">
        <div className="card">
          <div className="card-title-row">
            <h2 className="card-title">
              <Clock size={16} color="var(--primary)" /> 今日日程（剩余 {summary.remainingCount} 门）
            </h2>
            <span className="muted-text">共 {summary.todayCourses.length} 门</span>
          </div>

          {summary.todayCourses.length === 0 ? (
            <div className="muted-text" style={{ padding: '12px 0', textAlign: 'center' }}>
              今天没有安排课程
            </div>
          ) : (
            <div className="timeline-list">
              {summary.todayCourses.map((item) => (
                <div
                  key={item.course.id}
                  className={`timeline-card ${item.status === 'finished' ? 'finished' : ''}`}
                  onClick={() => onSelectCourse(item.course)}
                >
                  <span
                    className="timeline-accent-bar"
                    style={{ backgroundColor: item.course.color }}
                    aria-hidden="true"
                  />
                  <div className="timeline-time-col">
                    <span>{item.startTime}</span>
                    <span style={{ fontWeight: 500, color: 'var(--text-muted)', marginTop: 2 }}>
                      {item.endTime}
                    </span>
                  </div>
                  <div className="timeline-body">
                    <div className="timeline-title-row">
                      <span className="timeline-name">{item.course.name}</span>
                      <span
                        className="btn-sm"
                        style={{
                          background:
                            item.status === 'ongoing'
                              ? 'var(--primary)'
                              : item.status === 'upcoming'
                                ? 'var(--primary-soft)'
                                : 'rgba(148,163,184,0.18)',
                          color:
                            item.status === 'ongoing'
                              ? '#fff'
                              : item.status === 'upcoming'
                                ? 'var(--primary-text, var(--primary))'
                                : 'var(--text-sub)',
                          fontWeight: 700,
                        }}
                      >
                        {item.status === 'ongoing'
                          ? '上课中'
                          : item.status === 'upcoming'
                            ? `第${item.course.startSection}-${item.course.endSection}节`
                            : '已结束'}
                      </span>
                    </div>
                    <div className="timeline-meta">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <MapPin size={12} /> {item.course.location}
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <User size={12} /> {item.course.teacher}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-title-row">
            <h2 className="card-title">
              <BookOpen size={16} color="var(--primary)" /> 明日课程预告
            </h2>
            <span className="muted-text">{summary.tomorrowCourses.length} 门课程</span>
          </div>
          {summary.tomorrowCourses.length === 0 ? (
            <div className="muted-text" style={{ padding: '8px 0', textAlign: 'center' }}>明日无排课</div>
          ) : (
            <div className="timeline-list">
              {summary.tomorrowCourses.map((item) => (
                <div
                  key={`tm-${item.course.id}`}
                  className="timeline-card"
                  onClick={() => onSelectCourse(item.course)}
                >
                  <span
                    className="timeline-accent-bar"
                    style={{ backgroundColor: item.course.color }}
                    aria-hidden="true"
                  />
                  <div className="timeline-time-col">
                    <span>{item.startTime}</span>
                    <span style={{ fontWeight: 500, color: 'var(--text-muted)' }}>
                      {item.endTime}
                    </span>
                  </div>
                  <div className="timeline-body">
                    <div className="timeline-name">{item.course.name}</div>
                    <div className="timeline-meta">
                      <span>{item.course.location}</span>
                      <span>
                        第{item.course.startSection}-{item.course.endSection}节
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {/* 期末考试安排与倒计时 */}
      <div className="card" style={{ marginTop: 12 }}>
        <div className="card-title-row">
          <h2 className="card-title">
            <GraduationCap size={16} color="var(--primary)" /> 期末考试安排
          </h2>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn btn-soft btn-sm" onClick={onGoToImportExams}>
              导入考试
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={onAddExam}>
              <Plus size={13} /> 添加
            </button>
          </div>
        </div>

        {exams.length === 0 ? (
          <div className="muted-text" style={{ padding: '6px 0', fontSize: 12.5, lineHeight: 1.55 }}>
            暂未导入考试安排。点击右上角「导入考试」可直连强智教务抓取公共课期末考核安排，或粘贴表格 / 手动添加，支持一键导入系统日历提醒。
          </div>
        ) : (
          <div className="timeline-list">
            {sortExamsForDisplay(exams, now).map((exam) => {
              const cd = getExamCountdownStatus(exam, now);
              return (
                <div
                  key={exam.id}
                  className={`timeline-card ${cd.status === 'finished' ? 'finished' : ''}`}
                  onClick={() => onSelectExam(exam)}
                >
                  <span
                    className="timeline-accent-bar"
                    style={{ backgroundColor: exam.color }}
                    aria-hidden="true"
                  />
                  <div className="timeline-time-col" style={{ minWidth: 68 }}>
                    <span style={{ fontSize: 11.5 }}>{exam.examDate.slice(5)}</span>
                    <span style={{ fontWeight: 600, color: 'var(--text-muted)', marginTop: 2 }}>
                      {exam.startTime}
                    </span>
                  </div>
                  <div className="timeline-body">
                    <div className="timeline-title-row">
                      <span className="timeline-name">{exam.courseName}</span>
                      <span
                        className="btn-sm"
                        style={{
                          background:
                            cd.status === 'ongoing'
                              ? '#dc2626'
                              : cd.status === 'upcoming' && cd.daysLeft <= 3
                                ? 'rgba(220, 38, 38, 0.14)'
                                : cd.status === 'upcoming'
                                  ? 'var(--primary-soft)'
                                  : 'rgba(148,163,184,0.18)',
                          color:
                            cd.status === 'ongoing'
                              ? '#fff'
                              : cd.status === 'upcoming' && cd.daysLeft <= 3
                                ? '#dc2626'
                                : cd.status === 'upcoming'
                                  ? 'var(--primary-text, var(--primary))'
                                  : 'var(--text-sub)',
                          fontWeight: 800,
                        }}
                      >
                        {cd.label}
                      </span>
                    </div>
                    <div className="timeline-meta">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <MapPin size={12} /> {exam.campus ? `${exam.campus} · ` : ''}
                        {exam.location}
                        {exam.seatNumber ? ` · ${exam.seatNumber}号座` : ''}
                      </span>
                      <span>
                        {exam.startTime}-{exam.endTime}
                        {exam.examType ? ` · ${exam.examType}` : ''}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
