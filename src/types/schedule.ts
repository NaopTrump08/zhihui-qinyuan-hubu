export type TabKey = 'today' | 'week' | 'portal' | 'import' | 'settings';

export type DayOfWeek = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type SurfaceMaterial = 'liquid-glass' | 'acrylic';

export type IslandDisplayMode =
  | 'system-hybrid'
  | 'wakeup-classic';

export interface IslandReminderSettings {
  enabled: boolean;
  leadMinutes: number;
  showOngoingCountdown: boolean;
  enableSystemNotification: boolean;
  /** 退出应用后常驻系统通知栏下节课与倒计时 */
  alwaysShowTodayBar?: boolean;
  /** 系统通知通道模式（纯系统原生协议，绝不使用悬浮窗自绘） */
  islandMode?: IslandDisplayMode;
}

export interface ExamItem {
  id: string;
  courseName: string;
  courseCode?: string;
  /** YYYY-MM-DD */
  examDate: string;
  /** HH:mm */
  startTime: string;
  /** HH:mm */
  endTime: string;
  location: string;
  campus?: string;
  seatNumber?: string;
  examType?: string;
  teacher?: string;
  note?: string;
  color: string;
  source?: 'portal' | 'html' | 'csv' | 'text' | 'manual';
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
  isExamEntry?: boolean;
  targetKeyword?: string;
}

export interface AppSettings {
  semesterName: string;
  semesterStartMonday: string; // YYYY-MM-DD
  maxWeeks: number;
  showNonCurrentWeek: boolean;
  showWeekend: boolean;
  /** 冷启动时展示文艺每日一言开屏（轻触即跳） */
  showDailyQuoteSplash?: boolean;
  /** 每日一言开屏驻留时长（秒） */
  dailyQuoteDurationSec?: 2 | 3.2 | 4.5;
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
  exams: ExamItem[];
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
