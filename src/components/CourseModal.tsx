import React, { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { COURSE_COLOR_PALETTE } from '../constants/hubuPresets';
import type { BellPeriod, CourseItem, DayOfWeek } from '../types/schedule';
import { formatWeeksCompact } from '../utils/weekParser';

interface CourseModalProps {
  initialCourse: Partial<CourseItem> | null;
  slotSiblings?: CourseItem[];
  maxWeeks: number;
  bellSchedule: BellPeriod[];
  onOpenBellModal?: () => void;
  onSave: (course: CourseItem) => void;
  onDelete: (id: string) => void;
  onSwitchCourse?: (course: CourseItem) => void;
  onClose: () => void;
}

const DAY_OPTIONS: { value: DayOfWeek; label: string }[] = [
  { value: 1, label: '星期一' },
  { value: 2, label: '星期二' },
  { value: 3, label: '星期三' },
  { value: 4, label: '星期四' },
  { value: 5, label: '星期五' },
  { value: 6, label: '星期六' },
  { value: 7, label: '星期日' },
];

export const CourseModal: React.FC<CourseModalProps> = ({
  initialCourse,
  slotSiblings = [],
  maxWeeks,
  bellSchedule,
  onOpenBellModal,
  onSave,
  onDelete,
  onSwitchCourse,
  onClose,
}) => {
  const isEditing = Boolean(initialCourse?.id);

  const [name, setName] = useState(initialCourse?.name || '');
  const [teacher, setTeacher] = useState(initialCourse?.teacher || '');
  const [location, setLocation] = useState(initialCourse?.location || '');
  const [dayOfWeek, setDayOfWeek] = useState<DayOfWeek>(initialCourse?.dayOfWeek || 1);
  const [startSection, setStartSection] = useState(initialCourse?.startSection || 1);
  const scheduleMax = bellSchedule.reduce((max, bell) => Math.max(max, bell.section), 1);
  const maxSection = Math.max(
    scheduleMax,
    initialCourse?.startSection || 1,
    initialCourse?.endSection || 1,
  );
  const [endSection, setEndSection] = useState(
    initialCourse?.endSection || Math.min(maxSection, (initialCourse?.startSection || 1) + 1),
  );
  const [weeks, setWeeks] = useState<number[]>(
    initialCourse?.weeks && initialCourse.weeks.length > 0
      ? initialCourse.weeks
      : Array.from({ length: 16 }, (_, i) => i + 1),
  );
  const [color, setColor] = useState(initialCourse?.color || COURSE_COLOR_PALETTE[0]);
  const [note, setNote] = useState(initialCourse?.note || '');

  const normStart = Math.max(1, Math.min(maxSection, startSection));
  const normEnd = Math.max(normStart, Math.min(maxSection, endSection));
  const startBell = bellSchedule.find((b) => b.section === normStart);
  const endBell = bellSchedule.find((b) => b.section === normEnd);
  const clockSpanText =
    startBell && endBell ? `${startBell.startTime}-${endBell.endTime}` : '';

  const toggleWeek = (w: number) => {
    setWeeks((prev) =>
      prev.includes(w) ? prev.filter((item) => item !== w) : [...prev, w].sort((a, b) => a - b),
    );
  };

  const applyWeekPreset = (mode: 'all16' | 'odd' | 'even' | 'clear') => {
    if (mode === 'clear') {
      setWeeks([]);
      return;
    }
    const base = Array.from({ length: Math.min(16, maxWeeks) }, (_, i) => i + 1);
    if (mode === 'all16') setWeeks(base);
    if (mode === 'odd') setWeeks(base.filter((w) => w % 2 === 1));
    if (mode === 'even') setWeeks(base.filter((w) => w % 2 === 0));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const finalStart = Math.max(1, Math.min(maxSection, startSection));
    const finalEnd = Math.max(finalStart, Math.min(maxSection, endSection));
    const finalWeeks = weeks.length > 0 ? weeks : [1];

    onSave({
      id: initialCourse?.id || `manual-${Date.now().toString(36)}`,
      name: name.trim(),
      teacher: teacher.trim() || '待定',
      location: location.trim() || '待定',
      dayOfWeek,
      startSection: finalStart,
      endSection: finalEnd,
      weeks: finalWeeks,
      weekText: formatWeeksCompact(finalWeeks),
      color,
      note: note.trim() || undefined,
      source: initialCourse?.source || 'manual',
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="card-title-row" style={{ marginBottom: 12 }}>
          <h3 className="card-title">{isEditing ? '课程详情与编辑' : '新增课程'}</h3>
          <button type="button" className="btn btn-outline btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        {slotSiblings.length > 1 && onSwitchCourse && (
          <div style={{ marginBottom: 12 }}>
            <div className="form-label">同格课程（{slotSiblings.length}）</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {slotSiblings.map((sib) => (
                <button
                  key={sib.id}
                  type="button"
                  className={`btn btn-sm ${
                    sib.id === initialCourse?.id ? 'btn-primary' : 'btn-soft'
                  }`}
                  onClick={() => onSwitchCourse(sib)}
                >
                  {sib.name} ({formatWeeksCompact(sib.weeks)})
                </button>
              ))}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">课程名称 *</label>
            <input
              className="form-input"
              required
              placeholder="例如：高等数学 A(上)"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="form-row-2">
            <div className="form-group">
              <label className="form-label">上课地点 / 教室</label>
              <input
                className="form-input"
                placeholder="例如：教三 302"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label className="form-label">任课教师</label>
              <input
                className="form-input"
                placeholder="例如：张明远"
                value={teacher}
                onChange={(e) => setTeacher(e.target.value)}
              />
            </div>
          </div>

          <div className="form-row-2">
            <div className="form-group">
              <label className="form-label">星期</label>
              <select
                className="form-select"
                value={dayOfWeek}
                onChange={(e) => setDayOfWeek(Number(e.target.value) as DayOfWeek)}
              >
                {DAY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 4,
                  marginBottom: 5,
                }}
              >
                <label className="form-label" style={{ marginBottom: 0 }}>
                  节次{clockSpanText ? ` (${clockSpanText})` : '范围'}
                </label>
                {onOpenBellModal && (
                  <button
                    type="button"
                    className="btn-link-compact"
                    onClick={onOpenBellModal}
                  >
                    改课时
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="number"
                  min={1}
                  max={maxSection}
                  className="form-input"
                  value={startSection}
                  onChange={(e) => setStartSection(Number(e.target.value))}
                />
                <span>-</span>
                <input
                  type="number"
                  min={1}
                  max={maxSection}
                  className="form-input"
                  value={endSection}
                  onChange={(e) => setEndSection(Number(e.target.value))}
                />
              </div>
            </div>
          </div>

          <div className="form-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <label className="form-label" style={{ marginBottom: 0 }}>
                上课周次（{formatWeeksCompact(weeks)}）
              </label>
              <div style={{ display: 'flex', gap: 4 }}>
                <button type="button" className="btn btn-soft btn-sm" onClick={() => applyWeekPreset('all16')}>
                  1-16周
                </button>
                <button type="button" className="btn btn-soft btn-sm" onClick={() => applyWeekPreset('odd')}>
                  单周
                </button>
                <button type="button" className="btn btn-soft btn-sm" onClick={() => applyWeekPreset('even')}>
                  双周
                </button>
              </div>
            </div>
            <div className="week-picker-grid">
              {Array.from({ length: maxWeeks }, (_, i) => i + 1).map((w) => (
                <button
                  key={w}
                  type="button"
                  className={`week-pill-btn ${weeks.includes(w) ? 'selected' : ''}`}
                  onClick={() => toggleWeek(w)}
                >
                  {w}
                </button>
              ))}
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">卡片颜色</label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {COURSE_COLOR_PALETTE.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setColor(hex)}
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: '50%',
                    border: color === hex ? '3px solid var(--text-main)' : '2px solid transparent',
                    backgroundColor: hex,
                    cursor: 'pointer',
                  }}
                />
              ))}
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">备注</label>
            <input
              className="form-input"
              placeholder="可选：实验分组、教材信息等"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginTop: 14 }}>
            {isEditing && initialCourse?.id ? (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => onDelete(initialCourse.id!)}
              >
                <Trash2 size={15} /> 删除
              </button>
            ) : (
              <span />
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-outline" onClick={onClose}>
                取消
              </button>
              <button type="submit" className="btn btn-primary">
                保存课程
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
