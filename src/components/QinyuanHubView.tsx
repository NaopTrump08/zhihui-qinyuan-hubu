import React, { useEffect, useState } from 'react';
import {
  Compass,
  ExternalLink,
  FileCode2,
  GraduationCap,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { HUBU_OFFICIAL_SHORTCUTS } from '../constants/hubuPresets';
import { isNativeAndroidApp, openQinyuanNativePortal } from '../native/qinyuanBridge';
import type { CourseItem, ExamItem, PortalShortcut } from '../types/schedule';
import { parseExamSchedule } from '../utils/examParser';
import {
  extractRichClipboardTimetableHtml,
  parseHubuHtmlTimetable,
} from '../utils/timetableParser';

interface QinyuanHubViewProps {
  customShortcuts: PortalShortcut[];
  onImportCourses: (courses: CourseItem[], replace: boolean) => void;
  onImportExams: (exams: ExamItem[], replace: boolean) => void;
  onAddCustomShortcut: (shortcut: Omit<PortalShortcut, 'id' | 'category'>) => void;
  onRemoveCustomShortcut: (id: string) => void;
  onSwitchToImportTab: () => void;
  onNotify: (msg: string) => void;
}

export const QinyuanHubView: React.FC<QinyuanHubViewProps> = ({
  customShortcuts,
  onImportCourses,
  onImportExams,
  onAddCustomShortcut,
  onRemoveCustomShortcut,
  onSwitchToImportTab,
  onNotify,
}) => {
  const [webGuideTarget, setWebGuideTarget] = useState<PortalShortcut | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customSubtitle, setCustomSubtitle] = useState('');
  const [customUrl, setCustomUrl] = useState('https://');
  const [wxPasteText, setWxPasteText] = useState('');
  const [confirmDeleteShortcutId, setConfirmDeleteShortcutId] = useState<string | null>(null);

  useEffect(() => {
    if (!webGuideTarget) return undefined;
    const w = window as unknown as { __qinyuanDismissLocalModal?: () => boolean };
    w.__qinyuanDismissLocalModal = () => {
      setWebGuideTarget(null);
      return true;
    };
    return () => {
      delete w.__qinyuanDismissLocalModal;
    };
  }, [webGuideTarget]);

  const nativeMode = isNativeAndroidApp();

  const handleOpenShortcut = async (item: PortalShortcut) => {
    if (nativeMode) {
      try {
        const res = await openQinyuanNativePortal({
          url: item.url,
          title: item.title,
          isCourseEntry: Boolean(item.isCourseEntry || item.id === 'sso-portal'),
          isExamEntry: Boolean(item.isExamEntry),
          targetKeyword: item.targetKeyword,
        });
        if (res.extractedExamPayload) {
          const parsedExams = parseExamSchedule(res.extractedExamPayload, 'portal');
          if (parsedExams.length > 0) {
            onImportExams(parsedExams, false);
            onNotify(`成功从强智教务提取并导入 ${parsedExams.length} 场考试安排！已同步到今日页。`);
          } else {
            onNotify('未在当前页面识别出考试安排表格，请先在教务页点击「查询」展开列表后再点「一键提取考试」。');
          }
        } else if (res.extractedPayload) {
          const parsed = parseHubuHtmlTimetable(res.extractedPayload, 'portal');
          if (parsed.length > 0) {
            onImportCourses(parsed, true);
            onNotify(`成功从智慧琴园提取并导入 ${parsed.length} 门课程！`);
          } else {
            onNotify('未在当前页面检测到课表表格，请打开「个人课表查询」页面后再点提取。');
          }
        }
      } catch (err) {
        onNotify(`打开内置工作台失败：${String(err)}`);
      }
      return;
    }

    // 浏览器模式：新窗口打开官方地址，并弹出辅助引导弹窗
    window.open(item.url, '_blank', 'noopener,noreferrer');
    if (item.isCourseEntry || item.isExamEntry || item.id === 'sso-portal') {
      setWebGuideTarget(item);
    }
  };

  const handleWxTextImport = () => {
    const parsedExams = parseExamSchedule(wxPasteText, 'portal');
    const parsedCourses = parseHubuHtmlTimetable(wxPasteText, 'portal');
    if (parsedExams.length > 0 && parsedCourses.length === 0) {
      onImportExams(parsedExams, false);
      setWxPasteText('');
      onNotify(`已从粘贴内容自动识别并导入 ${parsedExams.length} 场考试安排！`);
      return;
    }
    if (parsedCourses.length > 0) {
      onImportCourses(parsedCourses, false);
      setWxPasteText('');
      onNotify(`已从粘贴内容追加导入 ${parsedCourses.length} 门课程！`);
      return;
    }
    onNotify('未识别到有效课表或考试安排，请粘贴完整表格内容或 HTML 源码。');
  };

  const handleCreateCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customTitle.trim() || !customUrl.trim()) return;
    onAddCustomShortcut({
      title: customTitle.trim(),
      subtitle: customSubtitle.trim() || customUrl.trim(),
      url: customUrl.trim(),
    });
    setCustomTitle('');
    setCustomSubtitle('');
    setCustomUrl('https://');
    setShowAddForm(false);
    onNotify('已添加到智慧琴园自定义入口');
  };

  const academicItems = HUBU_OFFICIAL_SHORTCUTS.filter((s) => s.category === 'academic');
  const campusItems = HUBU_OFFICIAL_SHORTCUTS.filter((s) => s.category === 'campus');

  return (
    <div>
      <div className="hero-header">
        <div className="hero-top-row">
          <div className="hero-brand-row">
            <img src="./logo.png" alt="智慧琴园" className="hero-app-logo" />
            <h1 className="hero-title">智慧琴园</h1>
          </div>
          <span className="pill-badge">
            <ShieldCheck size={13} /> {nativeMode ? 'App 内置直连' : 'Web 双端模式'}
          </span>
        </div>

        <div className="status-spotlight">
          <div style={{ fontSize: 13.5, fontWeight: 700 }}>一键登录并提取个人课表</div>
          <div style={{ fontSize: 11.5, opacity: 0.9, marginTop: 4 }}>
            登录一次自动保持会话与 Cookie，下次直进课表/智慧后勤免重复输密扫码
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-sm"
              style={{ background: '#ffffff', color: 'var(--primary)' }}
              onClick={() => handleOpenShortcut(HUBU_OFFICIAL_SHORTCUTS[0])}
            >
              1. 统一身份认证登录
            </button>
            <button
              type="button"
              className="btn btn-sm"
              style={{
                background: 'rgba(255,255,255,0.28)',
                border: '1px solid rgba(255,255,255,0.52)',
                color: '#ffffff',
                textShadow: '0 1px 3px rgba(0,0,0,0.25)',
              }}
              onClick={() => handleOpenShortcut(HUBU_OFFICIAL_SHORTCUTS[1])}
            >
              2. 提取个人课表
            </button>
            <button
              type="button"
              className="btn btn-sm"
              style={{ background: 'rgba(254,243,199,0.92)', color: '#92400E' }}
              onClick={() => {
                const examShortcut =
                  HUBU_OFFICIAL_SHORTCUTS.find((s) => s.id === 'jwxt-exam') ||
                  HUBU_OFFICIAL_SHORTCUTS[2];
                handleOpenShortcut(examShortcut);
              }}
            >
              3. 提取期末考试
            </button>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-title-row">
          <h2 className="card-title">
            <GraduationCap size={16} color="var(--primary)" /> 教务与学业服务
          </h2>
        </div>
        <div className="portal-grid">
          {academicItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className="portal-item"
              onClick={() => handleOpenShortcut(item)}
            >
              <div className="portal-item-head">
                <span className="portal-item-title">{item.title}</span>
              </div>
              <div className="portal-item-foot">
                <span className="portal-item-action">
                  {nativeMode ? 'App 内打开' : '访问入口'} <ExternalLink size={12} />
                </span>
                {item.badge && <span className="portal-badge">{item.badge}</span>}
              </div>
            </button>
          ))}
        </div>
      </div>

      <div className="card">
        <div className="card-title-row">
          <h2 className="card-title">
            <Compass size={16} color="var(--primary)" /> 门户与校园服务
          </h2>
          <button
            type="button"
            className="btn btn-soft btn-sm"
            onClick={() => setShowAddForm((v) => !v)}
          >
            <Plus size={13} /> 添加常用入口
          </button>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleCreateCustom}
            style={{
              padding: 12,
              borderRadius: 12,
              background: 'var(--bg-page)',
              marginBottom: 12,
            }}
          >
            <div className="form-group">
              <label className="form-label">入口名称 *</label>
              <input
                className="form-input"
                required
                placeholder="例如：湖大研究生院 / 一卡通"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label className="form-label">网址 *</label>
              <input
                className="form-input"
                required
                placeholder="https://..."
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label className="form-label">说明</label>
              <input
                className="form-input"
                placeholder="可选副标题"
                value={customSubtitle}
                onChange={(e) => setCustomSubtitle(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setShowAddForm(false)}
              >
                取消
              </button>
              <button type="submit" className="btn btn-primary btn-sm">
                保存入口
              </button>
            </div>
          </form>
        )}

        <div className="portal-grid">
          {campusItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className="portal-item"
              onClick={() => handleOpenShortcut(item)}
            >
              <div className="portal-item-head">
                <span className="portal-item-title">{item.title}</span>
              </div>
              <div className="portal-item-foot">
                <span className="portal-item-action">
                  打开 <ExternalLink size={12} />
                </span>
                {item.badge && <span className="portal-badge">{item.badge}</span>}
              </div>
            </button>
          ))}

          {customShortcuts.map((item) => (
            <div key={item.id} className="portal-item">
              <button
                type="button"
                onClick={() => {
                  if (confirmDeleteShortcutId !== item.id) {
                    setConfirmDeleteShortcutId(item.id);
                    onNotify(`再点一次删除自定义入口「${item.title}」`);
                    return;
                  }
                  setConfirmDeleteShortcutId(null);
                  onRemoveCustomShortcut(item.id);
                }}
                style={{
                  position: 'absolute',
                  top: 8,
                  right: 8,
                  border: 'none',
                  background: confirmDeleteShortcutId === item.id ? 'rgba(220,38,38,0.14)' : 'transparent',
                  borderRadius: 8,
                  padding: '2px 4px',
                  color: confirmDeleteShortcutId === item.id ? '#dc2626' : 'var(--text-muted)',
                  cursor: 'pointer',
                }}
                aria-label={`删除自定义入口 ${item.title}`}
                title={confirmDeleteShortcutId === item.id ? '再点确认删除' : '删除'}
              >
                <Trash2 size={14} />
              </button>
              <div
                onClick={() => handleOpenShortcut(item)}
                style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 4 }}
              >
                <div className="portal-item-title" style={{ paddingRight: 22 }}>{item.title}</div>
                {item.subtitle && item.subtitle !== item.url && (
                  <div className="muted-text" style={{ fontSize: 11, lineHeight: 1.3 }}>
                    {item.subtitle}
                  </div>
                )}
                <div className="portal-item-action" style={{ marginTop: 2 }}>
                  打开 <ExternalLink size={12} />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="card">
        <div className="card-title-row">
          <h2 className="card-title">
            <FileCode2 size={16} color="var(--primary)" /> 课表源码 / 文本粘贴导入
          </h2>
        </div>
        <textarea
          className="form-textarea"
          placeholder="在手机/电脑教务课表页全选复制表格后粘贴到此（支持课表 HTML 与考试安排）..."
          value={wxPasteText}
          onChange={(e) => setWxPasteText(e.target.value)}
          onPaste={(e) => {
            const rich = extractRichClipboardTimetableHtml(e.clipboardData);
            if (rich) {
              e.preventDefault();
              setWxPasteText(rich.html);
              onNotify(`已识别剪贴板中的课表表格（共 ${rich.count} 门课），点击「解析粘贴内容」即可导入！`);
            }
          }}
        />
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!wxPasteText.trim()}
            onClick={handleWxTextImport}
          >
            <Sparkles size={13} /> 解析粘贴内容
          </button>
          <button type="button" className="btn btn-soft btn-sm" onClick={onSwitchToImportTab}>
            更多导入方式 (HTML / CSV)
          </button>
        </div>
      </div>

      {webGuideTarget && (
        <div className="modal-backdrop" onClick={() => setWebGuideTarget(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="card-title-row">
              <h3 className="card-title">已在新窗口打开 {webGuideTarget.title}</h3>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setWebGuideTarget(null)}
                aria-label="关闭新窗口引导"
              >
                <X size={15} />
              </button>
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setWebGuideTarget(null)}
              >
                关闭
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setWebGuideTarget(null);
                  onSwitchToImportTab();
                }}
              >
                前往导入页面
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
