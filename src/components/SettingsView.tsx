import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BellRing,
  Calendar,
  ChevronRight,
  Clock,
  Copy,
  Crop,
  Download,
  ExternalLink,
  Image as ImageIcon,
  LayoutPanelTop,
  Move,
  Palette,
  RotateCcw,
  Share2,
  Smartphone,
  Upload,
} from 'lucide-react';
import {
  BELL_SCHEDULE_PRESETS,
  HUBU_SEMESTER_PRESETS,
  THEME_PRESETS,
  WALLPAPER_PRESETS,
  WIDGET_SKIN_PRESETS,
} from '../constants/hubuPresets';
import {
  addApkDownloadProgressListener,
  downloadAndInstallNativeApk,
  getIslandPermissionStatus,
  installDownloadedNativeApk,
  isAndroidNative,
  openExternalBrowserUrl,
  openNativeCalendarIcs,
  openSystemExactAlarmSettings,
  openSystemNotificationSettings,
  requestIslandNotificationPermission,
  requestSystemBatteryKeepAlive,
  type ApkDownloadProgressEvent,
  type IslandPermissionStatus,
} from '../native/islandBridge';
import type {
  AppSettings,
  CourseItem,
  ExamItem,
  TabKey,
  WidgetSettings,
} from '../types/schedule';
import { buildExamIcsEvents, exportExamsToIcs } from '../utils/examParser';
import { exportToIcs } from '../utils/timetableParser';
import { computeSemesterMondayFromCurrentWeek } from '../utils/weekParser';
import { BellScheduleEditor } from './BellScheduleEditor';
import { DesktopWidgetCard } from './DesktopWidgetCard';
import { NeumorphicSwitch } from './NeumorphicSwitch';
import {
  APP_VERSION,
  buildApkMirrorUrls,
  clearIgnoredUpdateVersion,
  DIRECT_LATEST_APK_URL,
  EDGEONE_LATEST_APK_URL,
  fetchLatestAppRelease,
  isRemoteReleaseNewer,
} from '../utils/appUpdater';

export type SettingsSection =
  | 'root'
  | 'widget'
  | 'appearance'
  | 'reminder'
  | 'schedule'
  | 'dock'
  | 'more';

interface SettingsViewProps {
  courses: CourseItem[];
  exams: ExamItem[];
  settings: AppSettings;
  currentWeek: number;
  activeSection: SettingsSection;
  onChangeSection: (section: SettingsSection) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onOpenImport: () => void;
  onOpenStandaloneWidget: () => void;
  onNotify: (msg: string) => void;
}

const ALL_TAB_META: Array<{ key: TabKey; label: string; locked?: boolean }> = [
  { key: 'today', label: '今日' },
  { key: 'week', label: '课表' },
  { key: 'portal', label: '智慧琴园' },
  { key: 'import', label: '导入' },
  { key: 'settings', label: '设置', locked: true },
];

const WIDGET_SIZE_OPTIONS: Array<{
  id: WidgetSettings['size'];
  label: string;
  ratioLabel: string;
}> = [
  { id: 'compact', label: '2×2 下节课', ratioLabel: '1:1 方卡' },
  { id: 'medium', label: '4×2 今日列表', ratioLabel: '2:1 横卡' },
  { id: 'large', label: '4×3/4×4 今日', ratioLabel: '4:3 大卡' },
  { id: 'week', label: '4×4 本周网格', ratioLabel: '1:1 网格' },
];

const LEAD_PRESETS = [5, 10, 15, 20, 30, 45, 60];

const QUOTE_DURATION_OPTIONS: Array<{ value: 2 | 3.2 | 4.5; label: string }> = [
  { value: 2, label: '2 秒 · 轻快' },
  { value: 3.2, label: '3.2 秒 · 从容' },
  { value: 4.5, label: '4.5 秒 · 静读' },
];

function resolveSystemIslandName(status: IslandPermissionStatus): string {
  const key = `${status.manufacturer || ''} ${status.brand || ''}`.toLowerCase();
  if (/vivo|iqoo/.test(key)) return 'vivo 原子岛';
  if (/xiaomi|redmi|poco/.test(key)) return '小米超级岛';
  if (/oppo|oneplus|realme/.test(key)) return 'OPPO 流体云';
  if (/honor/.test(key)) return '荣耀灵动胶囊';
  if (/huawei/.test(key)) return '华为实况窗';
  if (/meizu/.test(key)) return 'Flyme 实况通知';
  if (/samsung/.test(key)) return 'Now Bar 实况';
  return '系统级实况通知';
}

function compressImageFile(
  file: File,
  maxSide: number,
  onDone: (dataUrl: string, isDark: boolean) => void,
) {
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      let isDark = false;
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        try {
          const sample = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          let sum = 0;
          let count = 0;
          for (let i = 0; i < sample.length; i += 16) {
            sum += 0.2126 * sample[i] + 0.7152 * sample[i + 1] + 0.0722 * sample[i + 2];
            count += 1;
          }
          isDark = count > 0 ? sum / count < 132 : false;
        } catch {
          isDark = false;
        }
      }
      onDone(canvas.toDataURL('image/jpeg', 0.8), isDark);
    };
    img.src = String(reader.result);
  };
  reader.readAsDataURL(file);
}

const SUBPAGE_META: Record<
  Exclude<SettingsSection, 'root'>,
  { title: string; subtitle: string }
> = {
  widget: {
    title: '桌面小组件',
    subtitle: '样式切换与桌面联动 · 背景皮肤与取景裁剪',
  },
  appearance: {
    title: '外观与材质',
    subtitle: '液态玻璃 / 亚克力质感 · 每日一言开屏 · 主题与壁纸',
  },
  reminder: {
    title: '课前提醒与系统日程',
    subtitle: '系统通知提醒 · 一键同步课表与考试到系统日历',
  },
  schedule: {
    title: '学期与作息时间',
    subtitle: '开学日期与周次校准 · 秋令/夏令作息与每节时长',
  },
  dock: {
    title: '底部菜单栏定制',
    subtitle: '自定义底栏显示入口与排列顺序',
  },
  more: {
    title: '多端安装、分享与隐私',
    subtitle: 'iPhone / 鸿蒙 / 安卓安装指南 · 分享口令 · 协议',
  },
};

export const SettingsView: React.FC<SettingsViewProps> = ({
  courses,
  exams,
  settings,
  currentWeek,
  activeSection,
  onChangeSection,
  onUpdateSettings,
  onOpenImport,
  onOpenStandaloneWidget,
  onNotify,
}) => {
  const bgFileRef = useRef<HTMLInputElement>(null);
  const widgetBgRef = useRef<HTMLInputElement>(null);
  const cropDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origPosX: number;
    origPosY: number;
  } | null>(null);

  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<ApkDownloadProgressEvent | null>(null);
  const [showFallbackLinks, setShowFallbackLinks] = useState(false);
  const [permStatus, setPermStatus] = useState<IslandPermissionStatus>({
    notificationsGranted: true,
    xiaomiFocusGranted: false,
    canScheduleExact: true,
    ignoringBatteryOptimizations: false,
  });

  const reminder = settings.islandReminder;
  const dockTabs = settings.dockTabs;
  const widget = settings.widget;
  const bgPosX = Math.max(0, Math.min(100, widget.customBgPosX ?? 50));
  const bgPosY = Math.max(0, Math.min(100, widget.customBgPosY ?? 50));
  const bgZoom = Math.max(1, Math.min(2.5, widget.customBgZoom ?? 1));
  const syncStyleToDesktop = widget.syncStyleToDesktop ?? false;

  const nativeAndroid = isAndroidNative();

  const openSection = (section: SettingsSection) => {
    onChangeSection(section);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  useEffect(() => {
    if (!nativeAndroid) return undefined;
    return addApkDownloadProgressListener((ev) => {
      setDownloadProgress(ev);
      if (ev.state === 'failed') {
        setShowFallbackLinks(true);
        onNotify(ev.message || '更新包下载失败，可点击下方浏览器备用线路直接下载');
      } else if (ev.state === 'permission_required') {
        onNotify('安装包已就绪，请允许「安装未知应用」，返回后将自动继续安装');
      } else if (ev.state === 'ready') {
        setShowFallbackLinks(false);
        onNotify('新版安装包已就绪，正在拉起系统安装界面…');
      }
    });
  }, [nativeAndroid, onNotify]);

  const isDownloadingUpdate =
    downloadProgress?.state === 'downloading' || downloadProgress?.state === 'mirror_switch';
  const isUpdateReadyToInstall =
    downloadProgress?.state === 'ready' || downloadProgress?.state === 'permission_required';

  const updateButtonLabel = (() => {
    if (checkingUpdate) return '正在智能测速检测…';
    if (isDownloadingUpdate) {
      const pct = downloadProgress?.percent ?? 0;
      const mirror = downloadProgress?.mirrorLabel || '智能测速';
      return pct > 0 ? `正在下载 ${pct}%（${mirror}）` : `正在连接${mirror}…`;
    }
    if (isUpdateReadyToInstall) return '安装包已就绪，点击立即安装';
    return '检查更新（智能测速直连）';
  })();

  const handleOpenGithubUpdate = async () => {
    if (checkingUpdate || isDownloadingUpdate) return;
    if (isUpdateReadyToInstall) {
      const res = await installDownloadedNativeApk();
      if (res.launched) {
        onNotify(
          res.permissionRequired
            ? '请先开启「允许来自此来源的应用」，返回后将自动安装'
            : '正在拉起系统安装界面…',
        );
        return;
      }
      setDownloadProgress(null);
    }

    setCheckingUpdate(true);
    clearIgnoredUpdateVersion();
    try {
      const info = await fetchLatestAppRelease(6000);
      if (!info) {
        setShowFallbackLinks(true);
        onNotify('多线路均未能连接更新服务器，可使用下方备用线路在浏览器直接下载');
        return;
      }
      const isNewer = isRemoteReleaseNewer(info);
      if (!isNewer) {
        onNotify(`当前已是最新版本（${APP_VERSION}），无需重复下载`);
        return;
      }

      const displayVer = info.version || '最新版';
      const directApkUrl = info.apkUrl || DIRECT_LATEST_APK_URL;
      const mirrorUrls =
        info.mirrorUrls?.length > 0 ? info.mirrorUrls : buildApkMirrorUrls(directApkUrl);
      const apkFileName = info.apkName || 'zhihui-qinyuan-latest.apk';

      const result = await downloadAndInstallNativeApk(
        directApkUrl,
        apkFileName,
        displayVer,
        mirrorUrls,
      );
      if (result.started) {
        if (nativeAndroid && result.method === 'in_app_stream') {
          onNotify(`发现新版本 ${displayVer}，已自动启用国内加速线路下载，完成后直接弹出安装！`);
        } else if (nativeAndroid && result.method === 'cached_install') {
          onNotify(`已找到本地缓存的 ${displayVer} 安装包，正在拉起安装…`);
        } else {
          onNotify(`发现新版本 ${displayVer}，正在通过国内加速线路下载安装包…`);
        }
      } else {
        onNotify('下载启动失败，请检查网络连接后重试');
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  useEffect(() => {
    if (!nativeAndroid) return;
    const refresh = () => {
      getIslandPermissionStatus().then(setPermStatus).catch(() => {});
    };
    refresh();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [nativeAndroid]);

  const systemIslandName = resolveSystemIslandName(permStatus).trim();

  const updateReminder = (patch: Partial<typeof reminder>) => {
    onUpdateSettings({
      islandReminder: {
        ...reminder,
        ...patch,
      },
    });
  };

  const updateWidget = (patch: Partial<typeof widget>) => {
    onUpdateSettings({
      widget: {
        ...widget,
        ...patch,
      },
    });
  };

  const toggleDockTab = (key: TabKey) => {
    if (key === 'settings') return;
    const exists = dockTabs.includes(key);
    if (exists && dockTabs.length <= 2) {
      onNotify('底部菜单栏至少保留 2 个功能入口');
      return;
    }
    let next: TabKey[];
    if (exists) {
      next = dockTabs.filter((t) => t !== key);
    } else {
      const withoutSettings = dockTabs.filter((t) => t !== 'settings');
      next = [...withoutSettings, key, 'settings'];
    }
    onUpdateSettings({ dockTabs: next });
  };

  const moveDockTab = (key: TabKey, dir: -1 | 1) => {
    const idx = dockTabs.indexOf(key);
    if (idx < 0) return;
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= dockTabs.length) return;
    const next = [...dockTabs];
    [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
    onUpdateSettings({ dockTabs: next });
  };

  const handleCalibrateCurrentWeek = (targetWeek: number) => {
    const clamped = Math.max(1, Math.min(settings.maxWeeks, targetWeek));
    const aligned = computeSemesterMondayFromCurrentWeek(clamped);
    onUpdateSettings({ semesterStartMonday: aligned });
    onNotify(`已将本周校准为第 ${clamped} 周（开学周一：${aligned}）`);
  };

  const handleFeedbackReport = async () => {
    const diag = `智慧琴园 ${APP_VERSION} | ${nativeAndroid ? 'Android App' : 'Web/PWA'} | 课程 ${courses.length} 门 | 第 ${currentWeek} 周 | 开学 ${settings.semesterStartMonday} | 作息 ${settings.bellPresetId}`;
    try {
      await navigator.clipboard.writeText(diag);
      onNotify('已复制环境诊断信息并打开反馈页，粘贴即可快速定位问题');
    } catch {
      onNotify('正在打开问题反馈页…');
    }
    openExternalBrowserUrl('https://github.com/NaopTrump08/zhihui-qinyuan-hubu/issues/new');
  };

  const handleBackgroundUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    compressImageFile(file, 1080, (compressed, isDark) => {
      onUpdateSettings({
        backgroundImage: compressed,
        backgroundImageIsDark: isDark,
        backgroundOpacity: 0.78,
        backgroundBlur: 0,
      });
      onNotify('已应用自定义课表背景图');
    });
    e.target.value = '';
  };

  const handleWidgetBackgroundUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    compressImageFile(file, 960, (compressed, isDark) => {
      updateWidget({
        customBgImage: compressed,
        customBgIsDark: isDark,
        customBgPosX: 50,
        customBgPosY: 50,
        customBgZoom: 1,
      });
      onNotify('已上传小组件自定义背景，可在下方拖动画面选取要显示的部分');
    });
    e.target.value = '';
  };

  const handleCropPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    cropDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origPosX: bgPosX,
      origPosY: bgPosY,
    };
  };

  const handleCropPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = cropDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const w = Math.max(80, rect.width);
    const h = Math.max(80, rect.height);
    const dxPct = ((e.clientX - drag.startX) / w) * 100;
    const dyPct = ((e.clientY - drag.startY) / h) * 100;
    const nextX = Math.max(0, Math.min(100, Math.round(drag.origPosX - dxPct)));
    const nextY = Math.max(0, Math.min(100, Math.round(drag.origPosY - dyPct)));
    updateWidget({ customBgPosX: nextX, customBgPosY: nextY });
  };

  const handleCropPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (cropDragRef.current?.pointerId === e.pointerId) {
      cropDragRef.current = null;
    }
  };

  const handleSyncToSystemCalendar = async () => {
    if (courses.length === 0 && exams.length === 0) {
      onNotify('请先导入课程表或考试安排，再同步到系统日历');
      return;
    }
    let ics: string;
    if (courses.length > 0) {
      const baseIcs = exportToIcs(
        courses,
        settings.semesterStartMonday,
        settings.bellSchedule,
        reminder.leadMinutes,
      );
      if (exams.length > 0) {
        const examEvents = buildExamIcsEvents(exams, Math.max(30, reminder.leadMinutes)).join('\r\n');
        ics = baseIcs.replace(/END:VCALENDAR\s*$/i, `${examEvents}\r\nEND:VCALENDAR`);
      } else {
        ics = baseIcs;
      }
    } else {
      ics = exportExamsToIcs(exams, Math.max(30, reminder.leadMinutes));
    }

    if (nativeAndroid) {
      const opened = await openNativeCalendarIcs(ics);
      onNotify(
        opened
          ? `已唤起系统日历导入（含 ${courses.length} 门课与 ${exams.length} 场考试），导入后将由系统日历原生触发 ${systemIslandName}！`
          : '未找到系统日历导入器，可前往「导入 → 导出系统日历 (.ics)」手动导入',
      );
    } else {
      const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '智慧琴园课表与考试.ics';
      a.click();
      onNotify('已下载 .ics 日历文件，用系统日历打开即可同步原生日程提醒');
    }
  };

  const currentWidgetMeta =
    WIDGET_SIZE_OPTIONS.find((opt) => opt.id === widget.size) || WIDGET_SIZE_OPTIONS[1];
  const currentTheme =
    THEME_PRESETS.find((t) => t.id === settings.themeId) || THEME_PRESETS[0];
  const currentMaterialLabel =
    (settings.surfaceMaterial || 'liquid-glass') === 'liquid-glass' ? '液态玻璃' : '亚克力磨砂';
  const currentBellPreset =
    BELL_SCHEDULE_PRESETS.find((b) => b.id === settings.bellPresetId)?.name.split('（')[0] ||
    '自定义作息';

  const hideImportTabInDock = !dockTabs.includes('import');

  // ==========================================
  // 一级设置主菜单（去除「设置中心」抬头，底栏隐藏导入时置顶显示「导入课表」一级菜单）
  // ==========================================
  if (activeSection === 'root') {
    return (
      <div>
        {/* 核心常用功能分组 */}
        <div className="card settings-hub-group">
          {hideImportTabInDock && (
            <button
              type="button"
              className="settings-hub-row"
              onClick={onOpenImport}
            >
              <span
                className="settings-hub-icon"
                style={{ background: 'linear-gradient(135deg, #059669, #34d399)' }}
              >
                <Upload size={18} />
              </span>
              <div className="settings-hub-body">
                <div className="settings-hub-title-row">
                  <span className="settings-hub-title">导入课表</span>
                  <span className="settings-hub-badge">
                    {courses.length} 门课 · {exams.length} 场考试
                  </span>
                </div>
                <div className="settings-hub-desc">
                  多渠道导入课表与期末考试 · 导出系统日历与全量备份
                </div>
              </div>
              <ChevronRight size={17} className="settings-hub-chevron" />
            </button>
          )}

          {!hideImportTabInDock && (
            <div className="settings-hub-section-label">常用个性化</div>
          )}

          <button
            type="button"
            className="settings-hub-row"
            onClick={() => openSection('widget')}
          >
            <span
              className="settings-hub-icon"
              style={{ background: 'linear-gradient(135deg, #0b7050, #10b981)' }}
            >
              <Smartphone size={18} />
            </span>
            <div className="settings-hub-body">
              <div className="settings-hub-title-row">
                <span className="settings-hub-title">桌面小组件</span>
                <span className="settings-hub-badge">
                  {currentWidgetMeta.label}
                  {syncStyleToDesktop ? ' · 联动中' : ''}
                </span>
              </div>
              <div className="settings-hub-desc">
                切换 2×2 / 4×2 / 4×3 样式并联动桌面 · 自定义背景与取景裁剪
              </div>
            </div>
            <ChevronRight size={17} className="settings-hub-chevron" />
          </button>

          <button
            type="button"
            className="settings-hub-row"
            onClick={() => openSection('appearance')}
          >
            <span
              className="settings-hub-icon"
              style={{ background: 'linear-gradient(135deg, #2563eb, #38bdf8)' }}
            >
              <Palette size={18} />
            </span>
            <div className="settings-hub-body">
              <div className="settings-hub-title-row">
                <span className="settings-hub-title">外观与材质</span>
                <span className="settings-hub-badge">
                  {currentMaterialLabel} · {currentTheme.name}
                </span>
              </div>
              <div className="settings-hub-desc">
                液态玻璃 / 亚克力质感 · 每日一言文艺开屏 · 主题配色与课表壁纸
              </div>
            </div>
            <ChevronRight size={17} className="settings-hub-chevron" />
          </button>

          <button
            type="button"
            className="settings-hub-row"
            onClick={() => openSection('reminder')}
          >
            <span
              className="settings-hub-icon"
              style={{ background: 'linear-gradient(135deg, #7c3aed, #a855f7)' }}
            >
              <BellRing size={18} />
            </span>
            <div className="settings-hub-body">
              <div className="settings-hub-title-row">
                <span className="settings-hub-title">课前提醒与系统日程</span>
                <span className="settings-hub-badge">
                  {reminder.enabled ? `提前 ${reminder.leadMinutes} 分钟` : '已关闭'}
                </span>
              </div>
              <div className="settings-hub-desc">
                系统通知提醒 · 一键同步课表与期末考试至手机原生系统日历
              </div>
            </div>
            <ChevronRight size={17} className="settings-hub-chevron" />
          </button>

          <button
            type="button"
            className="settings-hub-row"
            onClick={() => openSection('schedule')}
          >
            <span
              className="settings-hub-icon"
              style={{ background: 'linear-gradient(135deg, #d97706, #f59e0b)' }}
            >
              <Clock size={18} />
            </span>
            <div className="settings-hub-body">
              <div className="settings-hub-title-row">
                <span className="settings-hub-title">学期与作息时间</span>
                <span className="settings-hub-badge">
                  第 {currentWeek} 周 · {currentBellPreset}
                </span>
              </div>
              <div className="settings-hub-desc">
                校准开学日期与当前周次 · 切换秋令/夏令作息及每节课时
              </div>
            </div>
            <ChevronRight size={17} className="settings-hub-chevron" />
          </button>
        </div>

        {/* 二级收纳：低频系统选项 */}
        <div className="card settings-hub-group">
          <div className="settings-hub-section-label">更多设置</div>

          <button
            type="button"
            className="settings-hub-row"
            onClick={() => openSection('dock')}
          >
            <span
              className="settings-hub-icon"
              style={{ background: 'linear-gradient(135deg, #0891b2, #2dd4bf)' }}
            >
              <LayoutPanelTop size={18} />
            </span>
            <div className="settings-hub-body">
              <div className="settings-hub-title-row">
                <span className="settings-hub-title">底部菜单栏定制</span>
                <span className="settings-hub-badge">已显示 {dockTabs.length} 项</span>
              </div>
              <div className="settings-hub-desc">
                选择底部导航栏显示的页面入口并调整先后顺序
              </div>
            </div>
            <ChevronRight size={17} className="settings-hub-chevron" />
          </button>

          <button
            type="button"
            className="settings-hub-row"
            onClick={() => openSection('more')}
          >
            <span
              className="settings-hub-icon"
              style={{ background: 'linear-gradient(135deg, #475569, #64748b)' }}
            >
              <Share2 size={18} />
            </span>
            <div className="settings-hub-body">
              <div className="settings-hub-title-row">
                <span className="settings-hub-title">多端安装、分享与隐私</span>
              </div>
              <div className="settings-hub-desc">
                苹果 / 鸿蒙 / 安卓安装说明 · 复制分享口令 · 隐私政策
              </div>
            </div>
            <ChevronRight size={17} className="settings-hub-chevron" />
          </button>
        </div>

        {/* 软件版本与一键更新卡 */}
        <div className="card brand-copyright-card">
          <img src="./logo.png" alt="智慧琴园" className="brand-copyright-logo" />
          <div className="brand-copyright-body">
            <div className="brand-copyright-name">智慧琴园 · {APP_VERSION}</div>
            <div className="brand-copyright-text">由 @卖余的鱼老板 设计开发</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 7, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-soft btn-sm"
                disabled={checkingUpdate || isDownloadingUpdate}
                onClick={handleOpenGithubUpdate}
              >
                <Download size={12} /> {updateButtonLabel}
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={handleFeedbackReport}
              >
                <ExternalLink size={12} /> 问题反馈
              </button>
              {showFallbackLinks && (
                <>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => {
                      openExternalBrowserUrl(EDGEONE_LATEST_APK_URL);
                      onNotify('已用系统浏览器打开腾讯 EdgeOne 加速直链');
                    }}
                  >
                    <ExternalLink size={12} /> 浏览器加速下载
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => {
                      openExternalBrowserUrl(DIRECT_LATEST_APK_URL);
                      onNotify('已用系统浏览器打开 GitHub 官方原链');
                    }}
                  >
                    <ExternalLink size={12} /> GitHub 官方原链
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==========================================
  // 二级菜单页面
  // ==========================================
  const subMeta = SUBPAGE_META[activeSection];

  return (
    <div>
      <div className="card settings-subpage-header">
        <button
          type="button"
          className="settings-back-btn"
          onClick={() => openSection('root')}
        >
          <ArrowLeft size={15} /> 返回设置
        </button>
        <div className="settings-subpage-titles">
          <div className="settings-subpage-title">{subMeta.title}</div>
          <div className="settings-subpage-subtitle">{subMeta.subtitle}</div>
        </div>
      </div>

      {/* 二级页 1：桌面小组件 */}
      {activeSection === 'widget' && (
        <>
          <div className="card">
            <div className="card-title-row">
              <h2 className="card-title">
                <Smartphone size={16} color="var(--primary)" /> 小组件预览与桌面联动
              </h2>
              <button
                type="button"
                className="btn btn-soft btn-sm"
                onClick={onOpenStandaloneWidget}
              >
                <ExternalLink size={12} /> 独立小窗模式
              </button>
            </div>

            <div style={{ marginBottom: 14 }}>
              <DesktopWidgetCard
                courses={courses}
                currentWeek={currentWeek}
                bellSchedule={settings.bellSchedule}
                widget={widget}
                showWeekend={settings.showWeekend}
                leadMinutes={reminder.leadMinutes}
              />
            </div>

            <label className="neu-switch-row" style={{ marginBottom: 8 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                  程序内切换样式时，自动联动刷新桌面小组件
                </div>
                <div className="muted-text" style={{ fontSize: 11.5, marginTop: 2 }}>
                  开启后无需删除重加，点击下方样式即可把桌面上已添加的小组件直接切换为对应样式
                </div>
              </div>
              <NeumorphicSwitch
                checked={syncStyleToDesktop}
                onChange={(checked) => {
                  updateWidget({ syncStyleToDesktop: checked });
                  onNotify(
                    checked
                      ? '已开启桌面小组件样式联动：程序内切换样式会直接更新桌面组件'
                      : '已关闭样式联动：桌面各小组件恢复各自独立样式',
                  );
                }}
              />
            </label>

            <div className="widget-options-grid" style={{ marginBottom: 10 }}>
              <div>
                <label className="form-label">小组件样式</label>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {WIDGET_SIZE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`btn btn-sm ${widget.size === opt.id ? 'btn-primary' : 'btn-outline'}`}
                      onClick={() => {
                        updateWidget({ size: opt.id });
                        if (syncStyleToDesktop) {
                          onNotify(`已切换为「${opt.label}」，并同步联动刷新桌面小组件`);
                        }
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="form-label">文字色彩</label>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {(
                    [
                      { id: 'auto', label: '自动' },
                      { id: 'light', label: '浅白' },
                      { id: 'dark', label: '深黑' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`btn btn-sm ${
                        widget.textTheme === opt.id ? 'btn-primary' : 'btn-outline'
                      }`}
                      onClick={() => updateWidget({ textTheme: opt.id })}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-title-row">
              <h2 className="card-title">
                <ImageIcon size={16} color="var(--primary)" /> 背景皮肤与自定义背景裁剪
              </h2>
            </div>

            <div className="form-group">
              <label className="form-label">预设背景皮肤</label>
              <div className="swatch-strip">
                {WIDGET_SKIN_PRESETS.map((skin) => (
                  <button
                    key={skin.id}
                    type="button"
                    className={`swatch-btn ${
                      !widget.customBgImage && widget.skinId === skin.id ? 'active' : ''
                    }`}
                    onClick={() => updateWidget({ skinId: skin.id, customBgImage: undefined })}
                  >
                    <span className="swatch-dot" style={{ background: skin.backgroundCss }} />
                    <span>{skin.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <input
              ref={widgetBgRef}
              type="file"
              accept="image/*"
              hidden
              onChange={handleWidgetBackgroundUpload}
            />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => widgetBgRef.current?.click()}
              >
                <ImageIcon size={14} />{' '}
                {widget.customBgImage ? '更换自定义背景图' : '上传自定义小组件背景'}
              </button>
              {widget.customBgImage && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => updateWidget({ customBgImage: undefined })}
                >
                  恢复预设皮肤
                </button>
              )}
            </div>

            {widget.customBgImage && (
              <div className="widget-crop-panel">
                <div className="widget-crop-head">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 800 }}>
                    <Crop size={14} color="var(--primary)" />
                    <span>
                      自定义背景取景框（{currentWidgetMeta.label} · {currentWidgetMeta.ratioLabel}）
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn-link-compact"
                    onClick={() => {
                      updateWidget({ customBgPosX: 50, customBgPosY: 50, customBgZoom: 1 });
                      onNotify('已重置自定义背景取景位置');
                    }}
                  >
                    <RotateCcw size={11} style={{ verticalAlign: -1, marginRight: 3 }} />
                    重置居中
                  </button>
                </div>

                <p className="muted-text" style={{ margin: '0 0 10px', fontSize: 11.5, lineHeight: 1.45 }}>
                  切换 4×2 / 2×2 / 4×3 等不同比例时，可直接拖动下方画框或调节滑块，精准选定图片的哪一部分显示在桌面小组件背景中。
                </p>

                <div className="widget-crop-stage-wrap">
                  <div
                    className={`widget-crop-stage ratio-${widget.size}`}
                    onPointerDown={handleCropPointerDown}
                    onPointerMove={handleCropPointerMove}
                    onPointerUp={handleCropPointerEnd}
                    onPointerCancel={handleCropPointerEnd}
                  >
                    <div
                      className="widget-custom-bg-layer"
                      style={{
                        backgroundImage: `url(${widget.customBgImage})`,
                        backgroundPosition: `${bgPosX}% ${bgPosY}%`,
                        transform: `scale(${bgZoom})`,
                        transformOrigin: `${bgPosX}% ${bgPosY}%`,
                      }}
                    />
                    <div className="widget-crop-grid" />
                    <div className="widget-crop-hint">
                      <Move size={11} /> 拖动画面选定背景区域
                    </div>
                  </div>
                </div>

                <div className="widget-crop-sliders">
                  <div className="form-row-2">
                    <div>
                      <label className="form-label">左右焦点 ({Math.round(bgPosX)}%)</label>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={bgPosX}
                        onChange={(e) => updateWidget({ customBgPosX: Number(e.target.value) })}
                        style={{ width: '100%' }}
                      />
                    </div>
                    <div>
                      <label className="form-label">上下焦点 ({Math.round(bgPosY)}%)</label>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={bgPosY}
                        onChange={(e) => updateWidget({ customBgPosY: Number(e.target.value) })}
                        style={{ width: '100%' }}
                      />
                    </div>
                  </div>

                  <div className="form-row-2">
                    <div>
                      <label className="form-label">画面放大 ({bgZoom.toFixed(2)}×)</label>
                      <input
                        type="range"
                        min={1}
                        max={2.5}
                        step={0.05}
                        value={bgZoom}
                        onChange={(e) => updateWidget({ customBgZoom: Number(e.target.value) })}
                        style={{ width: '100%' }}
                      />
                    </div>
                    <div>
                      <label className="form-label">
                        背景遮罩浓度 ({Math.round(widget.overlayOpacity * 100)}%)
                      </label>
                      <input
                        type="range"
                        min={0.1}
                        max={0.8}
                        step={0.05}
                        value={widget.overlayOpacity}
                        onChange={(e) => updateWidget({ overlayOpacity: Number(e.target.value) })}
                        style={{ width: '100%' }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            <p className="muted-text" style={{ margin: '10px 0 0', fontSize: 11.5, lineHeight: 1.5 }}>
              桌面长按空白处 → 添加小组件，搜索「智慧琴园」添加任意卡片即可；已全面改为 Android 原生矢量排版，任意尺寸无拉伸无黑边。
            </p>
          </div>
        </>
      )}

      {/* 二级页 2：外观与材质 */}
      {activeSection === 'appearance' && (
        <div className="card">
          <div className="card-title-row">
            <h2 className="card-title">
              <Palette size={16} color="var(--primary)" /> 材质质感、主题配色与壁纸
            </h2>
          </div>

          <div className="form-group">
            <label className="form-label">界面材质质感</label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
              <button
                type="button"
                className={`btn btn-sm ${
                  (settings.surfaceMaterial || 'liquid-glass') === 'liquid-glass'
                    ? 'btn-primary'
                    : 'btn-outline'
                }`}
                onClick={() => {
                  onUpdateSettings({ surfaceMaterial: 'liquid-glass' });
                  onNotify('已切换为「液态玻璃」质感：开启 3D 光学折射底栏与水滴透镜');
                }}
              >
                液态玻璃 Liquid Glass（默认）
              </button>
              <button
                type="button"
                className={`btn btn-sm ${
                  settings.surfaceMaterial === 'acrylic' ? 'btn-primary' : 'btn-outline'
                }`}
                onClick={() => {
                  onUpdateSettings({ surfaceMaterial: 'acrylic' });
                  onNotify('已切换为「亚克力磨砂」质感：柔和毛玻璃、复杂壁纸下更高对比度');
                }}
              >
                亚克力磨砂 Acrylic
              </button>
            </div>
            <p className="muted-text" style={{ margin: 0, fontSize: 11.5, lineHeight: 1.5 }}>
              {(settings.surfaceMaterial || 'liquid-glass') === 'liquid-glass'
                ? '当前为液态玻璃质感：底部胶囊与滑动水滴开启 3D 弯月面光学折射、通透高光边缘与晶莹课程块反光。'
                : '当前为亚克力磨砂质感：卡片、工具栏与底栏采用柔和雾面高模糊毛玻璃，低反光、阅读更清晰省电。'}
            </p>
          </div>

          <div className="form-group">
            <label className="form-label">开屏「每日一言」设置</label>
            <div style={{ display: 'grid', gap: 6 }}>
              <label className="neu-switch-row">
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13.5 }}>开屏展示文艺「每日一言」</div>
                  <div className="muted-text" style={{ fontSize: 11.5, marginTop: 2 }}>
                    仅冷启动浮现，内置离线宋体诗文库 0 等待，轻触任意处即刻进入课表
                  </div>
                </div>
                <NeumorphicSwitch
                  checked={settings.showDailyQuoteSplash ?? true}
                  onChange={(checked) => {
                    onUpdateSettings({ showDailyQuoteSplash: checked });
                    onNotify(checked ? '已开启开屏「每日一言」' : '已关闭开屏「每日一言」');
                  }}
                />
              </label>

              {(settings.showDailyQuoteSplash ?? true) && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    flexWrap: 'wrap',
                    padding: '6px 10px 8px',
                    borderRadius: 12,
                    background: 'var(--bg-recessed)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-sub)' }}>
                    开屏停留时长
                  </span>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {QUOTE_DURATION_OPTIONS.map((opt) => {
                      const active = (settings.dailyQuoteDurationSec ?? 3.2) === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          className={`btn btn-sm ${active ? 'btn-primary' : 'btn-outline'}`}
                          onClick={() => {
                            onUpdateSettings({ dailyQuoteDurationSec: opt.value });
                            onNotify(`已将每日一言停留设为「${opt.label}」，下次启动生效`);
                          }}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">全局主题配色</label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {THEME_PRESETS.map((theme) => (
                <button
                  key={theme.id}
                  type="button"
                  className={`btn btn-sm ${
                    settings.themeId === theme.id ? 'btn-primary' : 'btn-outline'
                  }`}
                  onClick={() => onUpdateSettings({ themeId: theme.id })}
                >
                  <span
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: '50%',
                      backgroundColor: theme.isDark ? '#0f172a' : theme.primary,
                      border:
                        settings.themeId === theme.id
                          ? '1.5px solid rgba(255,255,255,0.9)'
                          : '1px solid rgba(15,23,42,0.24)',
                    }}
                  />
                  {theme.name}
                </button>
              ))}
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">课表背景预设画廊</label>
            <div className="wallpaper-gallery">
              {WALLPAPER_PRESETS.map((preset) => {
                const isSelected =
                  !settings.backgroundImage && settings.wallpaperPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`wallpaper-tile ${isSelected ? 'active' : ''}`}
                    onClick={() => {
                      onUpdateSettings({
                        wallpaperPresetId: preset.id,
                        backgroundImage: undefined,
                      });
                      onNotify(`已切换课表背景：${preset.name}`);
                    }}
                  >
                    <div
                      className="wallpaper-thumb"
                      style={{ background: preset.previewColor }}
                    />
                    <span className="wallpaper-name">{preset.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <input
            ref={bgFileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={handleBackgroundUpload}
          />
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => bgFileRef.current?.click()}
            >
              <ImageIcon size={14} /> 上传本地图片作课表背景
            </button>
            {settings.backgroundImage && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => onUpdateSettings({ backgroundImage: undefined })}
              >
                移除自定义图片
              </button>
            )}
          </div>

          {(settings.backgroundImage || settings.wallpaperPresetId !== 'default-lattice') && (
            <div style={{ marginTop: 12 }}>
              {settings.backgroundImage && (
                <div className="wallpaper-preview-bar">
                  <img
                    src={settings.backgroundImage}
                    alt="当前课表壁纸缩略图"
                    className="wallpaper-mini-img"
                  />
                  <div style={{ flex: 1 }}>
                    <div className="form-row-2">
                      <div>
                        <label className="form-label">
                          背景显色 ({Math.round(settings.backgroundOpacity * 100)}%)
                        </label>
                        <input
                          type="range"
                          min={0.15}
                          max={0.95}
                          step={0.05}
                          value={settings.backgroundOpacity}
                          onChange={(e) =>
                            onUpdateSettings({ backgroundOpacity: Number(e.target.value) })
                          }
                          style={{ width: '100%' }}
                        />
                      </div>
                      <div>
                        <label className="form-label">模糊度 ({settings.backgroundBlur}px)</label>
                        <input
                          type="range"
                          min={0}
                          max={16}
                          step={1}
                          value={settings.backgroundBlur}
                          onChange={(e) =>
                            onUpdateSettings({ backgroundBlur: Number(e.target.value) })
                          }
                          style={{ width: '100%' }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <label className="neu-switch-row" style={{ marginTop: 8 }}>
                <span>隐藏底层点阵网格</span>
                <NeumorphicSwitch
                  size="sm"
                  checked={settings.hideLatticeOnWallpaper}
                  onChange={(checked) =>
                    onUpdateSettings({ hideLatticeOnWallpaper: checked })
                  }
                />
              </label>
            </div>
          )}
        </div>
      )}

      {/* 二级页 3：课前提醒与系统日程（纯原生系统通知 + 系统日历，零悬浮窗假图） */}
      {activeSection === 'reminder' && (
        <div className="card">
          <div className="card-title-row">
            <h2 className="card-title">
              <BellRing size={16} color="var(--primary)" /> 课前提醒与系统日程同步
            </h2>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <span>启用</span>
              <NeumorphicSwitch
                size="sm"
                checked={reminder.enabled}
                onChange={(checked) => updateReminder({ enabled: checked })}
              />
            </label>
          </div>

          <div
            style={{
              opacity: reminder.enabled ? 1 : 0.45,
              pointerEvents: reminder.enabled ? 'auto' : 'none',
              transition: 'opacity 0.2s ease',
            }}
            aria-disabled={!reminder.enabled}
          >
          <div className="form-group">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 6,
              }}
            >
              <label className="form-label" style={{ marginBottom: 0 }}>
                课前提醒时间
              </label>
              <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--primary)' }}>
                提前 {reminder.leadMinutes} 分钟
              </span>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
              {LEAD_PRESETS.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`btn btn-sm ${
                    reminder.leadMinutes === m ? 'btn-primary' : 'btn-outline'
                  }`}
                  onClick={() => updateReminder({ leadMinutes: m })}
                >
                  {m} 分钟
                </button>
              ))}
            </div>

            <input
              type="range"
              min={1}
              max={120}
              step={1}
              value={reminder.leadMinutes}
              onChange={(e) => updateReminder({ leadMinutes: Number(e.target.value) })}
              style={{ width: '100%', accentColor: 'var(--primary)' }}
            />
          </div>

          <div style={{ display: 'grid', gap: 4, marginBottom: 12 }}>
            <label className="neu-switch-row">
              <span>上课期间显示下课进度倒计时</span>
              <NeumorphicSwitch
                checked={reminder.showOngoingCountdown}
                onChange={(checked) => updateReminder({ showOngoingCountdown: checked })}
              />
            </label>
            <label className="neu-switch-row">
              <span>允许发送系统原生课前通知</span>
              <NeumorphicSwitch
                checked={reminder.enableSystemNotification}
                onChange={async (checked) => {
                  if (checked) {
                    const ok = await requestIslandNotificationPermission();
                    if (!ok) {
                      onNotify('请先在弹窗或系统设置中授予通知权限');
                    }
                    if (nativeAndroid) {
                      getIslandPermissionStatus().then(setPermStatus).catch(() => {});
                    }
                  }
                  updateReminder({ enableSystemNotification: checked });
                }}
              />
            </label>
          </div>
          </div>

          <div
            className="muted-text"
            style={{
              fontSize: 11.5,
              lineHeight: 1.55,
              padding: '9px 11px',
              borderRadius: 12,
              background: 'var(--bg-recessed)',
              marginBottom: 12,
            }}
          >
            严格仅在你上方手动设定的「提前 {reminder.leadMinutes} 分钟」窗口内才发出课前提醒，当天课程结束后与夜间绝不弹出「明天十几小时后上课」打扰休息。后台通知仅使用系统原生实况协议；若手机限制了厂商实况白名单，点击下方「同步到系统日历」即可通过自带日历原生触发{systemIslandName}！
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleSyncToSystemCalendar}
            >
              <Calendar size={13} /> 一键同步课表与考试到系统日历（触发{systemIslandName}）
            </button>

            {nativeAndroid && (
              <>
                <button
                  type="button"
                  className={`btn btn-sm ${
                    permStatus.notificationsGranted ? 'btn-outline' : 'btn-soft'
                  }`}
                  onClick={async () => {
                    const ok = await requestIslandNotificationPermission();
                    const st = await getIslandPermissionStatus();
                    setPermStatus(st);
                    if (!ok) {
                      await openSystemNotificationSettings();
                      onNotify('请在系统通知页打开「允许通知」');
                    } else {
                      onNotify('✓ 系统通知权限已开启');
                    }
                  }}
                >
                  {permStatus.notificationsGranted ? '✓ 系统通知已开启' : '授权系统通知'}
                </button>

                <button
                  type="button"
                  className={`btn btn-sm ${
                    permStatus.canScheduleExact ? 'btn-outline' : 'btn-soft'
                  }`}
                  onClick={async () => {
                    if (permStatus.canScheduleExact) {
                      onNotify('✓ 精确闹钟权限已开启，课前提醒将准点触发');
                      return;
                    }
                    await openSystemExactAlarmSettings();
                    onNotify('请在系统页开启「闹钟和提醒」权限，确保课前准点提醒不被延迟');
                  }}
                >
                  {permStatus.canScheduleExact ? '✓ 精确闹钟已开启' : '开启精确闹钟（防延迟）'}
                </button>

                <button
                  type="button"
                  className={`btn btn-sm ${
                    permStatus.ignoringBatteryOptimizations ? 'btn-outline' : 'btn-soft'
                  }`}
                  onClick={async () => {
                    await requestSystemBatteryKeepAlive();
                    window.setTimeout(() => {
                      getIslandPermissionStatus().then(setPermStatus).catch(() => {});
                    }, 900);
                  }}
                >
                  {permStatus.ignoringBatteryOptimizations ? '✓ 后台保活已开启' : '开启后台保活'}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* 二级页 4：学期与作息时间 */}
      {activeSection === 'schedule' && (
        <div className="responsive-two-col">
          <div className="card">
            <div className="card-title-row">
              <h2 className="card-title">
                <Calendar size={16} color="var(--primary)" /> 学期与当前周次校准
              </h2>
            </div>
            <div className="form-group">
              <label className="form-label">湖大校历学期快捷预设</label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {HUBU_SEMESTER_PRESETS.map((preset) => {
                  const active = settings.semesterStartMonday === preset.startMonday;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`btn btn-sm ${active ? 'btn-primary' : 'btn-outline'}`}
                      onClick={() => {
                        const bellPreset = BELL_SCHEDULE_PRESETS.find(
                          (b) => b.id === preset.bellPresetId,
                        );
                        onUpdateSettings({
                          semesterName: preset.semesterName,
                          semesterStartMonday: preset.startMonday,
                          ...(bellPreset
                            ? {
                                bellPresetId: bellPreset.id,
                                bellSchedule: bellPreset.periods,
                              }
                            : {}),
                        });
                        onNotify(`已切换至「${preset.label}」（开学 ${preset.startMonday} · ${preset.hint}）`);
                      }}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="form-group">
              <label className="form-label">学期名称</label>
              <input
                className="form-input"
                value={settings.semesterName}
                onChange={(e) => onUpdateSettings({ semesterName: e.target.value })}
              />
            </div>
            <div className="form-row-2">
              <div className="form-group">
                <label className="form-label">
                  第一周周一（{settings.semesterStartMonday}）
                </label>
                <input
                  type="date"
                  className="form-input"
                  value={settings.semesterStartMonday}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (!raw) return;
                    const [yy, mm, dd] = raw.split('-').map(Number);
                    const picked = new Date(yy, (mm || 1) - 1, dd || 1);
                    const isoDay = picked.getDay() === 0 ? 7 : picked.getDay();
                    if (isoDay !== 1) {
                      const mon = new Date(picked.getFullYear(), picked.getMonth(), picked.getDate() - (isoDay - 1));
                      const aligned = `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(2, '0')}-${String(mon.getDate()).padStart(2, '0')}`;
                      onUpdateSettings({ semesterStartMonday: aligned });
                      onNotify(`已自动对齐至该周周一：${aligned}`);
                    } else {
                      onUpdateSettings({ semesterStartMonday: raw });
                    }
                  }}
                />
              </div>
              <div className="form-group">
                <label className="form-label">快速设定本周（第{currentWeek}周）</label>
                <select
                  className="form-select"
                  value={currentWeek}
                  onChange={(e) => handleCalibrateCurrentWeek(Number(e.target.value))}
                >
                  {Array.from({ length: settings.maxWeeks }, (_, i) => i + 1).map((w) => (
                    <option key={w} value={w}>
                      第 {w} 周
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <label className="neu-switch-row">
              <span>在周课表中显示周六、周日</span>
              <NeumorphicSwitch
                checked={settings.showWeekend}
                onChange={(checked) => onUpdateSettings({ showWeekend: checked })}
              />
            </label>
          </div>

          <div className="card">
            <div className="card-title-row">
              <h2 className="card-title">
                <Clock size={16} color="var(--primary)" /> 作息与课时长度
              </h2>
            </div>

            <BellScheduleEditor
              bellPresetId={settings.bellPresetId}
              bellSchedule={settings.bellSchedule}
              onApplySchedule={(nextSchedule, presetId = 'custom') =>
                onUpdateSettings({
                  bellPresetId: presetId,
                  bellSchedule: nextSchedule,
                })
              }
              onNotify={onNotify}
            />
          </div>
        </div>
      )}

      {/* 二级页 5：底部菜单栏定制 */}
      {activeSection === 'dock' && (
        <div className="card">
          <div className="card-title-row">
            <h2 className="card-title">
              <LayoutPanelTop size={16} color="var(--primary)" /> 底部菜单栏入口与排序
            </h2>
            <span className="muted-text">{dockTabs.length} 项</span>
          </div>

          <div style={{ display: 'grid', gap: 7 }}>
            {ALL_TAB_META.map((item) => {
              const enabled = dockTabs.includes(item.key);
              const idx = dockTabs.indexOf(item.key);
              return (
                <div key={item.key} className="settings-dock-row">
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      flex: 1,
                      cursor: item.locked ? 'default' : 'pointer',
                    }}
                  >
                    <NeumorphicSwitch
                      size="sm"
                      checked={enabled}
                      disabled={item.locked}
                      ariaLabel={item.label}
                      onChange={() => toggleDockTab(item.key)}
                    />
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 13.5, fontWeight: 700 }}>{item.label}</span>
                      {item.locked && (
                        <span
                          style={{
                            fontSize: 10.5,
                            fontWeight: 700,
                            padding: '1px 6px',
                            borderRadius: 999,
                            background: 'var(--bg-recessed)',
                            color: 'var(--text-muted)',
                            border: '1px solid var(--border-subtle)',
                          }}
                        >
                          固定常驻
                        </span>
                      )}
                    </div>
                  </label>

                  {enabled && (
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={idx <= 0}
                        onClick={() => moveDockTab(item.key, -1)}
                        aria-label={`上移${item.label}`}
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={idx < 0 || idx >= dockTabs.length - 1}
                        onClick={() => moveDockTab(item.key, 1)}
                        aria-label={`下移${item.label}`}
                      >
                        <ArrowDown size={13} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 二级页 6：多端安装、分享与隐私 */}
      {activeSection === 'more' && (
        <>
          <div className="card">
            <div className="card-title-row">
              <h2 className="card-title">
                <Share2 size={16} color="var(--primary)" /> 全平台安装与分享（苹果 / 华为 / 安卓）
              </h2>
            </div>

            <div style={{ display: 'grid', gap: 8, marginBottom: 12 }}>
              <div className="settings-dock-row">
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>苹果 iPhone / iPad</div>
                  <div className="muted-text" style={{ fontSize: 11.5 }}>
                    Safari 打开在线版点击底部「分享 → 添加到主屏幕」免签直装，或下载 IPA 安装包自签 / TestFlight
                  </div>
                </div>
              </div>
              <div className="settings-dock-row">
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>华为鸿蒙 HarmonyOS</div>
                  <div className="muted-text" style={{ fontSize: 11.5 }}>
                    鸿蒙 4.2 及以下直装 APK；纯血鸿蒙 5.0+ 用华为浏览器添加到桌面离线运行，或使用鸿蒙工程编译 HAP 万能卡片
                  </div>
                </div>
              </div>
              <div className="settings-dock-row">
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>Android 全机型</div>
                  <div className="muted-text" style={{ fontSize: 11.5 }}>
                    永久签名版 APK，支持后续版本直接覆盖升级保留课表与考试安排；跨端切换可用「导入页 → 复制全量备份码」
                  </div>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={async () => {
                  const shareText =
                    '【智慧琴园 · 湖北大学课表与考试助手】支持苹果 iPhone、华为鸿蒙、安卓全平台！\n' +
                    '👉 苹果 iOS / 纯血鸿蒙免签直装在线版：https://naoptrump08.github.io/zhihui-qinyuan-hubu/\n' +
                    '📦 安卓永久签名 APK 直链下载：https://github.com/NaopTrump08/zhihui-qinyuan-hubu/releases/latest/download/zhihui-qinyuan-latest.apk';
                  try {
                    await navigator.clipboard.writeText(shareText);
                    onNotify('已复制全平台安装与分享口令！可直接发到 QQ / 微信群。');
                  } catch {
                    onNotify('在线安装地址：https://naoptrump08.github.io/zhihui-qinyuan-hubu/');
                  }
                }}
              >
                <Copy size={13} /> 复制全平台分享口令
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={checkingUpdate || isDownloadingUpdate}
                onClick={handleOpenGithubUpdate}
              >
                <Download size={13} /> {updateButtonLabel}
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  openExternalBrowserUrl(EDGEONE_LATEST_APK_URL);
                  onNotify('已用浏览器打开腾讯 EdgeOne 加速下载');
                }}
              >
                <ExternalLink size={13} /> 浏览器加速下载
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  openExternalBrowserUrl(DIRECT_LATEST_APK_URL);
                  onNotify('已用浏览器打开 GitHub 官方原链');
                }}
              >
                <ExternalLink size={13} /> GitHub 官方原链
              </button>
            </div>
          </div>

          <div className="card brand-copyright-card">
            <img src="./logo.png" alt="智慧琴园" className="brand-copyright-logo" />
            <div className="brand-copyright-body">
              <div className="brand-copyright-name">智慧琴园 · {APP_VERSION}</div>
              <div className="brand-copyright-text">由 @卖余的鱼老板 设计开发</div>
              <div style={{ marginTop: 6 }}>
                <a
                  href="./privacy.html"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    fontSize: 12,
                    color: 'var(--primary)',
                    fontWeight: 700,
                    textDecoration: 'none',
                  }}
                >
                  查看《隐私政策与用户服务协议》 →
                </a>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
