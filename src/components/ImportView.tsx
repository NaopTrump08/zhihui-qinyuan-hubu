import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Code2,
  Compass,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { isAndroidNative, openNativeCalendarIcs } from '../native/islandBridge';
import type { AppSettings, CourseItem, ExamItem } from '../types/schedule';
import { exportExamsToIcs, parseExamSchedule } from '../utils/examParser';
import { NeumorphicSwitch } from './NeumorphicSwitch';
import {
  BOOKMARKLET_EXTRACTOR_SCRIPT,
  CSV_TEMPLATE_CONTENT,
  decodeCsvBuffer,
  exportToCsv,
  exportToIcs,
  extractRichClipboardTimetableHtml,
  isLikelyTruncatedConsolePayload,
  parseCsvTimetable,
  parseHubuHtmlTimetable,
} from '../utils/timetableParser';

interface ImportViewProps {
  courses: CourseItem[];
  exams: ExamItem[];
  settings: AppSettings;
  onReplaceCourses: (courses: CourseItem[]) => void;
  onMergeCourses: (courses: CourseItem[]) => void;
  onReplaceExams: (exams: ExamItem[]) => void;
  onMergeExams: (exams: ExamItem[]) => void;
  onAddExamManual: () => void;
  onClearAllExams: () => void;
  onOpenCoursePortal?: () => void;
  onOpenExamPortal: () => void;
  onBack?: () => void;
  onLoadDemo: () => void;
  onClearAll: () => void;
  onExportBackup: () => string;
  onRestoreBackup: (rawText: string) => { ok: boolean; count: number; message: string };
  onNotify: (msg: string) => void;
}

async function exportOrShareFile(
  content: string,
  filename: string,
  mimeType: string,
): Promise<'shared' | 'downloaded' | 'native-ics' | 'copied' | 'failed'> {
  if (isAndroidNative() && filename.toLowerCase().endsWith('.ics')) {
    const ok = await openNativeCalendarIcs(content);
    if (ok) return 'native-ics';
  }
  try {
    const file = new File([content], filename, { type: mimeType });
    const nav = navigator as Navigator & {
      canShare?: (data: ShareData) => boolean;
      share?: (data: ShareData) => Promise<void>;
    };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      await nav.share({ files: [file], title: filename });
      return 'shared';
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'shared';
    }
  }
  // Android WebView 拦截不到 blob: download，优先写入剪贴板并如实反馈，不假装已导出文件
  if (isAndroidNative()) {
    try {
      await navigator.clipboard.writeText(content);
      return 'copied';
    } catch {
      return 'failed';
    }
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return 'downloaded';
}

export const ImportView: React.FC<ImportViewProps> = ({
  courses,
  exams,
  settings,
  onReplaceCourses,
  onMergeCourses,
  onReplaceExams,
  onMergeExams,
  onAddExamManual,
  onClearAllExams,
  onOpenCoursePortal,
  onOpenExamPortal,
  onBack,
  onLoadDemo,
  onClearAll,
  onExportBackup,
  onRestoreBackup,
  onNotify,
}) => {
  const htmlFileRef = useRef<HTMLInputElement>(null);
  const csvFileRef = useRef<HTMLInputElement>(null);
  const examFileRef = useRef<HTMLInputElement>(null);
  const [pasteContent, setPasteContent] = useState('');
  const [examPasteContent, setExamPasteContent] = useState('');
  const [replaceOnImport, setReplaceOnImport] = useState(true);
  const [replaceExamsOnImport, setReplaceExamsOnImport] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'clearCourses' | 'clearExams' | 'loadDemo' | null>(null);

  const applyImportedExams = (parsed: ExamItem[], label: string) => {
    if (parsed.length === 0) {
      onNotify(`未从${label}中识别出考试安排，请确保包含课程名与考试日期/时间。`);
      return;
    }
    if (replaceExamsOnImport) {
      onReplaceExams(parsed);
      onNotify(`已从${label}替换导入 ${parsed.length} 场考试安排！`);
    } else {
      onMergeExams(parsed);
      onNotify(`已从${label}合并导入 ${parsed.length} 场考试安排！`);
    }
  };

  const handleExamFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = decodeCsvBuffer(await file.arrayBuffer());
    const parsed = parseExamSchedule(text, file.name.toLowerCase().endsWith('.csv') ? 'csv' : 'html');
    applyImportedExams(parsed, '考试安排文件');
    e.target.value = '';
  };

  const handleExamPasteParse = () => {
    const parsed = parseExamSchedule(examPasteContent, 'text');
    if (parsed.length > 0) {
      applyImportedExams(parsed, '粘贴内容');
      setExamPasteContent('');
    } else {
      onNotify('未能解析到考试安排。支持直接复制教务「考试安排 / 公共课期末考核安排」表格内容，或按“课程名 2026-12-28 08:30-10:30 教3-105”格式粘贴。');
    }
  };

  const applyImportedCourses = (parsed: CourseItem[], label: string) => {
    if (parsed.length === 0) {
      onNotify(`未从${label}中识别出课程，请检查格式或确认是否为课表页面。`);
      return;
    }
    if (replaceOnImport) {
      onReplaceCourses(parsed);
      onNotify(`已从${label}替换导入 ${parsed.length} 门课程！`);
    } else {
      onMergeCourses(parsed);
      onNotify(`已从${label}合并导入 ${parsed.length} 门课程！`);
    }
  };

  const handleHtmlFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = decodeCsvBuffer(await file.arrayBuffer());
    const restored = onRestoreBackup(text);
    if (restored.ok) {
      onNotify(restored.message);
      e.target.value = '';
      return;
    }
    const parsed = parseHubuHtmlTimetable(text, 'html');
    applyImportedCourses(parsed, 'HTML 网页文件');
    e.target.value = '';
  };

  const handleCsvFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    const parsed = parseCsvTimetable(buffer);
    applyImportedCourses(parsed, 'CSV 课表文件');
    e.target.value = '';
  };

  const handlePasteParse = () => {
    const restored = onRestoreBackup(pasteContent);
    if (restored.ok) {
      onNotify(restored.message);
      setPasteContent('');
      return;
    }
    const parsed = parseHubuHtmlTimetable(pasteContent, 'html');
    if (parsed.length > 0) {
      applyImportedCourses(parsed, '粘贴的网页/脚本提取数据');
      setPasteContent('');
    } else if (isLikelyTruncatedConsolePayload(pasteContent)) {
      onNotify(
        '检测到内容被浏览器控制台省略号 ... 截断！请直接在教务课表页面按 Ctrl+A 全选、Ctrl+C 复制后回到此处 Ctrl+V 粘贴，或点击下方重新复制新版提取脚本运行。',
      );
    } else {
      onNotify('未能解析到课程，请确保粘贴的是教务课表 HTML、提取 JSON 或全量备份数据。');
    }
  };

  const handleCopyFullBackup = async () => {
    const code = onExportBackup();
    try {
      await navigator.clipboard.writeText(code);
      onNotify('已复制全量备份码到剪贴板！重装或换手机后粘贴即可完整恢复。');
    } catch {
      setPasteContent(code);
      onNotify('剪贴板写入受限，已将全量备份码填入下方输入框供全选复制。');
    }
  };

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(BOOKMARKLET_EXTRACTOR_SCRIPT);
      onNotify('已复制浏览器穿透提取脚本！请在教务课表页控制台粘贴运行。');
    } catch {
      onNotify('剪贴板受限，请手动复制脚本代码。');
    }
  };

  return (
    <div>
      {onBack && (
        <div className="settings-subpage-header" style={{ marginBottom: 10 }}>
          <button type="button" className="settings-back-btn" onClick={onBack}>
            <ArrowLeft size={16} /> 返回
          </button>
          <div className="settings-subpage-title">课表与考试导入导出</div>
          <span style={{ width: 64 }} />
        </div>
      )}
      <div className="hero-header">
        <div className="hero-top-row">
          <h1 className="hero-title">课表与考试导入导出</h1>
          <span className="pill-badge">
            {courses.length} 门课 · {exams.length} 场考试
          </span>
        </div>
      </div>

      {/* 期末考试安排导入专区 */}
      <div className="card">
        <div className="card-title-row">
          <h2 className="card-title">
            <GraduationCap size={16} color="var(--primary)" /> 导入期末考试安排
          </h2>
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            <span>覆盖旧考试</span>
            <NeumorphicSwitch
              size="sm"
              checked={replaceExamsOnImport}
              onChange={(checked) => setReplaceExamsOnImport(checked)}
            />
          </label>
        </div>

        <input
          ref={examFileRef}
          type="file"
          accept=".html,.htm,.csv,.txt"
          hidden
          onChange={handleExamFileUpload}
        />

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          <button type="button" className="btn btn-primary btn-sm" onClick={onOpenExamPortal}>
            <GraduationCap size={14} /> 强智教务一键抓取考试
          </button>
          <button
            type="button"
            className="btn btn-soft btn-sm"
            onClick={() => examFileRef.current?.click()}
          >
            <Upload size={14} /> 上传考试 HTML / CSV
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={onAddExamManual}>
            <Plus size={14} /> 手动添加考试
          </button>
          {exams.length > 0 && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={async () => {
                const mode = await exportOrShareFile(
                  exportExamsToIcs(exams, Math.max(30, settings.islandReminder.leadMinutes)),
                  '智慧琴园期末考试安排.ics',
                  'text/calendar;charset=utf-8',
                );
                if (mode === 'native-ics') {
                  onNotify('已调起系统日历导入期末考试安排与提醒！');
                } else if (mode === 'downloaded') {
                  onNotify('已导出期末考试日历 (.ics)，用系统日历打开可触发原生考试提醒！');
                } else if (mode === 'copied') {
                  onNotify('已复制考试日历 (.ics) 内容到剪贴板，可保存为 .ics 文件导入日历');
                } else if (mode === 'failed') {
                  onNotify('导出考试日历失败，请尝试在设置页导出系统日历');
                }
              }}
            >
              <Calendar size={14} /> 导出考试日历 (.ics)
            </button>
          )}
        </div>

        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">粘贴教务「公共课期末考核安排 / 考试安排」表格或通知文本</label>
          <textarea
            className="form-textarea"
            style={{ minHeight: 84 }}
            placeholder="直接复制强智教务考试安排表粘贴到此，或每行输入：高等数学A(上) 2026-12-28 08:30-10:30 教3-105 18座"
            value={examPasteContent}
            onChange={(e) => setExamPasteContent(e.target.value)}
            onPaste={(e) => {
              const html = e.clipboardData?.getData('text/html');
              if (html && /<table/i.test(html)) {
                const parsed = parseExamSchedule(html, 'html');
                if (parsed.length > 0) {
                  e.preventDefault();
                  setExamPasteContent(html);
                  onNotify(`已识别剪贴板中的 ${parsed.length} 场考试安排，点击「解析并导入考试」即可保存！`);
                }
              }
            }}
          />
          <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!examPasteContent.trim()}
              onClick={handleExamPasteParse}
            >
              解析并导入考试
            </button>
            {exams.length > 0 && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => {
                  if (confirmAction !== 'clearExams') {
                    setConfirmAction('clearExams');
                    onNotify('为防误删，请再点一次「确认清空考试」');
                    return;
                  }
                  setConfirmAction(null);
                  onClearAllExams();
                  onNotify('已清空所有考试安排');
                }}
              >
                <Trash2 size={13} /> {confirmAction === 'clearExams' ? '确认清空考试' : `清空考试 (${exams.length})`}
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="responsive-two-col">
        <div className="card">
          <div className="card-title-row">
          <h2 className="card-title">
            <Upload size={16} color="var(--primary)" /> 多渠道导入课表
          </h2>
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            <span>覆盖旧课表</span>
            <NeumorphicSwitch
              size="sm"
              checked={replaceOnImport}
              onChange={(checked) => setReplaceOnImport(checked)}
            />
          </label>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          <input
            ref={htmlFileRef}
            type="file"
            accept=".html,.htm,.txt,.json"
            hidden
            onChange={handleHtmlFileUpload}
          />
          <input
            ref={csvFileRef}
            type="file"
            accept=".csv,text/csv"
            hidden
            onChange={handleCsvFileUpload}
          />
          {onOpenCoursePortal && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={onOpenCoursePortal}
            >
              <Compass size={15} /> 强智教务一键抓取课表
            </button>
          )}
          <button
            type="button"
            className={`btn ${onOpenCoursePortal ? 'btn-soft' : 'btn-primary'}`}
            onClick={() => htmlFileRef.current?.click()}
          >
            <FileText size={15} /> 上传教务 HTML 文件
          </button>
          <button
            type="button"
            className="btn btn-soft"
            onClick={() => csvFileRef.current?.click()}
          >
            <FileSpreadsheet size={15} /> 导入 CSV 课表
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={async () => {
              const mode = await exportOrShareFile(
                CSV_TEMPLATE_CONTENT,
                '湖北大学课表模板(WakeUp兼容).csv',
                'text/csv;charset=utf-8',
              );
              if (mode === 'downloaded') onNotify('已下载 CSV 模板');
              else if (mode === 'copied') onNotify('已复制 CSV 模板内容到剪贴板');
            }}
          >
            <Download size={13} /> 下载 CSV 模板
          </button>
        </div>

        <div className="form-group">
          <label className="form-label">粘贴教务页面 HTML / 提取脚本输出 JSON</label>
          <p className="muted-text" style={{ margin: '0 0 6px', lineHeight: 1.5 }}>
            {isAndroidNative()
              ? '💡 推荐使用上方「强智教务一键抓取课表」；或在手机浏览器教务课表页全选复制表格后粘贴到下方导入。'
              : '💡 最简方式：在教务「学期理论课表」页面全选复制表格后，回到下方输入框粘贴即可导入！'}
          </p>
          <textarea
            className="form-textarea"
            placeholder={
              isAndroidNative()
                ? '在此粘贴从强智教务复制的课表表格、HTML 源码或全量备份码...'
                : '在教务课表页全选复制后在此粘贴，或粘贴一键提取脚本输出...'
            }
            value={pasteContent}
            onChange={(e) => setPasteContent(e.target.value)}
            onPaste={(e) => {
              const rich = extractRichClipboardTimetableHtml(e.clipboardData);
              if (rich) {
                e.preventDefault();
                setPasteContent(rich.html);
                onNotify(`已识别剪贴板中的课表表格（共 ${rich.count} 门课），点击「解析并导入」即可导入！`);
              }
            }}
          />
          <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!pasteContent.trim()}
              onClick={handlePasteParse}
            >
              解析并导入
            </button>
            <button
              type="button"
              className="btn btn-soft btn-sm"
              onClick={() => {
                if (courses.length > 0 && confirmAction !== 'loadDemo') {
                  setConfirmAction('loadDemo');
                  onNotify('当前已有课表，再点一次确认覆盖为湖大示例课表');
                  return;
                }
                setConfirmAction(null);
                onLoadDemo();
              }}
            >
              {confirmAction === 'loadDemo' ? '确认覆盖示例课表' : '恢复湖大示例课表'}
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={courses.length === 0}
              onClick={() => {
                if (confirmAction !== 'clearCourses') {
                  setConfirmAction('clearCourses');
                  onNotify('为防误删，请再点一次「确认清空课表」');
                  return;
                }
                setConfirmAction(null);
                onClearAll();
                onNotify('已清空所有课程');
              }}
            >
              <Trash2 size={13} /> {confirmAction === 'clearCourses' ? '确认清空课表' : '清空课表'}
            </button>
          </div>
        </div>

        <div
          style={{
            padding: 10,
            borderRadius: 12,
            background: 'var(--bg-recessed)',
            border: '1px dashed var(--border-subtle)',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span
              style={{
                fontSize: 12.5,
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <Code2 size={14} color="var(--primary)" /> 电脑浏览器一键提取脚本
            </span>
            <button type="button" className="btn btn-soft btn-sm" onClick={handleCopyScript}>
              <Copy size={12} /> 复制脚本
            </button>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-title-row">
          <h2 className="card-title">
            <Download size={16} color="var(--primary)" /> 备份与系统日历导出
          </h2>
          <span className="muted-text">含提前 {settings.islandReminder.leadMinutes} 分钟提醒</span>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleCopyFullBackup}
          >
            <Copy size={14} /> 复制全量备份码
          </button>
          <button
            type="button"
            className="btn btn-soft"
            onClick={async () => {
              const mode = await exportOrShareFile(
                onExportBackup(),
                '智慧琴园全量备份.json',
                'application/json;charset=utf-8',
              );
              if (mode === 'downloaded') {
                onNotify('已导出智慧琴园全量备份 (.json)');
              } else if (mode === 'copied') {
                onNotify('已将全量备份 JSON 复制到剪贴板，可粘贴保存至备忘录或文件');
              } else if (mode === 'failed') {
                onNotify('导出受限，请改用左侧「复制全量备份码」');
              }
            }}
          >
            导出全量备份 (.json)
          </button>
          <button
            type="button"
            className="btn btn-soft"
            disabled={courses.length === 0}
            onClick={async () => {
              const mode = await exportOrShareFile(
                exportToCsv(courses),
                '智慧琴园课表导出.csv',
                'text/csv;charset=utf-8',
              );
              if (mode === 'downloaded') {
                onNotify('已导出 CSV（兼容 WakeUp 导入）');
              } else if (mode === 'copied') {
                onNotify('已复制 CSV 课表内容到剪贴板，可保存为 .csv 导入其他课表');
              } else if (mode === 'failed') {
                onNotify('CSV 导出受限，请在浏览器版本中使用文件下载');
              }
            }}
          >
            导出 CSV (WakeUp 兼容)
          </button>
          <button
            type="button"
            className="btn btn-outline"
            disabled={courses.length === 0}
            onClick={async () => {
              const mode = await exportOrShareFile(
                exportToIcs(
                  courses,
                  settings.semesterStartMonday,
                  settings.bellSchedule,
                  settings.islandReminder.enabled
                    ? settings.islandReminder.leadMinutes
                    : 0,
                ),
                '智慧琴园课表.ics',
                'text/calendar;charset=utf-8',
              );
              if (mode === 'native-ics') {
                onNotify('已调起系统日历导入课表与课前提醒！');
              } else if (mode === 'downloaded') {
                onNotify('已导出含课前提醒的 .ics 日历文件！');
              } else if (mode === 'copied') {
                onNotify('已复制日历 .ics 内容到剪贴板');
              } else if (mode === 'failed') {
                onNotify('日历导出受限，请前往设置页使用系统日历直连导出');
              }
            }}
          >
            导出系统日历 (.ics)
          </button>
        </div>
      </div>
      </div>
    </div>
  );
};
