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
  Play,
  RotateCcw,
  Share2,
  Smartphone,
  Upload,
} from 'lucide-react';
import {
  BELL_SCHEDULE_PRESETS,
  THEME_PRESETS,
  WALLPAPER_PRESETS,
  WIDGET_SKIN_PRESETS,
} from '../constants/hubuPresets';
import {
  downloadAndInstallNativeApk,
  getIslandPermissionStatus,
  isAndroidNative,
  openNativeCalendarIcs,
  openSystemNotificationListenerSettings,
  openSystemNotificationSettings,
  openSystemOverlaySettings,
  requestIslandNotificationPermission,
  requestSystemBatteryKeepAlive,
  type IslandPermissionStatus,
} from '../native/islandBridge';
import type {
  AppSettings,
  CourseItem,
  IslandDisplayMode,
  TabKey,
  WidgetSettings,
} from '../types/schedule';
import { exportToIcs } from '../utils/timetableParser';
import { BellScheduleEditor } from './BellScheduleEditor';
import { DesktopWidgetCard } from './DesktopWidgetCard';
import { NeumorphicSwitch } from './NeumorphicSwitch';

interface SettingsViewProps {
  courses: CourseItem[];
  settings: AppSettings;
  currentWeek: number;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onTriggerIslandPreview: () => void;
  onOpenImport: () => void;
  onOpenStandaloneWidget: () => void;
  onNotify: (msg: string) => void;
}

type SettingsSection =
  | 'root'
  | 'widget'
  | 'appearance'
  | 'island'
  | 'schedule'
  | 'dock'
  | 'more';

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
  { id: 'large', label: '4×4 今日全景', ratioLabel: '1:1 大卡' },
  { id: 'week', label: '4×4 本周网格', ratioLabel: '1:1 网格' },
];

const LEAD_PRESETS = [5, 10, 15, 20, 30];

const APP_VERSION = 'v1.5.2';
const LATEST_META_URL = 'https://naoptrump08.github.io/zhihui-qinyuan-hubu/latest.json';
const DIRECT_LATEST_APK_URL =
  'https://github.com/NaopTrump08/zhihui-qinyuan-hubu/releases/latest/download/zhihui-qinyuan-latest.apk';
const GITHUB_RELEASES_API_URL =
  'https://api.github.com/repos/NaopTrump08/zhihui-qinyuan-hubu/releases/latest';

const ISLAND_MODE_OPTIONS: Array<{
  id: IslandDisplayMode;
  label: string;
  hint: string;
}> = [
  {
    id: 'floating-island',
    label: '挖孔左右独立灵动岛（全机型免白名单·推荐）',
    hint: '精准贴合前置摄像头挖孔左右两翼，不挡时间与电量/WiFi；轻触从挖孔处展开交互大岛，点击外部自动收起，听歌/通话/其他应用上岛或横屏时自动收起避让。需开启下方第 1 步「悬浮窗权限」。',
  },
  {
    id: 'system-hybrid',
    label: '系统实况 + 悬浮灵动岛自动兜底',
    hint: '优先尝试 Android 16 / 厂商原生实况通知；若当前机型未对个人应用开放厂商白名单且已开启悬浮窗权限，自动无缝切换为顶部独立灵动岛。',
  },
  {
    id: 'wakeup-classic',
    label: 'WakeUp 经典常驻通知栏',
    hint: '仅在状态栏与下拉通知中心显示实时倒计时卡片，不弹出顶部悬浮胶囊。',
  },
  {
    id: 'origin-media',
    label: '媒体播控卡片（免白名单实验性）',
    hint: '以媒体播放卡片形态接入系统媒体岛 / 锁屏播控区，不抢音频焦点。',
  },
];

interface IslandBrandCopy {
  islandName: string;
  calendarBtn: string;
}

function resolveIslandBrandCopy(status: IslandPermissionStatus): IslandBrandCopy {
  const key = `${status.manufacturer || ''} ${status.brand || ''}`.toLowerCase();
  if (/vivo|iqoo/.test(key)) {
    return {
      islandName: '原子岛',
      calendarBtn: '一键导入系统日历（联动原子岛）',
    };
  }
  if (/xiaomi|redmi|poco/.test(key)) {
    return {
      islandName: '超级岛 / 焦点通知',
      calendarBtn: '一键导入系统日历（联动超级岛）',
    };
  }
  if (/oppo|oneplus|realme/.test(key)) {
    return {
      islandName: '流体云',
      calendarBtn: '一键导入系统日历（联动流体云）',
    };
  }
  if (/honor/.test(key)) {
    return {
      islandName: '灵动胶囊',
      calendarBtn: '一键导入系统日历（联动灵动胶囊）',
    };
  }
  if (/huawei/.test(key)) {
    return {
      islandName: '实况窗',
      calendarBtn: '一键导入系统日历（联动日程提醒）',
    };
  }
  if (/meizu/.test(key)) {
    return {
      islandName: 'Flyme 实况通知',
      calendarBtn: '一键导入系统日历（联动实况通知）',
    };
  }
  if (/samsung/.test(key)) {
    return {
      islandName: 'Now Bar 实况',
      calendarBtn: '一键导入系统日历（联动日程提醒）',
    };
  }
  return {
    islandName: status.islandBrandName || '系统灵动岛',
    calendarBtn: '一键导入系统日历（全品牌联动灵动岛）',
  };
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
    subtitle: '液态玻璃 / 亚克力质感 · 主题配色 · 课表壁纸',
  },
  island: {
    title: '顶部灵动岛与提醒',
    subtitle: '独立悬浮灵动岛 · 课前提醒 · 权限与保活',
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
  settings,
  currentWeek,
  onUpdateSettings,
  onTriggerIslandPreview,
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

  const [activeSection, setActiveSection] = useState<SettingsSection>('root');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [permStatus, setPermStatus] = useState<IslandPermissionStatus>({
    notificationsGranted: true,
    overlayGranted: false,
    xiaomiFocusGranted: false,
    canScheduleExact: true,
    ignoringBatteryOptimizations: false,
  });

  const island = settings.islandReminder;
  const dockTabs = settings.dockTabs;
  const widget = settings.widget;
  const bgPosX = Math.max(0, Math.min(100, widget.customBgPosX ?? 50));
  const bgPosY = Math.max(0, Math.min(100, widget.customBgPosY ?? 50));
  const bgZoom = Math.max(1, Math.min(2.5, widget.customBgZoom ?? 1));
  const syncStyleToDesktop = widget.syncStyleToDesktop ?? true;

  const nativeAndroid = isAndroidNative();

  const openSection = (section: SettingsSection) => {
    setActiveSection(section);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleOpenGithubUpdate = async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    try {
      let latestTag = '';
      let directApkUrl = DIRECT_LATEST_APK_URL;
      let apkFileName = 'zhihui-qinyuan-latest.apk';

      // 1. 优先读取 GitHub Pages CDN 上的 latest.json（国内访问快、稳定）
      try {
        const ctrl1 = new AbortController();
        const t1 = window.setTimeout(() => ctrl1.abort(), 3500);
        const res = await fetch(`${LATEST_META_URL}?t=${Date.now()}`, {
          cache: 'no-store',
          signal: ctrl1.signal,
        });
        window.clearTimeout(t1);
        if (res.ok) {
          const meta = (await res.json()) as {
            version?: string;
            apkName?: string;
            apkUrl?: string;
            latestDirectUrl?: string;
          };
          if (meta.version) latestTag = meta.version;
          if (meta.apkName) apkFileName = meta.apkName;
          if (meta.apkUrl) directApkUrl = meta.apkUrl;
          else if (meta.latestDirectUrl) directApkUrl = meta.latestDirectUrl;
        }
      } catch {
        // fallback to GitHub Releases API
      }

      // 2. 兜底查询 GitHub Releases API 获取精确 APK 直链
      if (!latestTag) {
        try {
          const ctrl2 = new AbortController();
          const t2 = window.setTimeout(() => ctrl2.abort(), 3500);
          const res = await fetch(GITHUB_RELEASES_API_URL, {
            headers: { Accept: 'application/vnd.github+json' },
            signal: ctrl2.signal,
          });
          window.clearTimeout(t2);
          if (res.ok) {
            const data = (await res.json()) as {
              tag_name?: string;
              assets?: Array<{ name?: string; browser_download_url?: string }>;
            };
            if (data.tag_name) latestTag = data.tag_name;
            const apkAsset =
              data.assets?.find(
                (a) =>
                  (a.name || '').toLowerCase().endsWith('.apk') &&
                  !(a.name || '').toLowerCase().includes('latest'),
              ) || data.assets?.find((a) => (a.name || '').toLowerCase().endsWith('.apk'));
            if (apkAsset?.browser_download_url) {
              directApkUrl = apkAsset.browser_download_url;
              if (apkAsset.name) apkFileName = apkAsset.name;
            }
          }
        } catch {
          // 直接使用稳定直链 DIRECT_LATEST_APK_URL
        }
      }

      const displayVer = latestTag || '最新版';
      const isNewer = Boolean(
        latestTag && latestTag.toLowerCase() !== APP_VERSION.toLowerCase(),
      );

      // 3. 直接自动下载 APK（绝不跳转 GitHub 网页让用户手动点）
      const result = await downloadAndInstallNativeApk(
        directApkUrl,
        apkFileName,
        displayVer,
      );
      if (result.started) {
        if (nativeAndroid && result.method === 'download_manager') {
          onNotify(
            isNewer
              ? `发现新版本 ${displayVer}，已开始后台自动下载（状态栏可看进度），完成后将自动拉起安装！`
              : `已开始直链下载 ${displayVer} 最新安装包（状态栏可看进度），完成后自动拉起安装！`,
          );
        } else {
          onNotify(
            isNewer
              ? `发现新版本 ${displayVer}，正在直接下载最新安装包…`
              : `正在直接下载 ${displayVer} 安装包，下载完成后点击即可覆盖安装保留课表…`,
          );
        }
      } else {
        onNotify('自动下载启动失败，请检查网络连接后重试');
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

  const islandBrand = resolveIslandBrandCopy(permStatus);

  const updateIsland = (patch: Partial<typeof island>) => {
    onUpdateSettings({
      islandReminder: {
        ...island,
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
    const now = new Date();
    const day = now.getDay() === 0 ? 7 : now.getDay();
    const thisMonday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (day - 1));
    const startMonday = new Date(
      thisMonday.getTime() - (clamped - 1) * 7 * 24 * 60 * 60 * 1000,
    );
    const yyyy = startMonday.getFullYear();
    const mm = String(startMonday.getMonth() + 1).padStart(2, '0');
    const dd = String(startMonday.getDate()).padStart(2, '0');
    onUpdateSettings({ semesterStartMonday: `${yyyy}-${mm}-${dd}` });
    onNotify(`已将本周校准为第 ${clamped} 周（开学周一：${yyyy}-${mm}-${dd}）`);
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

  // 一级菜单实时摘要标签
  const currentWidgetMeta =
    WIDGET_SIZE_OPTIONS.find((opt) => opt.id === widget.size) || WIDGET_SIZE_OPTIONS[1];
  const currentTheme =
    THEME_PRESETS.find((t) => t.id === settings.themeId) || THEME_PRESETS[0];
  const currentMaterialLabel =
    (settings.surfaceMaterial || 'liquid-glass') === 'liquid-glass' ? '液态玻璃' : '亚克力磨砂';
  const currentBellPreset =
    BELL_SCHEDULE_PRESETS.find((b) => b.id === settings.bellPresetId)?.name.split('（')[0] ||
    '自定义作息';
  const needsOverlayPerm =
    nativeAndroid &&
    island.enabled &&
    (island.islandMode === 'floating-island' ||
      island.islandMode === 'system-hybrid' ||
      !island.islandMode) &&
    !permStatus.overlayGranted;

  // ==========================================
  // 一级设置主菜单
  // ==========================================
  if (activeSection === 'root') {
    return (
      <div>
        <div className="hero-header">
          <div className="hero-top-row">
            <h1 className="hero-title">设置中心</h1>
            <button
              type="button"
              className="pill-badge"
              style={{ border: '1px solid rgba(255,255,255,0.45)', cursor: 'pointer' }}
              onClick={onOpenImport}
            >
              <Upload size={13} /> 导入 / 备份
            </button>
          </div>
        </div>

        {/* 核心常用功能分组 */}
        <div className="card settings-hub-group">
          <div className="settings-hub-section-label">常用个性化</div>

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
                程序内一键联动切换桌面样式 · 上传背景图与自由框选显示区域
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
                切换液态玻璃 / 亚克力磨砂质感 · 主题配色与课表壁纸
              </div>
            </div>
            <ChevronRight size={17} className="settings-hub-chevron" />
          </button>

          <button
            type="button"
            className="settings-hub-row"
            onClick={() => openSection('island')}
          >
            <span
              className="settings-hub-icon"
              style={{ background: 'linear-gradient(135deg, #7c3aed, #a855f7)' }}
            >
              <BellRing size={18} />
            </span>
            <div className="settings-hub-body">
              <div className="settings-hub-title-row">
                <span className="settings-hub-title">顶部灵动岛与提醒</span>
                <span className={`settings-hub-badge ${needsOverlayPerm ? 'is-warn' : ''}`}>
                  {needsOverlayPerm
                    ? '待开悬浮窗'
                    : island.enabled
                      ? `提前 ${island.leadMinutes} 分钟`
                      : '已关闭'}
                </span>
              </div>
              <div className="settings-hub-desc">
                独立悬浮灵动岛权限配置 · 课前提醒与后台保活设置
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
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 7, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-soft btn-sm"
                disabled={checkingUpdate}
                onClick={handleOpenGithubUpdate}
              >
                <Download size={12} />{' '}
                {checkingUpdate ? '正在获取并下载…' : '检查更新（自动下载最新版）'}
              </button>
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
                  切换 4×2 / 2×2 / 4×4 等不同比例时，可直接拖动下方画框或调节滑块，精准选定图片的哪一部分显示在桌面小组件背景中。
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
              首次使用请在桌面长按空白处 → 添加小组件，搜索「智慧琴园」添加任意一个卡片；添加后长按边缘可自由调整尺寸，文字已采用等比渲染防拉伸，后续直接在上方切换样式与取景区域即可实时联动。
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
                      backgroundColor: theme.primary,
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

      {/* 二级页 3：顶部灵动岛与提醒 */}
      {activeSection === 'island' && (
        <div className="card">
          <div className="card-title-row">
            <h2 className="card-title">
              <BellRing size={16} color="var(--primary)" /> 系统级灵动岛与常驻提醒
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
                checked={island.enabled}
                onChange={(checked) => updateIsland({ enabled: checked })}
              />
            </label>
          </div>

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
                课前重点提醒时间
              </label>
              <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--primary)' }}>
                提前 {island.leadMinutes} 分钟
              </span>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
              {LEAD_PRESETS.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`btn btn-sm ${
                    island.leadMinutes === m ? 'btn-primary' : 'btn-outline'
                  }`}
                  onClick={() => updateIsland({ leadMinutes: m })}
                >
                  {m} 分钟
                </button>
              ))}
            </div>

            <input
              type="range"
              min={1}
              max={60}
              step={1}
              value={island.leadMinutes}
              onChange={(e) => updateIsland({ leadMinutes: Number(e.target.value) })}
              style={{ width: '100%' }}
            />
          </div>

          {nativeAndroid && (
            <div className="form-group">
              <label className="form-label">系统灵动岛上岛方式（退出软件后仍常驻）</label>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
                {ISLAND_MODE_OPTIONS.map((opt) => {
                  const currentMode =
                    ISLAND_MODE_OPTIONS.some((o) => o.id === island.islandMode)
                      ? island.islandMode
                      : 'floating-island';
                  const active = currentMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className={`btn btn-sm ${active ? 'btn-primary' : 'btn-outline'}`}
                      onClick={() => updateIsland({ islandMode: opt.id })}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <p className="muted-text" style={{ margin: 0, lineHeight: 1.5 }}>
                {
                  (
                    ISLAND_MODE_OPTIONS.find(
                      (o) => o.id === island.islandMode,
                    ) || ISLAND_MODE_OPTIONS[0]
                  ).hint
                }
              </p>
            </div>
          )}

          {!nativeAndroid && (
            <p className="muted-text" style={{ margin: '0 0 10px', lineHeight: 1.55 }}>
              倒计时按实际上课时间计算。iPhone 用系统时敏通知（装上 Live Activity
              扩展后由系统灵动岛显示）；鸿蒙端同步实况通知；网页端保留顶部预览胶囊。
            </p>
          )}

          <div style={{ display: 'grid', gap: 4, marginBottom: 12 }}>
            <label className="neu-switch-row">
              <span>上课期间显示下课倒计时</span>
              <NeumorphicSwitch
                checked={island.showOngoingCountdown}
                onChange={(checked) => updateIsland({ showOngoingCountdown: checked })}
              />
            </label>
            <label className="neu-switch-row">
              <span>退出软件后全天常驻下节课（WakeUp 常驻模式）</span>
              <NeumorphicSwitch
                checked={island.alwaysShowTodayBar ?? true}
                onChange={(checked) => updateIsland({ alwaysShowTodayBar: checked })}
              />
            </label>
            {nativeAndroid && (
              <label className="neu-switch-row">
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                    其他应用上岛时自动收起避让
                  </div>
                  <div className="muted-text" style={{ fontSize: 11.5, marginTop: 2 }}>
                    听歌、通话、横屏看视频自动收起避让；开启下方第 4 步后还可自动避让小米超级岛 / 外卖 / 打车 / 导航 / 计时器
                  </div>
                </div>
                <NeumorphicSwitch
                  checked={island.autoYieldToOtherIslands ?? true}
                  onChange={(checked) => updateIsland({ autoYieldToOtherIslands: checked })}
                />
              </label>
            )}
            <label className="neu-switch-row">
              <span>{nativeAndroid ? '开启系统后台灵动岛与通知守护' : '联动系统通知实时提醒'}</span>
              <NeumorphicSwitch
                checked={island.enableSystemNotification}
                onChange={async (checked) => {
                  if (checked) {
                    const ok = await requestIslandNotificationPermission();
                    if (!ok) {
                      onNotify('请先在弹窗或系统设置中授予通知权限，才能在手机系统级显示提醒');
                    }
                    if (nativeAndroid) {
                      getIslandPermissionStatus().then(setPermStatus).catch(() => {});
                    }
                  }
                  updateIsland({ enableSystemNotification: checked });
                }}
              />
            </label>
          </div>

          {nativeAndroid && (
            <div style={{ marginBottom: 12 }}>
              <div className="form-label" style={{ marginBottom: 6 }}>
                独立灵动岛权限配置（全机型免厂商白名单）
              </div>
              <div
                className="muted-text"
                style={{
                  fontSize: 11.5,
                  lineHeight: 1.55,
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: 'var(--bg-page)',
                  marginBottom: 8,
                }}
              >
                {permStatus.overlayGranted
                  ? '✓ 悬浮窗权限已开启！智慧琴园已精准贴合前置摄像头左右两翼，轻触展开交互、点外部收起，听歌/通话/横屏自动避让。'
                  : '请先点下方「1. 开启悬浮窗权限（必开）」，在系统页打开「允许显示在其他应用上层 / 显示悬浮窗」，即可在摄像头挖孔左右独立弹出可交互灵动岛！'}
              </div>
              <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className={`btn btn-sm ${
                    permStatus.overlayGranted ? 'btn-outline' : 'btn-primary'
                  }`}
                  onClick={async () => {
                    const opened = await openSystemOverlaySettings();
                    onNotify(
                      opened
                        ? '请在打开的系统页面中开启「允许显示在其他应用上层 / 显示悬浮窗」，返回后即可立即弹出顶部灵动岛！'
                        : '请前往手机「设置 → 应用管理 → 智慧琴园 → 权限管理」手动开启「显示悬浮窗」',
                    );
                  }}
                >
                  {permStatus.overlayGranted
                    ? '✓ 1. 悬浮窗灵动岛权限已开启'
                    : '1. 开启悬浮窗权限（必开）'}
                </button>

                <button
                  type="button"
                  className={`btn btn-sm ${
                    permStatus.notificationsGranted ? 'btn-outline' : 'btn-primary'
                  }`}
                  onClick={async () => {
                    const ok = await requestIslandNotificationPermission();
                    const st = await getIslandPermissionStatus();
                    setPermStatus(st);
                    if (!ok) {
                      await openSystemNotificationSettings();
                      onNotify('请在系统通知页打开「允许通知」，以维持后台灵动岛守护进程');
                    } else {
                      onNotify('✓ 系统通知权限已就绪');
                    }
                  }}
                >
                  {permStatus.notificationsGranted
                    ? '✓ 2. 系统通知已开启'
                    : '2. 授权系统通知'}
                </button>

                <button
                  type="button"
                  className={`btn btn-sm ${
                    permStatus.ignoringBatteryOptimizations ? 'btn-outline' : 'btn-primary'
                  }`}
                  onClick={async () => {
                    await requestSystemBatteryKeepAlive();
                    window.setTimeout(() => {
                      getIslandPermissionStatus().then(setPermStatus).catch(() => {});
                    }, 900);
                  }}
                >
                  {permStatus.ignoringBatteryOptimizations
                    ? '✓ 3. 后台保活已开启'
                    : '3. 开启后台保活（退出不掉线）'}
                </button>

                <button
                  type="button"
                  className={`btn btn-sm ${
                    permStatus.coexistenceListenerGranted ? 'btn-outline' : 'btn-soft'
                  }`}
                  onClick={async () => {
                    const opened = await openSystemNotificationListenerSettings();
                    onNotify(
                      opened
                        ? '请找到「智慧琴园 · 灵动岛自动避让检测」并开启，即可在小米超级岛/外卖/导航/音乐上岛时自动收起避让！'
                        : '请前往「设置 → 隐私/权限 → 通知使用权」开启智慧琴园自动避让检测',
                    );
                  }}
                >
                  {permStatus.coexistenceListenerGranted
                    ? '✓ 4. 其他应用上岛避让已开启'
                    : '4. 开启其他应用上岛避让（推荐）'}
                </button>
              </div>

              {/* 挖孔灵动岛位置微调 */}
              <div
                style={{
                  marginTop: 10,
                  padding: '10px 12px',
                  borderRadius: 12,
                  background: 'var(--bg-recessed)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 6,
                  }}
                >
                  <span style={{ fontSize: 12.5, fontWeight: 800 }}>
                    摄像头挖孔位置微调（自动适配，偏差时可微调）
                  </span>
                  <button
                    type="button"
                    className="btn-link-compact"
                    onClick={() => updateIsland({ islandOffsetXDp: 0, islandOffsetYDp: 0 })}
                  >
                    归零重置
                  </button>
                </div>
                <div className="form-row-2">
                  <div>
                    <label className="form-label">
                      左右微调 ({island.islandOffsetXDp ?? 0}dp)
                    </label>
                    <input
                      type="range"
                      min={-40}
                      max={40}
                      step={1}
                      value={island.islandOffsetXDp ?? 0}
                      onChange={(e) => updateIsland({ islandOffsetXDp: Number(e.target.value) })}
                      style={{ width: '100%' }}
                    />
                  </div>
                  <div>
                    <label className="form-label">
                      上下微调 ({island.islandOffsetYDp ?? 0}dp)
                    </label>
                    <input
                      type="range"
                      min={-16}
                      max={24}
                      step={1}
                      value={island.islandOffsetYDp ?? 0}
                      onChange={(e) => updateIsland({ islandOffsetYDp: Number(e.target.value) })}
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={async () => {
                if (!island.enabled || !island.enableSystemNotification) {
                  updateIsland({ enabled: true, enableSystemNotification: true });
                }
                await requestIslandNotificationPermission();
                onTriggerIslandPreview();
                if (nativeAndroid) {
                  const st = await getIslandPermissionStatus();
                  setPermStatus(st);
                  const curMode = island.islandMode || 'floating-island';
                  if (curMode === 'floating-island' || curMode === 'system-hybrid') {
                    if (st.overlayGranted) {
                      onNotify('顶部独立灵动岛已弹出（持续 3 分钟）！轻触展开详情，上滑可快速收起。');
                    } else {
                      onNotify('尚未开启悬浮窗权限！请先点上方「1. 开启悬浮窗权限（必开）」即可在顶部挖孔处独立弹出灵动岛。');
                    }
                  } else if (curMode === 'origin-media') {
                    onNotify('已发送媒体播控岛测试卡片（持续 3 分钟），可查看媒体岛或下拉通知栏！');
                  } else {
                    onNotify('已发送常驻状态栏倒计时提醒（持续 3 分钟），请查看顶部状态栏与下拉通知栏！');
                  }
                }
              }}
            >
              <Play size={13} />{' '}
              {nativeAndroid ? '立即测试顶部灵动岛' : '立即预览灵动岛提醒'}
            </button>

            <button
              type="button"
              className="btn btn-soft btn-sm"
              onClick={async () => {
                if (courses.length === 0) {
                  onNotify('请先导入课程表，再导出到系统日历');
                  return;
                }
                const ics = exportToIcs(
                  courses,
                  settings.semesterStartMonday,
                  settings.bellSchedule,
                  island.leadMinutes,
                );
                if (nativeAndroid) {
                  const opened = await openNativeCalendarIcs(ics);
                  onNotify(
                    opened
                      ? `已唤起系统日历导入课表（含提前 ${island.leadMinutes} 分钟提醒），确认导入后可联动 ${islandBrand.islandName} / 系统日程提醒！`
                      : '未找到系统日历导入器，可前往「导入 → 导出系统日历 (.ics)」手动导入',
                  );
                } else {
                  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
                  const a = document.createElement('a');
                  a.href = URL.createObjectURL(blob);
                  a.download = '智慧琴园课表.ics';
                  a.click();
                  onNotify(`已下载 .ics 日历文件（含提前 ${island.leadMinutes} 分钟提醒），用系统日历打开即可同步提醒`);
                }
              }}
            >
              <Calendar size={13} />{' '}
              {nativeAndroid ? islandBrand.calendarBtn : '一键导入系统日历（全品牌联动提醒）'}
            </button>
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
              <label className="form-label">学期名称</label>
              <input
                className="form-input"
                value={settings.semesterName}
                onChange={(e) => onUpdateSettings({ semesterName: e.target.value })}
              />
            </div>
            <div className="form-row-2">
              <div className="form-group">
                <label className="form-label">第一周周一日期</label>
                <input
                  type="date"
                  className="form-input"
                  value={settings.semesterStartMonday}
                  onChange={(e) => onUpdateSettings({ semesterStartMonday: e.target.value })}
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
                    <div style={{ fontSize: 13.5, fontWeight: 700 }}>{item.label}</div>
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
                    Safari 打开在线版点击底部「分享 → 添加到主屏幕」免签直装，或下载 `.ipa` 自签 / TestFlight
                  </div>
                </div>
              </div>
              <div className="settings-dock-row">
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>华为鸿蒙 HarmonyOS</div>
                  <div className="muted-text" style={{ fontSize: 11.5 }}>
                    鸿蒙 4.2 及以下直装 `.apk`；纯血鸿蒙 5.0+ 用华为浏览器添加到桌面离线运行，或使用鸿蒙工程编译 `.hap` 万能卡片
                  </div>
                </div>
              </div>
              <div className="settings-dock-row">
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>Android 全机型</div>
                  <div className="muted-text" style={{ fontSize: 11.5 }}>
                    永久签名版 `.apk`，支持后续版本直接覆盖升级保留课表；跨端切换可用「导入页 → 复制全量备份码」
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
                    '【智慧琴园 · 湖北大学课表助手】支持苹果 iPhone、华为鸿蒙、安卓全平台！\n' +
                    '👉 苹果 iOS / 纯血鸿蒙免签直装在线版：https://naoptrump08.github.io/zhihui-qinyuan-hubu/\n' +
                    '📦 安卓永久签名 APK / iOS IPA / 鸿蒙工程下载：https://github.com/NaopTrump08/zhihui-qinyuan-hubu/releases/latest';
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
                disabled={checkingUpdate}
                onClick={handleOpenGithubUpdate}
              >
                <Download size={13} />{' '}
                {checkingUpdate ? '正在自动下载最新版…' : '检查更新并自动下载最新版'}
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
