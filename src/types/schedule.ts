export type TabKey = 'today' | 'week' | 'portal' | 'import' | 'settings';

export type DayOfWeek = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type SurfaceMaterial = 'liquid-glass' | 'acrylic';

export type IslandDisplayMode =
  | 'floating-island'
  | 'system-hybrid'
  | 'origin-media'
  | 'wakeup-classic';

export interface IslandReminderSettings {
  enabled: boolean;
  leadMinutes: number;
  showOngoingCountdown: boolean;
  enableSystemNotification: boolean;
  /** WakeUp 模式：退出应用后全天常驻下节课与倒计时 */
  alwaysShowTodayBar?: boolean;
  /** 安卓系统级上岛渲染引擎 */
  islandMode?: IslandDisplayMode;
  /** 其他应用（听歌/通话/小米超级岛/导航/横屏）上岛时自动收起避让 */
  autoYieldToOtherIslands?: boolean;
  /** 顶部挖孔灵动岛水平微调偏移 (dp) */
  islandOffsetXDp?: number;
  /** 顶部挖孔灵动岛垂直微调偏移 (dp) */
  islandOffsetYDp?: number;
}

export interface WidgetSettings {
  size: 'compact' | 'medium' | 'large' | 'week';
  skinId: string;
  customBgImage?: string;
  customBgIsDark?: boolean;
  /** 自定义背景取景水平焦点 0-100 (%)，默认 50 */
  customBgPosX?: number;
  /** 自定义背景取景垂直焦点 0-100 (%)，默认 50 */
  customBgPosY?: number;
  /** 自定义背景取景放大倍数 1.0-2.5，默认 1.0 */
  customBgZoom?: number;
  /** 程序内切换小组件样式时，自动联动刷新桌面已添加的小组件 */
  syncStyleToDesktop?: boolean;
  overlayOpacity: number; // 0.15 - 0.8
  textTheme: 'auto' | 'light' | 'dark';
}

export interface WidgetSkinPreset {
  id: string;
  name: string;
  backgroundCss: string;
  accentColor: string;
  defaultText: 'light' | 'dark';
}

export interface WallpaperPreset {
  id: string;
  name: string;
  cssBackground: string;
  previewColor: string;
  isDark?: boolean;
}

export interface CourseItem {
  id: string;
  name: string;
  teacher: string;
  location: string;
  /** 1 = 周一 ... 7 = 周日 */
  dayOfWeek: DayOfWeek;
  /** 开始节次 (1-12) */
  startSection: number;
  /** 结束节次 (1-12) */
  endSection: number;
  /** 上课周次数组，如 [1, 2, 3, ..., 16] */
  weeks: number[];
  /** 原始周次描述文本 */
  weekText?: string;
  /** 卡片颜色 (Hex) */
  color: string;
  /** 备注 */
  note?: string;
  /** 数据来源 */
  source?: 'demo' | 'manual' | 'html' | 'csv' | 'portal';
}

export interface BellPeriod {
  section: number;
  startTime: string; // HH:mm
  endTime: string;   // HH:mm
  periodGroup: 'morning' | 'afternoon' | 'evening';
}

export interface BellSchedulePreset {
  id: string;
  name: string;
  description: string;
  periods: BellPeriod[];
}

export interface ThemePreset {
  id: string;
  name: string;
  primary: string;
  primaryDark: string;
  primarySoft: string;
  accent: string;
  bgTint: string;
  isDark?: boolean;
}

export interface PortalShortcut {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  category: 'academic' | 'campus' | 'custom';
  badge?: string;
  isCourseEntry?: boolean;
  targetKeyword?: string;
}

export interface AppSettings {
  semesterName: string;
  semesterStartMonday: string; // YYYY-MM-DD
  maxWeeks: number;
  showNonCurrentWeek: boolean;
  showWeekend: boolean;
  themeId: string;
  surfaceMaterial?: SurfaceMaterial;
  bellPresetId: string;
  bellSchedule: BellPeriod[];
  backgroundImage?: string;
  backgroundImageIsDark?: boolean;
  backgroundOpacity: number; // 0.1 - 0.9
  backgroundBlur: number;    // 0 - 16 px
  wallpaperPresetId: string;
  hideLatticeOnWallpaper: boolean;
  dockTabs: TabKey[];
  islandReminder: IslandReminderSettings;
  widget: WidgetSettings;
}

export interface ScheduleStoreState {
  courses: CourseItem[];
  settings: AppSettings;
  customShortcuts: PortalShortcut[];
  lastImportedAt?: string;
  initialized: boolean;
}

export interface ExtractedWebPayload {
  url?: string;
  title?: string;
  htmlParts: string[];
}
