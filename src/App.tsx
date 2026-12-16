import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  Clock,
  Compass,
  LayoutGrid,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import { AutoUpdateBanner } from './components/AutoUpdateBanner';
import { BellScheduleEditor } from './components/BellScheduleEditor';
import { CourseModal } from './components/CourseModal';
import { DailyQuoteSplash } from './components/DailyQuoteSplash';
import { DesktopWidgetCard } from './components/DesktopWidgetCard';
import { ExamModal } from './components/ExamModal';
import { ImportView } from './components/ImportView';
import { LiquidBottomDock } from './components/LiquidBottomDock';
import { LiquidGlassDefs } from './components/LiquidGlassDefs';
import { PlatformInstallBanner } from './components/PlatformInstallBanner';
import { QinyuanHubView } from './components/QinyuanHubView';
import { SettingsView, type SettingsSection } from './components/SettingsView';
import { TodayView } from './components/TodayView';
import { WeekGridView } from './components/WeekGridView';
import {
  COURSE_COLOR_PALETTE,
  HUBU_OFFICIAL_SHORTCUTS,
  THEME_PRESETS,
  WALLPAPER_PRESETS,
} from './constants/hubuPresets';
import { useScheduleStore } from './hooks/useScheduleStore';
import {
  isAndroidNative,
  syncNativeDayReminders,
  syncNativeIslandDaemon,
} from './native/islandBridge';
import { isNativeAndroidApp, openQinyuanNativePortal } from './native/qinyuanBridge';
import { syncNativeDesktopWidget } from './native/widgetBridge';
import type { CourseItem, DayOfWeek, ExamItem, TabKey } from './types/schedule';
import { parseExamSchedule } from './utils/examParser';
import { parseHubuHtmlTimetable } from './utils/timetableParser';
import { calculateCurrentWeek } from './utils/weekParser';

declare global {
  interface Window {
    __qinyuanHandleBack?: () => 'handled' | 'exit';
  }
}

interface ToastState {
  id: number;
  text: string;
  undoLabel?: string;
  onUndo?: () => void;
}

const TAB_CONFIG: Record<TabKey, { label: string; icon: React.ReactNode }> = {
  today: { label: '今日', icon: <CalendarDays size={20} /> },
  week: { label: '课表', icon: <LayoutGrid size={20} /> },
  portal: { label: '智慧琴园', icon: <Compass size={20} /> },
  import: { label: '导入', icon: <Upload size={20} /> },
  settings: { label: '设置', icon: <SlidersHorizontal size={20} /> },
};

const TAB_ORDER_ALL: TabKey[] = ['today', 'week', 'portal', 'import', 'settings'];
const DAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export function App() {
  const {
    state,
    loadDemoSchedule,
    replaceCourses,
    mergeCourses,
    upsertCourse,
    deleteCourse,
    clearAllCourses,
    replaceExams,
    mergeExams,
    upsertExam,
    deleteExam,
    clearAllExams,
    updateSettings,
    addCustomShortcut,
    removeCustomShortcut,
    exportFullBackupCode,
    restoreFullBackup,
    storageWarning,
    clearStorageWarning,
  } = useScheduleStore();

  const [standaloneWidgetMode, setStandaloneWidgetMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('widget') === '1';
  });

  const [activeTab, setActiveTab] = useState<TabKey>('week');
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('root');
  const [pageDirection, setPageDirection] = useState<'left' | 'right' | 'none'>('none');
  // 全新用户尚无任何课程时直接跳过开屏直达一键导课引导；导课完成后冷启动正常展示每日一言
  const shouldShowColdStartSplash =
    state.courses.length > 0 && Boolean(state.settings.showDailyQuoteSplash ?? true);
  const [splashVisible, setSplashVisible] = useState<boolean>(() => shouldShowColdStartSplash);
  const [todayKey, setTodayKey] = useState<string>(() => new Date().toDateString());
  const prevTabRef = useRef<TabKey>('week');
  const returnTabRef = useRef<TabKey | null>(null);
  const lastBackPressRef = useRef<number>(0);
  const splashGuardUntilRef = useRef<number>(0);

  const handleSplashVisibilityChange = useCallback((visible: boolean) => {
    setSplashVisible(visible);
    if (!visible) {
      splashGuardUntilRef.current = Date.now() + 450;
    }
  }, []);

  // 跨午夜 / 跨周一从后台唤醒时自动刷新当前教学周，避免 singleTask 常驻导致周次卡死上周
  useEffect(() => {
    const syncDay = () => {
      const next = new Date().toDateString();
      setTodayKey((prev) => (prev === next ? prev : next));
    };
    const timer = window.setInterval(syncDay, 60_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') syncDay();
    };
    window.addEventListener('focus', syncDay);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', syncDay);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const currentWeek = useMemo(
    () =>
      calculateCurrentWeek(
        state.settings.semesterStartMonday,
        new Date(),
        state.settings.maxWeeks,
      ),
    [state.settings.semesterStartMonday, state.settings.maxWeeks, todayKey],
  );
  const [selectedWeek, setSelectedWeek] = useState<number>(currentWeek);
  const [modalCourse, setModalCourse] = useState<Partial<CourseItem> | null>(null);
  const [modalExam, setModalExam] = useState<Partial<ExamItem> | null>(null);
  const [modalSiblings, setModalSiblings] = useState<CourseItem[]>([]);
  const [bellModalOpen, setBellModalOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const [dockSize, setDockSize] = useState<{ width: number; height: number }>({
    width: 480,
    height: 60,
  });

  useEffect(() => {
    setSelectedWeek(currentWeek);
  }, [currentWeek]);

  // 自动同步桌面小组件数据到安卓原生 AppWidget（260ms 防抖，拖动裁剪/滑块时保持 60fps 丝滑）
  useEffect(() => {
    const timer = window.setTimeout(() => {
      syncNativeDesktopWidget(
        state.courses,
        currentWeek,
        state.settings.bellSchedule,
        state.settings.widget,
        state.settings.semesterStartMonday,
        state.settings.maxWeeks,
        state.settings.showWeekend,
        state.settings.islandReminder.leadMinutes,
      );
    }, 260);
    return () => window.clearTimeout(timer);
  }, [
    state.courses,
    currentWeek,
    state.settings.bellSchedule,
    state.settings.widget,
    state.settings.semesterStartMonday,
    state.settings.maxWeeks,
    state.settings.showWeekend,
    state.settings.islandReminder.leadMinutes,
  ]);

  // 后台同步纯原生系统课前提醒（绝不使用悬浮窗自绘，仅通过 OS 原生通知协议触发超级岛/原子岛/实况窗/流体云）
  useEffect(() => {
    const rem = state.settings.islandReminder;
    if (isAndroidNative()) {
      const enabled = Boolean(rem.enabled && rem.enableSystemNotification);
      syncNativeIslandDaemon({
        enabled,
        leadMinutes: rem.leadMinutes,
        showOngoingCountdown: rem.showOngoingCountdown,
        alwaysShowTodayBar: false,
        islandMode: rem.islandMode || 'system-hybrid',
        semesterStartMonday: state.settings.semesterStartMonday,
        maxWeeks: state.settings.maxWeeks,
        currentWeek,
        bellSchedule: state.settings.bellSchedule,
        courses: state.courses,
      });
    } else if (rem.enabled && rem.enableSystemNotification) {
      syncNativeDayReminders(
        state.courses,
        currentWeek,
        state.settings.bellSchedule,
        rem.leadMinutes,
      );
    }
  }, [
    state.courses,
    currentWeek,
    state.settings.bellSchedule,
    state.settings.semesterStartMonday,
    state.settings.maxWeeks,
    state.settings.islandReminder,
  ]);

  const switchTab = useCallback(
    (nextTab: TabKey, returnToOrigin = false) => {
      if (nextTab === prevTabRef.current) {
        if (nextTab === 'settings') {
          setSettingsSection('root');
        }
        return;
      }
      if (returnToOrigin) {
        returnTabRef.current = prevTabRef.current;
      } else {
        returnTabRef.current = null;
      }
      const dock = state.settings.dockTabs;
      const prevIdx = dock.includes(prevTabRef.current)
        ? dock.indexOf(prevTabRef.current)
        : TAB_ORDER_ALL.indexOf(prevTabRef.current);
      const nextIdx = dock.includes(nextTab)
        ? dock.indexOf(nextTab)
        : TAB_ORDER_ALL.indexOf(nextTab);
      setPageDirection(nextIdx >= prevIdx ? 'right' : 'left');
      prevTabRef.current = nextTab;
      if (nextTab !== 'settings') {
        setSettingsSection('root');
      }
      setActiveTab(nextTab);
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [state.settings.dockTabs],
  );

  const notify = useCallback(
    (text: string, options?: { undoLabel?: string; onUndo?: () => void; durationMs?: number }) => {
      const id = Date.now();
      setToast({ id, text, undoLabel: options?.undoLabel, onUndo: options?.onUndo });
      window.setTimeout(() => {
        setToast((prev) => (prev?.id === id ? null : prev));
      }, options?.durationMs ?? 3600);
    },
    [],
  );

  useEffect(() => {
    if (storageWarning) {
      notify(storageWarning, { durationMs: 5000 });
      clearStorageWarning();
    }
  }, [clearStorageWarning, notify, storageWarning]);

  // Android 手势导航 / 返回键清晰层级返回栈（开屏/局部弹窗 → 弹窗 → 跨页直达返回原页 / 二级设置页 → 回课表首页 → 双击退出）
  useEffect(() => {
    window.__qinyuanHandleBack = (): 'handled' | 'exit' => {
      if (window.__qinyuanDismissSplash?.()) {
        return 'handled';
      }
      const w = window as unknown as { __qinyuanDismissLocalModal?: () => boolean };
      if (w.__qinyuanDismissLocalModal?.()) {
        return 'handled';
      }
      if (modalCourse) {
        setModalCourse(null);
        return 'handled';
      }
      if (modalExam) {
        setModalExam(null);
        return 'handled';
      }
      if (bellModalOpen) {
        setBellModalOpen(false);
        return 'handled';
      }
      if (standaloneWidgetMode) {
        setStandaloneWidgetMode(false);
        if (window.location.search.includes('widget=1')) {
          window.history.replaceState({}, '', window.location.pathname);
        }
        return 'handled';
      }
      if (activeTab === 'settings' && settingsSection !== 'root') {
        if (returnTabRef.current) {
          const origin = returnTabRef.current;
          returnTabRef.current = null;
          setSettingsSection('root');
          switchTab(origin, false);
          return 'handled';
        }
        setSettingsSection('root');
        window.scrollTo({ top: 0, behavior: 'auto' });
        return 'handled';
      }
      if (returnTabRef.current) {
        const origin = returnTabRef.current;
        returnTabRef.current = null;
        switchTab(origin, false);
        return 'handled';
      }
      if (activeTab !== 'week') {
        switchTab('week', false);
        return 'handled';
      }
      const nowMs = Date.now();
      if (nowMs - lastBackPressRef.current > 2000) {
        lastBackPressRef.current = nowMs;
        notify('再返回一次退出智慧琴园', { durationMs: 2000 });
        return 'handled';
      }
      return 'exit';
    };
    return () => {
      delete window.__qinyuanHandleBack;
    };
  }, [
    modalCourse,
    modalExam,
    bellModalOpen,
    standaloneWidgetMode,
    activeTab,
    settingsSection,
    switchTab,
    notify,
  ]);

  const handleOpenCoursePortal = useCallback(async () => {
    const courseShortcut =
      HUBU_OFFICIAL_SHORTCUTS.find((s) => s.id === 'jwxt-timetable') || HUBU_OFFICIAL_SHORTCUTS[1];
    if (isNativeAndroidApp()) {
      try {
        const res = await openQinyuanNativePortal({
          url: courseShortcut.url,
          title: courseShortcut.title,
          isCourseEntry: true,
          isExamEntry: false,
        });
        if (res.extractedPayload) {
          const parsed = parseHubuHtmlTimetable(res.extractedPayload, 'portal');
          if (parsed.length > 0) {
            replaceCourses(parsed);
            notify(`成功从强智教务提取并导入 ${parsed.length} 门课程！`);
            switchTab('week');
          } else {
            notify('未在当前页检测到课表表格，请打开「个人课表查询」后再点提取。');
          }
        }
      } catch (err) {
        notify(`打开教务课表页面失败：${String(err)}`);
      }
      return;
    }
    window.open(courseShortcut.url, '_blank', 'noopener,noreferrer');
    notify('已在新窗口打开强智教务课表页，全选复制表格后回到此处粘贴即可导入！');
  }, [notify, replaceCourses, switchTab]);

  const handleOpenExamPortal = useCallback(async () => {
    const examShortcut =
      HUBU_OFFICIAL_SHORTCUTS.find((s) => s.id === 'jwxt-exam') || {
        id: 'jwxt-exam',
        title: '考试安排查询（期末考核）',
        subtitle: '强智教务',
        url: 'https://jwxt.hubu.edu.cn/jsxsd/xsks/xsksap_query',
        category: 'academic' as const,
        isExamEntry: true,
      };
    if (isNativeAndroidApp()) {
      try {
        const res = await openQinyuanNativePortal({
          url: examShortcut.url,
          title: examShortcut.title,
          isCourseEntry: false,
          isExamEntry: true,
        });
        if (res.extractedExamPayload) {
          const parsedExams = parseExamSchedule(res.extractedExamPayload, 'portal');
          if (parsedExams.length > 0) {
            mergeExams(parsedExams);
            notify(`成功从强智教务提取并导入 ${parsedExams.length} 场考试安排！`);
            switchTab('today');
          } else {
            notify('未在当前页识别出考试表格，请展开考试列表后再点「一键提取考试」。');
          }
        }
      } catch (err) {
        notify(`打开教务考试页面失败：${String(err)}`);
      }
      return;
    }
    window.open(examShortcut.url, '_blank', 'noopener,noreferrer');
    notify('已在新窗口打开强智教务考试安排页，复制表格内容后回到下方粘贴即可导入！');
  }, [mergeExams, notify, switchTab]);

  const activeTheme = useMemo(
    () => THEME_PRESETS.find((t) => t.id === state.settings.themeId) || THEME_PRESETS[0],
    [state.settings.themeId],
  );

  const activeWallpaper = useMemo(
    () =>
      WALLPAPER_PRESETS.find((w) => w.id === state.settings.wallpaperPresetId) ||
      WALLPAPER_PRESETS[0],
    [state.settings.wallpaperPresetId],
  );

  const hasCustomBackground =
    Boolean(state.settings.backgroundImage) ||
    Boolean(activeWallpaper.cssBackground);

  const isDarkSurface = (() => {
    if (state.settings.backgroundImage && state.settings.backgroundOpacity >= 0.35) {
      return state.settings.backgroundImageIsDark ?? Boolean(activeTheme.isDark);
    }
    if (activeWallpaper.id !== 'default-lattice') {
      return Boolean(activeWallpaper.isDark);
    }
    return Boolean(activeTheme.isDark);
  })();

  const primarySoftCss = isDarkSurface
    ? `color-mix(in srgb, ${activeTheme.accent} 22%, rgba(15, 23, 42, 0.58))`
    : activeTheme.isDark
      ? 'rgba(11, 112, 80, 0.13)'
      : activeTheme.primarySoft;

  const primaryTextCss = isDarkSurface
    ? `color-mix(in srgb, ${activeTheme.accent} 72%, #ffffff)`
    : activeTheme.isDark
      ? '#0b7050'
      : activeTheme.primary;

  const bgPageCss = isDarkSurface
    ? activeTheme.isDark
      ? activeTheme.bgTint
      : '#07101f'
    : activeTheme.isDark
      ? '#eef6f2'
      : activeTheme.bgTint;

  const themeVars = useMemo(
    () =>
      ({
        '--primary': activeTheme.primary,
        '--primary-dark': activeTheme.primaryDark,
        '--primary-soft': primarySoftCss,
        '--primary-text': primaryTextCss,
        '--accent': activeTheme.accent,
        '--bg-page': bgPageCss,
      }) as React.CSSProperties,
    [activeTheme, bgPageCss, primarySoftCss, primaryTextCss],
  );

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--primary', activeTheme.primary);
    root.style.setProperty('--primary-dark', activeTheme.primaryDark);
    root.style.setProperty('--primary-soft', primarySoftCss);
    root.style.setProperty('--primary-text', primaryTextCss);
    root.style.setProperty('--accent', activeTheme.accent);
    root.style.setProperty('--bg-page', bgPageCss);
    if (isDarkSurface) {
      root.classList.add('theme-dark');
    } else {
      root.classList.remove('theme-dark');
    }
    import('./native/islandBridge').then(({ syncSystemStatusBarAppearance }) => {
      syncSystemStatusBarAppearance(isDarkSurface);
    });
    const safeBridge = (window as unknown as {
      HubuSafeInsets?: { getInsetsJson?: () => string };
      HarmonyQinyuanBridge?: { getSafeInsets?: () => string };
    }).HubuSafeInsets;
    const rawInsetsJson =
      safeBridge?.getInsetsJson?.() ||
      (window as unknown as {
        HarmonyQinyuanBridge?: { getSafeInsets?: () => string };
      }).HarmonyQinyuanBridge?.getSafeInsets?.();
    if (rawInsetsJson) {
      try {
        const parsed = JSON.parse(rawInsetsJson) as {
          top?: number;
          bottom?: number;
        };
        if (typeof parsed.top === 'number') {
          root.style.setProperty('--safe-top', `${parsed.top}px`);
        }
        if (typeof parsed.bottom === 'number') {
          root.style.setProperty('--safe-bottom', `${parsed.bottom}px`);
        }
      } catch {
        // ignore
      }
    }
  }, [activeTheme, bgPageCss, isDarkSurface, primarySoftCss, primaryTextCss]);

  const handleSelectCourse = (course: CourseItem, siblings: CourseItem[] = []) => {
    if (splashVisible || Date.now() < splashGuardUntilRef.current) return;
    setModalCourse(course);
    setModalSiblings(siblings);
  };

  const handleCreateAtSlot = (dayOfWeek: DayOfWeek, startSection: number) => {
    if (splashVisible || Date.now() < splashGuardUntilRef.current) return;
    const maxSec = Math.max(
      1,
      state.settings.bellSchedule.reduce((m, b) => Math.max(m, b.section), state.settings.bellSchedule.length || 11),
    );
    const safeStart = Math.max(1, Math.min(maxSec, startSection));
    setModalSiblings([]);
    setModalCourse({
      dayOfWeek,
      startSection: safeStart,
      endSection: Math.min(maxSec, safeStart + 1),
      weeks: Array.from({ length: Math.min(16, state.settings.maxWeeks) }, (_, i) => i + 1),
      color: COURSE_COLOR_PALETTE[state.courses.length % COURSE_COLOR_PALETTE.length],
    });
  };

  const handleMoveCourse = useCallback(
    (
      course: CourseItem,
      targetDay: DayOfWeek,
      targetStartSection: number,
      targetEndSection: number,
    ) => {
      const previous = { ...course };
      const updated: CourseItem = {
        ...course,
        dayOfWeek: targetDay,
        startSection: targetStartSection,
        endSection: targetEndSection,
      };
      upsertCourse(updated);
      notify(
        `已移动「${course.name}」至 ${DAY_NAMES[targetDay - 1]} 第${targetStartSection}-${targetEndSection}节`,
        {
          undoLabel: '撤销',
          durationMs: 4800,
          onUndo: () => {
            upsertCourse(previous);
            setToast(null);
            notify(`已恢复「${previous.name}」原时间`);
          },
        },
      );
    },
    [notify, upsertCourse],
  );

  if (standaloneWidgetMode) {
    return (
      <div
        className={`app-shell widget-standalone-shell ${isDarkSurface ? 'theme-dark' : ''}`}
        style={themeVars}
      >
        <div className="ambient-stage" aria-hidden="true">
          <div className="lattice-grid" />
        </div>
        <div className="widget-standalone-wrap">
          <DesktopWidgetCard
            courses={state.courses}
            currentWeek={currentWeek}
            bellSchedule={state.settings.bellSchedule}
            widget={state.settings.widget}
            showWeekend={state.settings.showWeekend}
            leadMinutes={state.settings.islandReminder.leadMinutes}
            standalone
            onSelectCourse={(c) => {
              setStandaloneWidgetMode(false);
              handleSelectCourse(c);
            }}
            onExitStandalone={() => {
              setStandaloneWidgetMode(false);
              if (window.location.search.includes('widget=1')) {
                window.history.replaceState({}, '', window.location.pathname);
              }
            }}
          />
          <footer className="app-copyright-footer" style={{ marginTop: 14 }}>
            卖余的鱼老板
          </footer>
        </div>
      </div>
    );
  }

  const dockTabs = state.settings.dockTabs;
  const stageClass =
    pageDirection === 'right'
      ? 'page-stage dir-right'
      : pageDirection === 'left'
        ? 'page-stage dir-left'
        : 'page-stage';

  const surfaceMaterial =
    state.settings.surfaceMaterial === 'acrylic' ? 'acrylic' : 'liquid-glass';

  return (
    <div
      className={`app-shell material-${surfaceMaterial} ${isDarkSurface ? 'theme-dark' : ''} ${
        hasCustomBackground ? 'has-rich-bg' : ''
      }`}
      style={themeVars}
    >
      {surfaceMaterial === 'liquid-glass' && (
        <LiquidGlassDefs dockWidth={dockSize.width} dockHeight={dockSize.height} />
      )}

      <DailyQuoteSplash
        enabled={shouldShowColdStartSplash}
        durationSec={state.settings.dailyQuoteDurationSec ?? 3.2}
        isDarkSurface={isDarkSurface}
        onVisibilityChange={handleSplashVisibilityChange}
      />

      <AutoUpdateBanner onNotify={notify} waitForSplash={splashVisible} />

      {/* 顶部状态栏与底栏下方柔和防护遮罩，杜绝滚动内容与系统时钟/手势条重影碰撞 */}
      <div className="status-bar-scrim" aria-hidden="true" />
      <div className="bottom-dock-scrim" aria-hidden="true" />

      {/* 光学背景舞台 + 课表预设画廊 / 自定义壁纸 */}
      <div
        className="ambient-stage"
        aria-hidden="true"
        style={
          !state.settings.backgroundImage && activeWallpaper.cssBackground
            ? { background: activeWallpaper.cssBackground }
            : undefined
        }
      >
        {!(hasCustomBackground && state.settings.hideLatticeOnWallpaper) && (
          <div className="lattice-grid" />
        )}
      </div>

      {state.settings.backgroundImage && (
        <div
          className="app-wallpaper"
          style={{
            backgroundImage: `url(${state.settings.backgroundImage})`,
            opacity: state.settings.backgroundOpacity,
            filter:
              state.settings.backgroundBlur > 0
                ? `blur(${state.settings.backgroundBlur}px)`
                : undefined,
          }}
        />
      )}

      {toast && (
        <div className="toast-banner" role="status">
          <span>{toast.text}</span>
          {toast.onUndo && (
            <button
              type="button"
              className="toast-undo-btn"
              onClick={() => toast.onUndo?.()}
            >
              {toast.undoLabel || '撤销'}
            </button>
          )}
        </div>
      )}

      <main className="app-content">
        <PlatformInstallBanner onNotify={notify} />
        <div key={activeTab} className={stageClass}>
          {activeTab === 'today' && (
            <TodayView
              courses={state.courses}
              exams={state.exams}
              currentWeek={currentWeek}
              bellSchedule={state.settings.bellSchedule}
              leadMinutes={state.settings.islandReminder.leadMinutes}
              onSelectCourse={(c) => handleSelectCourse(c)}
              onSelectExam={(ex) => setModalExam(ex)}
              onAddExam={() => setModalExam({})}
              onGoToImportExams={() => switchTab('import', true)}
              onGoToPortal={() => switchTab('portal')}
              onLoadDemo={() => {
                loadDemoSchedule();
                notify('已载入湖北大学示例课表');
              }}
            />
          )}

          {activeTab === 'week' && (
            <WeekGridView
              courses={state.courses}
              selectedWeek={selectedWeek}
              currentWeek={currentWeek}
              maxWeeks={state.settings.maxWeeks}
              semesterStartMonday={state.settings.semesterStartMonday}
              showNonCurrentWeek={state.settings.showNonCurrentWeek}
              showWeekend={state.settings.showWeekend}
              bellSchedule={state.settings.bellSchedule}
              islandVisible={false}
              isDarkSurface={isDarkSurface}
              isLiquidGlass={surfaceMaterial === 'liquid-glass'}
              onChangeWeek={setSelectedWeek}
              onToggleNonCurrent={() =>
                updateSettings({ showNonCurrentWeek: !state.settings.showNonCurrentWeek })
              }
              onToggleWeekend={() => {
                const nextShow = !state.settings.showWeekend;
                updateSettings({ showWeekend: nextShow });
                notify(
                  nextShow
                    ? '已展开显示周六、周日完整 7 列课表'
                    : '已隐藏周六、周日，周一至周五课表显示更宽敞',
                );
              }}
              onBoundaryNotify={notify}
              onSelectCourse={handleSelectCourse}
              onCreateAtSlot={handleCreateAtSlot}
              onEditBellSchedule={() => {
                if (splashVisible || Date.now() < splashGuardUntilRef.current) return;
                setBellModalOpen(true);
              }}
              onOpenWallpaper={() => {
                setSettingsSection('appearance');
                switchTab('settings', true);
              }}
              onOpenImport={
                dockTabs.includes('import') ? undefined : () => switchTab('import', true)
              }
              onOpenPortal={isNativeAndroidApp() ? handleOpenCoursePortal : () => switchTab('portal')}
              onLoadDemo={() => {
                loadDemoSchedule();
                notify('已载入湖北大学示例课表');
              }}
              onMoveCourse={handleMoveCourse}
            />
          )}

          {activeTab === 'portal' && (
            <QinyuanHubView
              customShortcuts={state.customShortcuts}
              onImportCourses={(parsed, replace) => {
                if (replace) replaceCourses(parsed);
                else mergeCourses(parsed);
                switchTab('week');
              }}
              onImportExams={(parsed, replace) => {
                if (replace) replaceExams(parsed);
                else mergeExams(parsed);
                switchTab('today');
              }}
              onAddCustomShortcut={addCustomShortcut}
              onRemoveCustomShortcut={removeCustomShortcut}
              onSwitchToImportTab={() => switchTab('import')}
              onNotify={notify}
            />
          )}

          {activeTab === 'import' && (
            <ImportView
              courses={state.courses}
              exams={state.exams}
              settings={state.settings}
              onReplaceCourses={(parsed) => {
                replaceCourses(parsed);
                switchTab('week');
              }}
              onMergeCourses={(parsed) => {
                mergeCourses(parsed);
                switchTab('week');
              }}
              onReplaceExams={(parsed) => {
                replaceExams(parsed);
                switchTab('today');
              }}
              onMergeExams={(parsed) => {
                mergeExams(parsed);
                switchTab('today');
              }}
              onAddExamManual={() => setModalExam({})}
              onClearAllExams={clearAllExams}
              onOpenCoursePortal={handleOpenCoursePortal}
              onOpenExamPortal={handleOpenExamPortal}
              onBack={
                !dockTabs.includes('import') || returnTabRef.current
                  ? () => {
                      const target = returnTabRef.current || 'settings';
                      returnTabRef.current = null;
                      switchTab(target, false);
                    }
                  : undefined
              }
              onLoadDemo={() => {
                loadDemoSchedule();
                notify('已载入湖北大学示例课表');
                switchTab('week');
              }}
              onClearAll={clearAllCourses}
              onExportBackup={exportFullBackupCode}
              onRestoreBackup={restoreFullBackup}
              onNotify={notify}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              courses={state.courses}
              exams={state.exams}
              settings={state.settings}
              currentWeek={currentWeek}
              activeSection={settingsSection}
              onChangeSection={setSettingsSection}
              onUpdateSettings={updateSettings}
              onOpenImport={() => switchTab('import', true)}
              onOpenStandaloneWidget={() => setStandaloneWidgetMode(true)}
              onNotify={notify}
            />
          )}
        </div>
        {activeTab !== 'week' && (
          <footer className="app-copyright-footer">
            卖余的鱼老板
          </footer>
        )}
      </main>

      <LiquidBottomDock
        dockTabs={dockTabs}
        activeTab={activeTab}
        tabConfig={TAB_CONFIG}
        onSelectTab={switchTab}
        onDockResize={setDockSize}
      />

      {modalCourse && (
        <CourseModal
          key={modalCourse.id || 'new-course'}
          initialCourse={modalCourse}
          slotSiblings={modalSiblings}
          maxWeeks={state.settings.maxWeeks}
          bellSchedule={state.settings.bellSchedule}
          onOpenBellModal={() => {
            setModalCourse(null);
            setBellModalOpen(true);
          }}
          onSave={(saved) => {
            upsertCourse(saved);
            setModalCourse(null);
            if (saved.dayOfWeek >= 6 && !state.settings.showWeekend) {
              updateSettings({ showWeekend: true });
              notify(`已保存课程「${saved.name}」，并自动展开周末列以显示该课程`);
            } else {
              notify(`已保存课程：${saved.name}`);
            }
          }}
          onDelete={(id) => {
            deleteCourse(id);
            setModalCourse(null);
            notify('已删除课程');
          }}
          onSwitchCourse={(sib) => setModalCourse(sib)}
          onClose={() => setModalCourse(null)}
        />
      )}

      {modalExam && (
        <ExamModal
          initialExam={modalExam}
          onSave={(saved) => {
            upsertExam(saved);
            setModalExam(null);
            notify(`已保存考试安排：${saved.courseName}`);
          }}
          onDelete={(id) => {
            deleteExam(id);
            setModalExam(null);
            notify('已删除考试安排');
          }}
          onClose={() => setModalExam(null)}
        />
      )}

      {bellModalOpen && (
        <div className="modal-backdrop" onClick={() => setBellModalOpen(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="card-title-row" style={{ marginBottom: 12 }}>
              <h3 className="card-title">
                <Clock size={16} color="var(--primary)" /> 作息与课时长度设置
              </h3>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setBellModalOpen(false)}
                aria-label="关闭作息与课时设置"
              >
                <X size={15} />
              </button>
            </div>
            <BellScheduleEditor
              bellPresetId={state.settings.bellPresetId}
              bellSchedule={state.settings.bellSchedule}
              defaultExpanded
              onApplySchedule={(nextSchedule, presetId = 'custom') =>
                updateSettings({
                  bellPresetId: presetId,
                  bellSchedule: nextSchedule,
                })
              }
              onNotify={notify}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
