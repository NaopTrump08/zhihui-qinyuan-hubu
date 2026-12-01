import React, { useRef, useState } from 'react';
import {
  Code2,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AppSettings, CourseItem } from '../types/schedule';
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
  settings: AppSettings;
  onReplaceCourses: (courses: CourseItem[]) => void;
  onMergeCourses: (courses: CourseItem[]) => void;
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
): Promise<'shared' | 'downloaded'> {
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
  settings,
  onReplaceCourses,
  onMergeCourses,
  onLoadDemo,
  onClearAll,
  onExportBackup,
  onRestoreBackup,
  onNotify,
}) => {
  const htmlFileRef = useRef<HTMLInputElement>(null);
  const csvFileRef = useRef<HTMLInputElement>(null);
  const [pasteContent, setPasteContent] = useState('');
  const [replaceOnImport, setReplaceOnImport] = useState(true);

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
      <div className="hero-header">
        <div className="hero-top-row">
          <h1 className="hero-title">课表导入与导出</h1>
          <span className="pill-badge">共 {courses.length} 门课</span>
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
              gap: 8,
              fontSize: 12.5,
              fontWeight: 600,
              cursor: 'pointer',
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
          <button
            type="button"
            className="btn btn-primary"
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
            onClick={() => {
              void exportOrShareFile(
                CSV_TEMPLATE_CONTENT,
                '湖北大学课表模板(WakeUp兼容).csv',
                'text/csv;charset=utf-8',
              );
            }}
          >
            <Download size={13} /> 下载 CSV 模板
          </button>
        </div>

        <div className="form-group">
          <label className="form-label">粘贴教务页面 HTML / 提取脚本输出 JSON</label>
          <p className="muted-text" style={{ margin: '0 0 6px', lineHeight: 1.5 }}>
            💡 最简方式：在教务「学期理论课表」页面直接按 <strong>Ctrl+A</strong> 全选、
            <strong>Ctrl+C</strong> 复制，回到下方输入框 <strong>Ctrl+V</strong> 粘贴即可导入！
          </p>
          <textarea
            className="form-textarea"
            placeholder="在教务课表页按 Ctrl+A → Ctrl+C 后在此 Ctrl+V，或粘贴一键提取脚本输出..."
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
            <button type="button" className="btn btn-soft btn-sm" onClick={onLoadDemo}>
              恢复湖大示例课表
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => {
                onClearAll();
                onNotify('已清空所有课程');
              }}
            >
              <Trash2 size={13} /> 清空课表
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
              if (mode === 'downloaded') {
                onNotify('已导出含课前提醒的 .ics 日历文件！');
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
