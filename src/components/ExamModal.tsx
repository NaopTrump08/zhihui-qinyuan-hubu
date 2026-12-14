import React, { useEffect, useState } from 'react';
import { Calendar, Clock, MapPin, Trash2, X } from 'lucide-react';
import type { ExamItem } from '../types/schedule';

interface ExamModalProps {
  initialExam: Partial<ExamItem>;
  onSave: (exam: ExamItem) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}

const COLOR_SWATCHES = [
  '#DC2626',
  '#EA580C',
  '#D97706',
  '#0B7050',
  '#0891B2',
  '#2563EB',
  '#7C3AED',
  '#DB2777',
];

function getDefaultExamDate(): string {
  const d = new Date(Date.now() + 7 * 24 * 3600 * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const ExamModal: React.FC<ExamModalProps> = ({
  initialExam,
  onSave,
  onDelete,
  onClose,
}) => {
  const isEditing = Boolean(initialExam.id);
  const [courseName, setCourseName] = useState(initialExam.courseName || '');
  const [examDate, setExamDate] = useState(initialExam.examDate || getDefaultExamDate());
  const [startTime, setStartTime] = useState(initialExam.startTime || '08:30');
  const [endTime, setEndTime] = useState(initialExam.endTime || '10:30');
  const [location, setLocation] = useState(initialExam.location || '');
  const [campus, setCampus] = useState(initialExam.campus || '');
  const [seatNumber, setSeatNumber] = useState(initialExam.seatNumber || '');
  const [examType, setExamType] = useState(initialExam.examType || '期末考核');
  const [teacher, setTeacher] = useState(initialExam.teacher || '');
  const [note, setNote] = useState(initialExam.note || '');
  const [color, setColor] = useState(initialExam.color || COLOR_SWATCHES[0]);
  const [timeError, setTimeError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setCourseName(initialExam.courseName || '');
    setExamDate(initialExam.examDate || getDefaultExamDate());
    setStartTime(initialExam.startTime || '08:30');
    setEndTime(initialExam.endTime || '10:30');
    setLocation(initialExam.location || '');
    setCampus(initialExam.campus || '');
    setSeatNumber(initialExam.seatNumber || '');
    setExamType(initialExam.examType || '期末考核');
    setTeacher(initialExam.teacher || '');
    setNote(initialExam.note || '');
    setColor(initialExam.color || COLOR_SWATCHES[0]);
    setTimeError('');
    setConfirmDelete(false);
  }, [initialExam]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseName.trim() || !examDate.trim()) return;
    const s = startTime.trim() || '08:30';
    const end = endTime.trim() || '10:30';
    if (end <= s) {
      setTimeError('结束时间需晚于开考时间');
      return;
    }
    setTimeError('');
    onSave({
      id: initialExam.id || `exam-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      courseName: courseName.trim(),
      examDate: examDate.trim(),
      startTime: s,
      endTime: end,
      location: location.trim() || '待定考场',
      campus: campus.trim() || undefined,
      seatNumber: seatNumber.trim() || undefined,
      examType: examType.trim() || undefined,
      teacher: teacher.trim() || undefined,
      note: note.trim() || undefined,
      color,
      source: initialExam.source || 'manual',
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="card-title-row" style={{ marginBottom: 12 }}>
          <h3 className="card-title">
            <Calendar size={16} color="var(--primary)" />{' '}
            {isEditing ? '编辑考试安排' : '手动添加考试安排'}
          </h3>
          <button type="button" className="btn btn-outline btn-sm" onClick={onClose} aria-label="关闭考试弹窗">
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">考试科目名称 *</label>
            <input
              className="form-input"
              required
              placeholder="例如：高等数学A(上) / 大学英语"
              value={courseName}
              onChange={(e) => setCourseName(e.target.value)}
            />
          </div>

          <div className="form-row-2">
            <div className="form-group">
              <label className="form-label">考试日期 *</label>
              <input
                type="date"
                className="form-input"
                required
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label className="form-label">考核方式</label>
              <input
                className="form-input"
                placeholder="闭卷 / 开卷 / 机考 / 公共课"
                value={examType}
                onChange={(e) => setExamType(e.target.value)}
              />
            </div>
          </div>

          <div className="form-row-2">
            <div className="form-group">
              <label className="form-label">
                <Clock size={12} style={{ verticalAlign: -2 }} /> 开考时间
              </label>
              <input
                type="time"
                className="form-input"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label className="form-label">结束时间</label>
              <input
                type="time"
                className="form-input"
                value={endTime}
                onChange={(e) => {
                  setTimeError('');
                  setEndTime(e.target.value);
                }}
              />
            </div>
          </div>
          {timeError && (
            <div style={{ color: '#dc2626', fontSize: 12, fontWeight: 600, marginTop: -6, marginBottom: 10 }}>
              {timeError}
            </div>
          )}

          <div className="form-row-2">
            <div className="form-group">
              <label className="form-label">
                <MapPin size={12} style={{ verticalAlign: -2 }} /> 考场地点
              </label>
              <input
                className="form-input"
                placeholder="例如：教3-105"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label className="form-label">座位号</label>
              <input
                className="form-input"
                placeholder="例如：18"
                value={seatNumber}
                onChange={(e) => setSeatNumber(e.target.value)}
              />
            </div>
          </div>

          <div className="form-row-2">
            <div className="form-group">
              <label className="form-label">校区（可选）</label>
              <input
                className="form-input"
                placeholder="武昌校区 / 阳逻校区"
                value={campus}
                onChange={(e) => setCampus(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label className="form-label">任课/主考教师（可选）</label>
              <input
                className="form-input"
                placeholder="教师姓名"
                value={teacher}
                onChange={(e) => setTeacher(e.target.value)}
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">备注 / 准考证号（可选）</label>
            <input
              className="form-input"
              placeholder="例如：带2B铅笔与计算器"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label">卡片颜色</label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {COLOR_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setColor(hex)}
                  aria-label={`颜色 ${hex}`}
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: '50%',
                    backgroundColor: hex,
                    border: color === hex ? '3px solid var(--text-main)' : '2px solid transparent',
                    cursor: 'pointer',
                  }}
                />
              ))}
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              marginTop: 14,
            }}
          >
            {isEditing && onDelete && initialExam.id ? (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => {
                  if (!confirmDelete) {
                    setConfirmDelete(true);
                    return;
                  }
                  onDelete(initialExam.id!);
                }}
              >
                <Trash2 size={14} /> {confirmDelete ? '再点确认删除' : '删除'}
              </button>
            ) : (
              <span />
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-outline" onClick={onClose}>
                取消
              </button>
              <button type="submit" className="btn btn-primary">
                保存考试
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
