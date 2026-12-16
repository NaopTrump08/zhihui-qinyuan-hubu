import type {
  AppSettings,
  BellSchedulePreset,
  CourseItem,
  PortalShortcut,
  ThemePreset,
  WallpaperPreset,
  WidgetSkinPreset,
} from '../types/schedule';

export const COURSE_COLOR_PALETTE = [
  '#0B7050', // 湖大绿
  '#2563EB', // 沙湖蓝
  '#D97706', // 银杏金
  '#DB2777', // 樱花粉
  '#7C3AED', // 丁香紫
  '#0891B2', // 青瓷蓝
  '#059669', // 翠竹青
  '#EA580C', // 丹桂橙
  '#4F46E5', // 靛青紫
  '#DC2626', // 朱砂红
];

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'hubu-green',
    name: '湖大绿（官方工作台）',
    primary: '#0B7050',
    primaryDark: '#07523A',
    primarySoft: '#E6F4EF',
    accent: '#10B981',
    bgTint: '#F3F7F5',
  },
  {
    id: 'shahu-blue',
    name: '沙湖霁蓝',
    primary: '#1D4ED8',
    primaryDark: '#1E3A8A',
    primarySoft: '#EFF6FF',
    accent: '#3B82F6',
    bgTint: '#F4F7FC',
  },
  {
    id: 'ginkgo-gold',
    name: '银杏暖金',
    primary: '#B45309',
    primaryDark: '#78350F',
    primarySoft: '#FEF3C7',
    accent: '#F59E0B',
    bgTint: '#FCF9F2',
  },
  {
    id: 'sakura-pink',
    name: '樱花浅粉',
    primary: '#BE185D',
    primaryDark: '#831843',
    primarySoft: '#FCE7F3',
    accent: '#EC4899',
    bgTint: '#FDF5F9',
  },
  {
    id: 'midnight-dark',
    name: '深邃极夜',
    primary: '#10B981',
    primaryDark: '#047857',
    primarySoft: 'rgba(16, 185, 129, 0.18)',
    accent: '#34D399',
    bgTint: '#060D1A',
    isDark: true,
  },
];

/**
 * 湖北大学本科生院作息（2026-04-30 发布）。
 * https://jwc.hubei-university.com/info/1050/4011.htm
 * 秋令自 2026-10-08 起，夏令自 2026-05-06 起。官方表只有 11 节。
 * 第 2 节、第 6 节后为大课间 15 分钟，其余同段课间为 10 分钟。
 */
export interface HubuSemesterPreset {
  id: string;
  label: string;
  semesterName: string;
  startMonday: string;
  bellPresetId: 'hubu-standard' | 'hubu-summer-1430';
  hint: string;
}

export const HUBU_SEMESTER_PRESETS: HubuSemesterPreset[] = [
  {
    id: '2026-fall',
    label: '2026 秋季学期',
    semesterName: '2026-2027 第一学期',
    startMonday: '2026-09-07',
    bellPresetId: 'hubu-standard',
    hint: '秋令 14:00 午课',
  },
  {
    id: '2027-spring',
    label: '2027 春季学期',
    semesterName: '2026-2027 第二学期',
    startMonday: '2027-03-01',
    bellPresetId: 'hubu-summer-1430',
    hint: '春夏 14:30 午课',
  },
];

export const BELL_SCHEDULE_PRESETS: BellSchedulePreset[] = [
  {
    id: 'hubu-standard',
    name: '湖大秋令作息（2026-10-08 起）',
    description: '本科生院秋令：08:00 / 14:00 / 19:00 起，共 11 节。第 2、6 节后大课间 15 分钟',
    periods: [
      { section: 1, startTime: '08:00', endTime: '08:45', periodGroup: 'morning' },
      { section: 2, startTime: '08:55', endTime: '09:40', periodGroup: 'morning' },
      { section: 3, startTime: '09:55', endTime: '10:40', periodGroup: 'morning' },
      { section: 4, startTime: '10:50', endTime: '11:35', periodGroup: 'morning' },
      { section: 5, startTime: '14:00', endTime: '14:45', periodGroup: 'afternoon' },
      { section: 6, startTime: '14:55', endTime: '15:40', periodGroup: 'afternoon' },
      { section: 7, startTime: '15:55', endTime: '16:40', periodGroup: 'afternoon' },
      { section: 8, startTime: '16:50', endTime: '17:35', periodGroup: 'afternoon' },
      { section: 9, startTime: '19:00', endTime: '19:45', periodGroup: 'evening' },
      { section: 10, startTime: '19:55', endTime: '20:40', periodGroup: 'evening' },
      { section: 11, startTime: '20:50', endTime: '21:35', periodGroup: 'evening' },
    ],
  },
  {
    id: 'hubu-summer-1430',
    name: '湖大夏令作息（2026-05-06 起）',
    description: '上午、晚间与秋令相同，下午 14:30 起，共 11 节。第 2、6 节后大课间 15 分钟',
    periods: [
      { section: 1, startTime: '08:00', endTime: '08:45', periodGroup: 'morning' },
      { section: 2, startTime: '08:55', endTime: '09:40', periodGroup: 'morning' },
      { section: 3, startTime: '09:55', endTime: '10:40', periodGroup: 'morning' },
      { section: 4, startTime: '10:50', endTime: '11:35', periodGroup: 'morning' },
      { section: 5, startTime: '14:30', endTime: '15:15', periodGroup: 'afternoon' },
      { section: 6, startTime: '15:25', endTime: '16:10', periodGroup: 'afternoon' },
      { section: 7, startTime: '16:25', endTime: '17:10', periodGroup: 'afternoon' },
      { section: 8, startTime: '17:20', endTime: '18:05', periodGroup: 'afternoon' },
      { section: 9, startTime: '19:00', endTime: '19:45', periodGroup: 'evening' },
      { section: 10, startTime: '19:55', endTime: '20:40', periodGroup: 'evening' },
      { section: 11, startTime: '20:50', endTime: '21:35', periodGroup: 'evening' },
    ],
  },
];

export const HUBU_OFFICIAL_SHORTCUTS: PortalShortcut[] = [
  {
    id: 'sso-portal',
    title: '统一身份认证',
    subtitle: 'sso.hubu.edu.cn · 单点登录入口',
    url: 'https://sso.hubu.edu.cn',
    category: 'campus',
    badge: '必先登录',
  },
  {
    id: 'jwxt-timetable',
    title: '个人课表查询',
    subtitle: '强智教务 · 登录后点击顶部一键提取',
    url: 'https://jwxt.hubu.edu.cn/jsxsd/xskb/xskb_list.do',
    category: 'academic',
    badge: '抓课表',
    isCourseEntry: true,
  },
  {
    id: 'jwxt-exam',
    title: '期末考试安排',
    subtitle: '强智教务 · 公共课与专业课考试安排一键导入',
    url: 'https://jwxt.hubu.edu.cn/jsxsd/xsks/xsksap_query',
    category: 'academic',
    badge: '抓考试',
    isExamEntry: true,
  },
  {
    id: 'jwxt-home',
    title: '强智教务系统主页',
    subtitle: 'jwxt.hubu.edu.cn/jsxsd',
    url: 'https://jwxt.hubu.edu.cn/jsxsd/',
    category: 'academic',
    isCourseEntry: true,
  },
  {
    id: 'smart-logistics',
    title: '智慧后勤',
    subtitle: '报修、水电缴费 · 非校园网自动切换 WebVPN',
    url: 'https://zhhq.hubu.edu.cn/wap/#/index',
    category: 'academic',
    badge: '校外兜底',
  },
  {
    id: 'sports-venue',
    title: '体育场馆预约',
    subtitle: '羽毛球、乒乓球及体育馆场地预约',
    url: 'https://one.hubu.edu.cn',
    category: 'academic',
    badge: '预约',
    targetKeyword: '场馆',
  },
  {
    id: 'jwxt-classroom',
    title: '空闲教室查询',
    subtitle: '按教学楼与节次查自习空教室',
    url: 'https://jwxt.hubu.edu.cn/jsxsd/kbcx/kbxx_classroom',
    category: 'academic',
  },
  {
    id: 'jwxt-select',
    title: '学生选课中心',
    subtitle: '通识选修与专业课程选退课',
    url: 'https://jwxt.hubu.edu.cn/jsxsd/xsxk/xklc_list',
    category: 'academic',
  },
  {
    id: 'hubu-home',
    title: '智慧琴园办事大厅',
    subtitle: 'one.hubu.edu.cn · 湖大一站式门户',
    url: 'https://one.hubu.edu.cn',
    category: 'campus',
  },
  {
    id: 'hubu-webvpn',
    title: '校外 WebVPN 通道',
    subtitle: 'webvpn.hubu.edu.cn · 免校园网访问后勤与内网资源',
    url: 'https://webvpn.hubu.edu.cn',
    category: 'campus',
    badge: '免校园网',
  },
  {
    id: 'hubu-jwc',
    title: '湖北大学本科生院',
    subtitle: '教务公告、校历及作息安排',
    url: 'https://jwc.hubu.edu.cn',
    category: 'campus',
  },
  {
    id: 'hubu-lib',
    title: '湖北大学图书馆',
    subtitle: '馆藏检索与座位预约入口',
    url: 'https://lib.hubu.edu.cn',
    category: 'campus',
  },
];

export const WIDGET_SKIN_PRESETS: WidgetSkinPreset[] = [
  {
    id: 'obsidian-glass',
    name: '曜石黑玻璃',
    backgroundCss: 'linear-gradient(135deg, #090F1E 0%, #13223D 55%, #0C2D27 100%)',
    accentColor: '#34D399',
    defaultText: 'light',
  },
  {
    id: 'qinyuan-emerald',
    name: '琴园翡翠',
    backgroundCss: 'linear-gradient(135deg, #064E3B 0%, #0B7050 58%, #10B981 100%)',
    accentColor: '#A7F3D0',
    defaultText: 'light',
  },
  {
    id: 'morning-porcelain',
    name: '晨雾白瓷',
    backgroundCss: 'linear-gradient(135deg, #F8FAFC 0%, #E6F4EF 55%, #EFF6FF 100%)',
    accentColor: '#0B7050',
    defaultText: 'dark',
  },
  {
    id: 'shahu-azure',
    name: '沙湖晴蓝',
    backgroundCss: 'linear-gradient(135deg, #1E3A8A 0%, #2563EB 55%, #0EA5E9 100%)',
    accentColor: '#BAE6FD',
    defaultText: 'light',
  },
  {
    id: 'sunset-amber',
    name: '落日暖珀',
    backgroundCss: 'linear-gradient(135deg, #7C2D12 0%, #D97706 55%, #F59E0B 100%)',
    accentColor: '#FEF3C7',
    defaultText: 'light',
  },
  {
    id: 'wakeup-macaron',
    name: 'WakeUp 纯白',
    backgroundCss: 'linear-gradient(135deg, #FFFFFF 0%, #F4FBF8 55%, #EEF6FF 100%)',
    accentColor: '#0B7050',
    defaultText: 'dark',
  },
  {
    id: 'sakura-blossom',
    name: '樱粉晚霞',
    backgroundCss: 'linear-gradient(135deg, #FFF1F2 0%, #FCE7F3 55%, #FEF3C7 100%)',
    accentColor: '#BE185D',
    defaultText: 'dark',
  },
];

export const WALLPAPER_PRESETS: WallpaperPreset[] = [
  {
    id: 'default-lattice',
    name: '默认光学点阵',
    cssBackground: '',
    previewColor: 'linear-gradient(135deg, #E6F4EF 0%, #D1FAE5 100%)',
  },
  {
    id: 'shahu-dawn',
    name: '沙湖晨曦',
    cssBackground:
      'radial-gradient(circle at 18% 16%, rgba(16, 185, 129, 0.34), transparent 45%), radial-gradient(circle at 82% 24%, rgba(56, 189, 248, 0.32), transparent 48%), linear-gradient(160deg, #E0F2FE 0%, #ECFDF5 52%, #F0FDF4 100%)',
    previewColor: 'linear-gradient(160deg, #BAE6FD 0%, #A7F3D0 100%)',
  },
  {
    id: 'qinyuan-mist',
    name: '琴园翠霭',
    cssBackground:
      'radial-gradient(circle at 75% 15%, rgba(52, 211, 153, 0.36), transparent 42%), radial-gradient(circle at 20% 78%, rgba(11, 112, 80, 0.28), transparent 48%), linear-gradient(145deg, #064E3B 0%, #0B7050 48%, #0F172A 100%)',
    previewColor: 'linear-gradient(145deg, #064E3B 0%, #0B7050 100%)',
    isDark: true,
  },
  {
    id: 'ginkgo-evening',
    name: '银杏晚照',
    cssBackground:
      'radial-gradient(circle at 80% 18%, rgba(251, 191, 36, 0.36), transparent 46%), radial-gradient(circle at 18% 72%, rgba(244, 114, 182, 0.25), transparent 50%), linear-gradient(155deg, #FEF3C7 0%, #FCE7F3 55%, #FFFBEB 100%)',
    previewColor: 'linear-gradient(155deg, #FDE68A 0%, #FBCFE8 100%)',
  },
  {
    id: 'aurora-galaxy',
    name: '星河极光',
    cssBackground:
      'radial-gradient(circle at 22% 22%, rgba(16, 185, 129, 0.35), transparent 42%), radial-gradient(circle at 80% 58%, rgba(124, 58, 237, 0.35), transparent 46%), radial-gradient(circle at 38% 88%, rgba(37, 99, 235, 0.35), transparent 45%), linear-gradient(165deg, #030712 0%, #0F172A 55%, #1E1B4B 100%)',
    previewColor: 'linear-gradient(165deg, #064E3B 0%, #312E81 100%)',
    isDark: true,
  },
];

export const DEFAULT_SETTINGS: AppSettings = {
  semesterName: '2026-2027 学年第一学期',
  semesterStartMonday: '2026-09-07',
  maxWeeks: 20,
  showNonCurrentWeek: true,
  showWeekend: false,
  showDailyQuoteSplash: true,
  dailyQuoteDurationSec: 3.2,
  themeId: 'hubu-green',
  surfaceMaterial: 'liquid-glass',
  bellPresetId: 'hubu-standard',
  bellSchedule: BELL_SCHEDULE_PRESETS[0].periods,
  backgroundOpacity: 0.78,
  backgroundBlur: 0,
  wallpaperPresetId: 'default-lattice',
  hideLatticeOnWallpaper: true,
  dockTabs: ['today', 'week', 'portal', 'settings'],
  islandReminder: {
    enabled: true,
    leadMinutes: 15,
    showOngoingCountdown: true,
    enableSystemNotification: true,
    alwaysShowTodayBar: false,
    islandMode: 'system-hybrid',
  },
  widget: {
    size: 'medium',
    skinId: 'obsidian-glass',
    customBgPosX: 50,
    customBgPosY: 50,
    customBgZoom: 1,
    syncStyleToDesktop: false,
    overlayOpacity: 0.38,
    textTheme: 'auto',
  },
};

export const DEMO_HUBU_COURSES: CourseItem[] = [
  {
    id: 'demo-1',
    name: '高等数学 A(上)',
    teacher: '张明远',
    location: '教三 302',
    dayOfWeek: 1,
    startSection: 1,
    endSection: 2,
    weeks: Array.from({ length: 16 }, (_, i) => i + 1),
    weekText: '1-16周',
    color: '#0B7050',
    source: 'demo',
  },
  {
    id: 'demo-2',
    name: '数据结构与算法',
    teacher: '李静雯',
    location: '计科实验楼 504',
    dayOfWeek: 1,
    startSection: 5,
    endSection: 6,
    weeks: Array.from({ length: 16 }, (_, i) => i + 1),
    weekText: '1-16周',
    color: '#2563EB',
    source: 'demo',
  },
  {
    id: 'demo-3',
    name: '大学英语(三)',
    teacher: '陈思琪',
    location: '教四 205',
    dayOfWeek: 2,
    startSection: 3,
    endSection: 4,
    weeks: [1, 3, 5, 7, 9, 11, 13, 15],
    weekText: '1-15(单周)',
    color: '#D97706',
    source: 'demo',
  },
  {
    id: 'demo-4',
    name: '马克思主义基本原理',
    teacher: '周建华',
    location: '逸夫楼 B401',
    dayOfWeek: 2,
    startSection: 3,
    endSection: 4,
    weeks: [2, 4, 6, 8, 10, 12, 14, 16],
    weekText: '2-16(双周)',
    color: '#7C3AED',
    source: 'demo',
  },
  {
    id: 'demo-5',
    name: '操作系统原理',
    teacher: '王浩然',
    location: '教三 408',
    dayOfWeek: 3,
    startSection: 1,
    endSection: 2,
    weeks: [1, 2, 3, 4, 5, 6, 7, 8],
    weekText: '1-8周',
    color: '#0891B2',
    source: 'demo',
  },
  {
    id: 'demo-6',
    name: '操作系统实验',
    teacher: '王浩然',
    location: '计科实验楼 302',
    dayOfWeek: 3,
    startSection: 1,
    endSection: 2,
    weeks: [9, 10, 11, 12, 13, 14, 15, 16],
    weekText: '9-16周',
    color: '#059669',
    source: 'demo',
  },
  {
    id: 'demo-7',
    name: '沙湖人文讲座（通识）',
    teacher: '刘文博',
    location: '图书馆报告厅',
    dayOfWeek: 4,
    startSection: 9,
    endSection: 10,
    weeks: [3, 5, 7, 9, 11],
    weekText: '3,5,7,9,11周',
    color: '#DB2777',
    source: 'demo',
  },
  {
    id: 'demo-8',
    name: '体育与健康（羽毛球）',
    teacher: '赵宇航',
    location: '二号体育馆',
    dayOfWeek: 5,
    startSection: 7,
    endSection: 8,
    weeks: Array.from({ length: 16 }, (_, i) => i + 1),
    weekText: '1-16周',
    color: '#EA580C',
    source: 'demo',
  },
];
