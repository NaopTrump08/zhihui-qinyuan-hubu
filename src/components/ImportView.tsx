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
  exportToCsv,
  exportToIcs,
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
  onNotify: (msg: string) => void;
}

function downloadBlob(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const ImportView: React.FC<ImportViewProps> = ({
  courses,
  settings,
  onReplaceCourses,
  onMergeCourses,
  onLoadDemo,
  onClearAll,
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
    const text = await file.text();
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
    const parsed = parseHubuHtmlTimetable(pasteContent, 'html');
    if (parsed.length > 0) {
      applyImportedCourses(parsed, '粘贴的网页/脚本提取数据');
      setPasteContent('');
    } else {
      onNotify('未能解析到课程，请确保粘贴的是教务课表完整 HTML 或提取脚本生成的 JSON。');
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
            onClick={() =>
              downloadBlob(
                CSV_TEMPLATE_CONTENT,
                '湖北大学课表模板(WakeUp兼容).csv',
                'text/csv;charset=utf-8',
              )
            }
          >
            <Download size={13} /> 下载 CSV 模板
          </button>
        </div>

        <div className="form-group">
          <label className="form-label">粘贴教务页面 HTML / 提取脚本输出 JSON</label>
          <textarea
            className="form-textarea"
            placeholder="在此粘贴 HTML 源码或一键提取脚本复制的内容..."
            value={pasteContent}
            onChange={(e) => setPasteContent(e.target.value)}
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
            className="btn btn-soft"
            disabled={courses.length === 0}
            onClick={() => {
              downloadBlob(
                exportToCsv(courses),
                '智慧琴园课表导出.csv',
                'text/csv;charset=utf-8',
              );
              onNotify('已导出 CSV（兼容 WakeUp 导入）');
            }}
          >
            导出 CSV (WakeUp 兼容)
          </button>
          <button
            type="button"
            className="btn btn-outline"
            disabled={courses.length === 0}
            onClick={() => {
              downloadBlob(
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
              onNotify('已导出含课前提醒的 .ics 日历文件！');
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
