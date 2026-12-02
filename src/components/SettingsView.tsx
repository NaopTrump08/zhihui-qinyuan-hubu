import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BellRing,
  Calendar,
  Clock,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  LayoutPanelTop,
  Palette,
  Play,
  Share2,
  Smartphone,
  Upload,
} from 'lucide-react';
import {
  THEME_PRESETS,
  WALLPAPER_PRESETS,
  WIDGET_SKIN_PRESETS,
} from '../constants/hubuPresets';
import {
  getIslandPermissionStatus,
  isAndroidNative,
  openNativeCalendarIcs,
  openSystemNotificationSettings,
  requestIslandNotificationPermission,
  requestSystemBatteryKeepAlive,
  type IslandPermissionStatus,
} from '../native/islandBridge';
import type {
  AppSettings,
  CourseItem,
  IslandDisplayMode,
  TabKey,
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

const ALL_TAB_META: Array<{ key: TabKey; label: string; locked?: boolean }> = [
  { key: 'today', label: '今日' },
  { key: 'week', label: '课表' },
  { key: 'portal', label: '智慧琴园' },
  { key: 'import', label: '导入' },
  { key: 'settings', label: '设置', locked: true },
];

const LEAD_PRESETS = [5, 10, 15, 20, 30];

const ISLAND_MODE_OPTIONS: Array<{
  id: IslandDisplayMode;
  label: string;
  hint: string;
}> = [
  {
    id: 'system-hybrid',
    label: 'Android 16 实况灵动岛 / 系统常驻（推荐）',
    hint: '优先调用 Android 16 原生实况通知（兼容原子岛 / 超级岛 / 流体云 / 灵动胶囊 / Flyme 实况 / Now Bar），与听歌完全独立不冲突；旧版安卓自动运行常驻状态栏倒计时，也可一键导入系统日历触发原生提醒。',
  },
  {
    id: 'wakeup-classic',
    label: 'WakeUp 经典常驻通知栏',
    hint: '纯系统状态栏倒计时 + 下拉实况卡片，稳定省电、全机型兼容。',
  },
  {
    id: 'origin-media',
    label: '媒体随身听桥接（实验性）',
    hint: '以媒体卡片形态展示于通知中心与锁屏控制区，不抢音频焦点。',
  },
];

interface IslandBrandCopy {
  islandName: string;
  calendarBtn: string;
  legacyDetail: string;
}

function resolveIslandBrandCopy(status: IslandPermissionStatus): IslandBrandCopy {
  const key = `${status.manufacturer || ''} ${status.brand || ''}`.toLowerCase();
  if (/vivo|iqoo/.test(key)) {
    return {
      islandName: '原子岛',
      calendarBtn: '一键导入系统日历（联动原子岛）',
      legacyDetail:
        'vivo OriginOS 5 仅对自带「原子日历」及签约白名单 App 开放顶部原子岛；除常驻状态栏倒计时外，推荐点下方「一键导入系统日历」由原子日历原生上岛！',
    };
  }
  if (/xiaomi|redmi|poco/.test(key)) {
    return {
      islandName: '超级岛 / 焦点通知',
      calendarBtn: '一键导入系统日历（联动超级岛）',
      legacyDetail:
        '小米 HyperOS 2 及以下对第三方焦点通知 / 超级岛有开放平台白名单限制；除常驻状态栏与锁屏倒计时外，推荐点下方「一键导入系统日历」由系统日历联动提醒！',
    };
  }
  if (/oppo|oneplus|realme/.test(key)) {
    return {
      islandName: '流体云',
      calendarBtn: '一键导入系统日历（联动流体云）',
      legacyDetail:
        'OPPO / 一加 ColorOS 15 流体云仅对合作白名单开放；除常驻状态栏倒计时外，推荐点下方「一键导入系统日历」由系统日历联动流体云提醒！',
    };
  }
  if (/honor/.test(key)) {
    return {
      islandName: '灵动胶囊',
      calendarBtn: '一键导入系统日历（联动灵动胶囊）',
      legacyDetail:
        '荣耀 MagicOS 8/9 灵动胶囊需厂商实况窗白名单；除常驻状态栏与锁屏卡片外，推荐点下方「一键导入系统日历」由系统日程联动提醒！',
    };
  }
  if (/huawei/.test(key)) {
    return {
      islandName: '实况窗',
      calendarBtn: '一键导入系统日历（联动日程提醒）',
      legacyDetail:
        '华为实况窗需开放平台 LiveViewKit 白名单；当前通过常驻状态栏倒计时 + 锁屏卡片 + 桌面小组件提醒，也可一键导入系统日历联动！',
    };
  }
  if (/meizu/.test(key)) {
    return {
      islandName: 'Flyme 实况通知',
      calendarBtn: '一键导入系统日历（联动实况通知）',
      legacyDetail:
        '已写入 Flyme 实况胶囊协议与常驻状态栏倒计时，如未弹出顶部胶囊可同时点下方「一键导入系统日历」联动提醒！',
    };
  }
  if (/samsung/.test(key)) {
    return {
      islandName: 'Now Bar 实况',
      calendarBtn: '一键导入系统日历（联动日程提醒）',
      legacyDetail:
        '升级至 One UI 8（Android 16）可直连 Now Bar 实况胶囊；当前版本走状态栏倒计时 + 锁屏通知，也可一键导入系统日历！',
    };
  }
  return {
    islandName: status.islandBrandName || '系统灵动岛',
    calendarBtn: '一键导入系统日历（全品牌联动灵动岛）',
    legacyDetail:
      '系统将通过状态栏实时倒计时 + 锁屏实况卡片提醒，也可点击下方「一键导入系统日历」借系统日历触发原子岛 / 超级岛 / 流体云 / 灵动胶囊提醒！',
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

  const island = settings.islandReminder;
  const dockTabs = settings.dockTabs;
  const widget = settings.widget;

  const nativeAndroid = isAndroidNative();
  const [permStatus, setPermStatus] = useState<IslandPermissionStatus>({
    notificationsGranted: true,
    canScheduleExact: true,
    ignoringBatteryOptimizations: false,
  });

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
    compressImageFile(file, 720, (compressed, isDark) => {
      updateWidget({ customBgImage: compressed, customBgIsDark: isDark });
      onNotify('已更新桌面小组件自定义背景');
    });
    e.target.value = '';
  };

  return (
    <div>
      <div className="hero-header">
        <div className="hero-top-row">
          <h1 className="hero-title">个性化设置中心</h1>
          <button
            type="button"
            className="pill-badge"
            style={{ border: '1px solid rgba(255,255,255,0.45)', cursor: 'pointer' }}
            onClick={onOpenImport}
          >
            <Upload size={13} /> 导入/备份
          </button>
        </div>
      </div>

      {/* 1. 桌面小组件工坊 */}
      <div className="card">
        <div className="card-title-row">
          <h2 className="card-title">
            <Smartphone size={16} color="var(--primary)" /> 桌面小组件
          </h2>
          <button
            type="button"
            className="btn btn-soft btn-sm"
            onClick={onOpenStandaloneWidget}
          >
            <ExternalLink size={12} /> 独立小窗模式
          </button>
        </div>

        {/* 实时交互预览 */}
        <div style={{ marginBottom: 14 }}>
          <DesktopWidgetCard
            courses={courses}
            currentWeek={currentWeek}
            bellSchedule={settings.bellSchedule}
            widget={widget}
          />
        </div>

        <div className="widget-options-grid" style={{ marginBottom: 10 }}>
          <div>
            <label className="form-label">小组件样式（桌面共提供 4 种可自由拉大尺寸）</label>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(
                [
                  { id: 'compact', label: '2×2 下节课' },
                  { id: 'medium', label: '4×2 今日列表' },
                  { id: 'large', label: '4×4 今日全景' },
                  { id: 'week', label: '4×4 本周网格' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`btn btn-sm ${widget.size === opt.id ? 'btn-primary' : 'btn-outline'}`}
                  onClick={() => updateWidget({ size: opt.id })}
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

        <div className="form-group">
          <label className="form-label">小组件背景皮肤 / 自定义图片</label>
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
            className="btn btn-soft btn-sm"
            onClick={() => widgetBgRef.current?.click()}
          >
            <ImageIcon size={14} /> 上传自定义小组件背景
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

        <p className="muted-text" style={{ margin: '8px 0 0', fontSize: 11.5, lineHeight: 1.5 }}>
          桌面长按空白处 → 添加小组件，搜索「智慧琴园」即可任选 <strong>4×4 本周课表网格</strong>、
          <strong>4×4 今日全景大卡片</strong>、<strong>4×2 今日列表</strong> 或{' '}
          <strong>2×2 下节课倒计时</strong>，添加到桌面后也可长按边缘自由拖大；上方选择的皮肤与文字颜色会同步到全部桌面小组件。
        </p>

        {widget.customBgImage && (
          <div style={{ marginTop: 10 }}>
            <label className="form-label">
              小组件背景遮罩浓度 ({Math.round(widget.overlayOpacity * 100)}%)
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
        )}
      </div>

      {/* 2. 主题色与自定义课表背景画廊 */}
      <div className="card">
        <div className="card-title-row">
          <h2 className="card-title">
            <Palette size={16} color="var(--primary)" /> 主题色与自定义课表背景
          </h2>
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

      {/* 3. 系统级灵动岛与常驻提醒（WakeUp 模式） */}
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
                    : 'system-hybrid';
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
              系统级常驻 · {islandBrand.islandName}与权限诊断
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
              {permStatus.sdkInt
                ? permStatus.supportsPromotedLiveUpdates
                  ? permStatus.canPostPromotedNotifications
                    ? `✓ 当前系统为 Android ${permStatus.androidRelease || '16'}（API ${permStatus.sdkInt}），系统「实况更新 / ${islandBrand.islandName}」权限已开启！`
                    : `当前系统为 Android ${permStatus.androidRelease || '16'}（API ${permStatus.sdkInt}）支持原生实况通知，请点击下方第 1 步在系统设置中打开「实况通知 / ${islandBrand.islandName}」开关即可上岛！`
                  : `当前系统为 Android ${permStatus.androidRelease || '15 及以下'}（API ${permStatus.sdkInt}）：未到 Android 16 时，${islandBrand.legacyDetail}`
                : '点按下方按钮授予系统通知、实况开关与后台保活，或一键导入系统日历（全品牌适配）。'}
            </div>
            <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn btn-sm ${
                  permStatus.notificationsGranted &&
                  (!permStatus.supportsPromotedLiveUpdates || permStatus.canPostPromotedNotifications)
                    ? 'btn-outline'
                    : 'btn-primary'
                }`}
                onClick={async () => {
                  const ok = await requestIslandNotificationPermission();
                  const st = await getIslandPermissionStatus();
                  setPermStatus(st);
                  await openSystemNotificationSettings();
                  if (ok) {
                    const bName = resolveIslandBrandCopy(st).islandName;
                    onNotify(
                      st.supportsPromotedLiveUpdates
                        ? `请在通知设置中开启「实况更新 / ${bName}显示」开关！`
                        : `可在系统通知页确认「锁屏通知 / 横幅 / ${bName}」均已开启`,
                    );
                  }
                }}
              >
                {permStatus.supportsPromotedLiveUpdates
                  ? permStatus.canPostPromotedNotifications
                    ? `✓ 1. ${islandBrand.islandName}已开启`
                    : `1. 开启 Android 16 ${islandBrand.islandName}权限`
                  : permStatus.notificationsGranted
                    ? '✓ 1. 系统通知已开启（点此检查）'
                    : '1. 授权系统通知'}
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
                  ? '✓ 2. 后台保活已开启'
                  : '2. 开启后台保活（退出不掉线）'}
              </button>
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
              const ok = await requestIslandNotificationPermission();
              if (!ok) {
                onNotify('请先授予系统通知权限，才能在手机系统级显示实况提醒');
              }
              onTriggerIslandPreview();
              if (nativeAndroid) {
                const st = await getIslandPermissionStatus();
                setPermStatus(st);
                const bName = resolveIslandBrandCopy(st).islandName;
                if (st.notificationsGranted) {
                  if (st.supportsPromotedLiveUpdates && !st.canPostPromotedNotifications) {
                    onNotify(`已发送测试提醒；请先点击上方「1. 开启 Android 16 ${bName}权限」才能上岛！`);
                  } else if (island.islandMode === 'origin-media') {
                    onNotify('已发送媒体岛测试通知（持续 3 分钟），可下拉通知栏/锁屏查看！');
                  } else {
                    onNotify(
                      `已发送系统实况倒计时提醒（持续 3 分钟），请查看顶部状态栏与下拉通知栏；Android 15 及以下机型可点右侧一键导入系统日历联动 ${bName}！`,
                    );
                  }
                }
              }
            }}
          >
            <Play size={13} />{' '}
            {nativeAndroid
              ? '立即测试实况提醒'
              : '立即预览灵动岛提醒'}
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

      {/* 4. 底部菜单栏功能数量与顺序定制 */}
      <div className="card">
        <div className="card-title-row">
          <h2 className="card-title">
            <LayoutPanelTop size={16} color="var(--primary)" /> 底部菜单栏定制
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

      <div className="responsive-two-col" style={{ marginBottom: 13 }}>
        {/* 5. 学期与校历 */}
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

        {/* 6. 湖大作息与课时长度 */}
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

      {/* 7. 全平台安装与分享（苹果 / 华为 / 安卓） */}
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
          <a
            href="https://github.com/NaopTrump08/zhihui-qinyuan-hubu/releases/latest"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-outline btn-sm"
          >
            <ExternalLink size={13} /> 下载各端安装包 (GitHub)
          </a>
        </div>
      </div>

      {/* 8. 软件信息与著作权声明 */}
      <div className="card brand-copyright-card">
        <img src="./logo.png" alt="智慧琴园" className="brand-copyright-logo" />
        <div className="brand-copyright-body">
          <div className="brand-copyright-name">智慧琴园 · v1.4.8</div>
          <div className="brand-copyright-text">该软件著作权归@余奕铭(2556551772)所有</div>
          <a
            href="./privacy.html"
            target="_blank"
            rel="noopener noreferrer"
            style={{
              fontSize: 11.5,
              color: 'var(--primary)',
              fontWeight: 700,
              textDecoration: 'none',
              marginTop: 3,
              display: 'inline-block',
            }}
          >
            《隐私政策与用户服务协议》
          </a>
        </div>
      </div>
    </div>
  );
};
