import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Clock,
  MapPin,
  Sparkles,
  User,
  BookOpen,
  ArrowRight,
} from 'lucide-react';
import type { BellPeriod, CourseItem } from '../types/schedule';
import { formatDurationText, formatRemainUntil, getTodayScheduleStatus } from '../utils/todayEngine';
import { getIsoDayOfWeek } from '../utils/weekParser';

interface TodayViewProps {
  courses: CourseItem[];
  currentWeek: number;
  bellSchedule: BellPeriod[];
  onSelectCourse: (course: CourseItem) => void;
  onGoToPortal: () => void;
  onLoadDemo: () => void;
}

const WEEKDAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export const TodayView: React.FC<TodayViewProps> = ({
  courses,
  currentWeek,
  bellSchedule,
  onSelectCourse,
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
          ) : summary.nextCourse ? (
            <div>
              <div style={{ fontSize: 12, opacity: 0.9 }}>
                下一节 · {formatRemainUntil(summary.nextCourse.minutesUntilStart || 0, summary.nextCourse.dayOffset)}
              </div>
              <div style={{ fontSize: 17, fontWeight: 700, marginTop: 4 }}>
                {summary.nextCourse.course.name}
              </div>
              <div style={{ fontSize: 12, opacity: 0.92, marginTop: 2 }}>
                {summary.nextCourse.course.location} · 第{' '}
                {summary.nextCourse.course.startSection}-{summary.nextCourse.course.endSection} 节（
                {summary.nextCourse.startTime}）
              </div>
            </div>
          ) : summary.todayCourses.length > 0 ? (
            <div style={{ fontSize: 15, fontWeight: 700 }}>今日课程已全部结束（{summary.todayCourses.length} 门）</div>
          ) : (
            <div style={{ fontSize: 15, fontWeight: 700 }}>今日无排课</div>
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
                  style={{ borderLeft: `4px solid ${item.course.color}` }}
                  onClick={() => onSelectCourse(item.course)}
                >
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
                  style={{ borderLeft: `4px solid ${item.course.color}` }}
                  onClick={() => onSelectCourse(item.course)}
                >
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
    </div>
  );
};
