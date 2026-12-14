import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  DEMO_HUBU_COURSES,
} from '../constants/hubuPresets';
import type {
  AppSettings,
  BellPeriod,
  CourseItem,
  ExamItem,
  IslandDisplayMode,
  PortalShortcut,
  ScheduleStoreState,
  SurfaceMaterial,
  TabKey,
} from '../types/schedule';
import { deduplicateAndSortExams } from '../utils/examParser';
import { APP_VERSION } from '../utils/appUpdater';

export function normalizeSurfaceMaterial(mat?: string): SurfaceMaterial {
  return mat === 'acrylic' ? 'acrylic' : 'liquid-glass';
}

export function normalizeIslandMode(mode?: string): IslandDisplayMode {
  if (mode === 'wakeup-classic') {
    return 'wakeup-classic';
  }
  return 'system-hybrid';
}
import { resolveStoredBellSchedule } from '../utils/bellScheduleMigrate';
import { deduplicateAndMergeCourses } from '../utils/timetableParser';

const VALID_TABS: TabKey[] = ['today', 'week', 'portal', 'import', 'settings'];

function normalizeDockTabs(tabs: unknown): TabKey[] {
  if (!Array.isArray(tabs)) return DEFAULT_SETTINGS.dockTabs;
  const filtered = tabs.filter((t): t is TabKey => VALID_TABS.includes(t as TabKey));
  if (!filtered.includes('settings')) filtered.push('settings');
  if (filtered.length < 2) return DEFAULT_SETTINGS.dockTabs;
  return Array.from(new Set(filtered));
}

const STORAGE_KEY = 'hubu_qinyuan_schedule_v1';
const STORAGE_APP_BG_KEY = 'hubu_qinyuan_bg_image_v1';
const STORAGE_WIDGET_BG_KEY = 'hubu_qinyuan_widget_bg_v1';
const BACKUP_PREFIX = 'QINYUAN_BACKUP_V1:';

const INITIAL_STATE: ScheduleStoreState = {
  courses: [],
  exams: [],
  settings: DEFAULT_SETTINGS,
  customShortcuts: [],
  initialized: false,
};

export function normalizeScheduleState(
  parsed: Partial<ScheduleStoreState>,
  fallbackBg?: { appBg?: string; widgetBg?: string },
): ScheduleStoreState {
  const resolvedBells = resolveStoredBellSchedule(
    parsed.settings?.bellPresetId,
    parsed.settings?.bellSchedule,
  );
  return {
    courses: deduplicateAndMergeCourses(Array.isArray(parsed.courses) ? parsed.courses : []),
    exams: deduplicateAndSortExams(Array.isArray(parsed.exams) ? parsed.exams : []),
    settings: {
      ...DEFAULT_SETTINGS,
      ...(parsed.settings || {}),
      surfaceMaterial: normalizeSurfaceMaterial(parsed.settings?.surfaceMaterial),
      showDailyQuoteSplash:
        typeof parsed.settings?.showDailyQuoteSplash === 'boolean'
          ? parsed.settings.showDailyQuoteSplash
          : true,
      dailyQuoteDurationSec:
        parsed.settings?.dailyQuoteDurationSec === 2 ||
        parsed.settings?.dailyQuoteDurationSec === 3.2 ||
        parsed.settings?.dailyQuoteDurationSec === 4.5
          ? parsed.settings.dailyQuoteDurationSec
          : 3.2,
      bellPresetId: resolvedBells.bellPresetId,
      bellSchedule: resolvedBells.bellSchedule,
      dockTabs: normalizeDockTabs(parsed.settings?.dockTabs),
      islandReminder: {
        ...DEFAULT_SETTINGS.islandReminder,
        ...(parsed.settings?.islandReminder || {}),
        // v1.5.4+: 彻底停用全天/隔夜常驻倒计时，仅严格按手动设置的课前分钟数提醒
        alwaysShowTodayBar: false,
        islandMode: normalizeIslandMode(parsed.settings?.islandReminder?.islandMode),
      },
      widget: {
        ...DEFAULT_SETTINGS.widget,
        ...(parsed.settings?.widget || {}),
        customBgImage: parsed.settings?.widget?.customBgImage ?? fallbackBg?.widgetBg,
        customBgPosX:
          typeof parsed.settings?.widget?.customBgPosX === 'number'
            ? Math.max(0, Math.min(100, parsed.settings.widget.customBgPosX))
            : 50,
        customBgPosY:
          typeof parsed.settings?.widget?.customBgPosY === 'number'
            ? Math.max(0, Math.min(100, parsed.settings.widget.customBgPosY))
            : 50,
        customBgZoom:
          typeof parsed.settings?.widget?.customBgZoom === 'number'
            ? Math.max(1, Math.min(2.5, parsed.settings.widget.customBgZoom))
            : 1,
        syncStyleToDesktop:
          typeof parsed.settings?.widget?.syncStyleToDesktop === 'boolean'
            ? parsed.settings.widget.syncStyleToDesktop
            : false,
      },
      backgroundImage: parsed.settings?.backgroundImage ?? fallbackBg?.appBg,
      wallpaperPresetId:
        parsed.settings?.wallpaperPresetId || DEFAULT_SETTINGS.wallpaperPresetId,
      hideLatticeOnWallpaper:
        typeof parsed.settings?.hideLatticeOnWallpaper === 'boolean'
          ? parsed.settings.hideLatticeOnWallpaper
          : DEFAULT_SETTINGS.hideLatticeOnWallpaper,
    },
    customShortcuts: Array.isArray(parsed.customShortcuts)
      ? parsed.customShortcuts
      : [],
    lastImportedAt: parsed.lastImportedAt,
    initialized: Boolean(parsed.initialized),
  };
}

export function buildFullBackupPayload(state: ScheduleStoreState): string {
  const payload = {
    app: 'zhihui-qinyuan',
    version: APP_VERSION.replace(/^v/i, ''),
    exportedAt: new Date().toISOString(),
    courses: state.courses,
    exams: state.exams || [],
    settings: {
      ...state.settings,
      backgroundImage: undefined,
      widget: {
        ...state.settings.widget,
        customBgImage: undefined,
      },
    },
    customShortcuts: state.customShortcuts,
  };
  return JSON.stringify(payload);
}

export function parseFullBackupPayload(
  rawText: string,
): Partial<ScheduleStoreState> | null {
  let trimmed = rawText.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith(BACKUP_PREFIX)) {
    try {
      const b64 = trimmed.slice(BACKUP_PREFIX.length);
      const binStr = atob(b64);
      const bytes = Uint8Array.from(binStr, (ch) => ch.charCodeAt(0));
      trimmed = new TextDecoder().decode(bytes);
    } catch {
      return null;
    }
  }

  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(trimmed) as {
      app?: string;
      courses?: unknown;
      exams?: unknown;
      settings?: AppSettings;
      customShortcuts?: PortalShortcut[];
    };
    if (!Array.isArray(parsed.courses) && parsed.app !== 'zhihui-qinyuan') {
      return null;
    }
    if (!Array.isArray(parsed.courses)) return null;
    return {
      courses: parsed.courses as CourseItem[],
      exams: Array.isArray(parsed.exams) ? (parsed.exams as ExamItem[]) : [],
      settings: parsed.settings,
      customShortcuts: parsed.customShortcuts,
      initialized: true,
      lastImportedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

function persistStateSafely(state: ScheduleStoreState): { ok: boolean; warning?: string } {
  const appBg = state.settings.backgroundImage;
  const widgetBg = state.settings.widget.customBgImage;

  // 核心数据与高体积 base64 壁纸分离存储，确保壁纸超限绝不导致课程与考试静默丢数据
  const slimState: ScheduleStoreState = {
    ...state,
    settings: {
      ...state.settings,
      backgroundImage: undefined,
      widget: {
        ...state.settings.widget,
        customBgImage: undefined,
      },
    },
  };

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(slimState));
  } catch (err) {
    console.warn('核心课表写入失败，尝试清理壁纸缓存后重试：', err);
    try {
      localStorage.removeItem(STORAGE_APP_BG_KEY);
      localStorage.removeItem(STORAGE_WIDGET_BG_KEY);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(slimState));
      return {
        ok: true,
        warning: '本地存储空间不足，已优先保存课程与考试数据并清理旧壁纸缓存',
      };
    } catch {
      return {
        ok: false,
        warning: '本地存储空间已满，请先在设置中导出备份并清理自定义壁纸',
      };
    }
  }

  let bgWarning: string | undefined;
  try {
    if (appBg) {
      localStorage.setItem(STORAGE_APP_BG_KEY, appBg);
    } else {
      localStorage.removeItem(STORAGE_APP_BG_KEY);
    }
  } catch {
    bgWarning = '课表自定义壁纸体积过大超出存储配额，已优先保住课表数据，建议换用较小图片';
  }

  try {
    if (widgetBg) {
      localStorage.setItem(STORAGE_WIDGET_BG_KEY, widgetBg);
    } else {
      localStorage.removeItem(STORAGE_WIDGET_BG_KEY);
    }
  } catch {
    bgWarning = '小组件自定义壁纸体积过大超出存储配额，已优先保住课表数据，建议换用较小图片';
  }

  return { ok: true, warning: bgWarning };
}

function loadInitialState(): ScheduleStoreState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_STATE;
    const parsed = JSON.parse(raw) as Partial<ScheduleStoreState>;
    const storedAppBg = localStorage.getItem(STORAGE_APP_BG_KEY) || undefined;
    const storedWidgetBg = localStorage.getItem(STORAGE_WIDGET_BG_KEY) || undefined;
    return normalizeScheduleState(parsed, {
      appBg: storedAppBg,
      widgetBg: storedWidgetBg,
    });
  } catch {
    return INITIAL_STATE;
  }
}

export function useScheduleStore() {
  const [state, setState] = useState<ScheduleStoreState>(loadInitialState);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);

  useEffect(() => {
    const res = persistStateSafely(state);
    if (res.warning) {
      setStorageWarning(res.warning);
    }
  }, [state]);

  const loadDemoSchedule = useCallback(() => {
    setState((prev) => ({
      ...prev,
      courses: DEMO_HUBU_COURSES,
      initialized: true,
      lastImportedAt: new Date().toISOString(),
    }));
  }, []);

  const replaceCourses = useCallback((courses: CourseItem[]) => {
    setState((prev) => ({
      ...prev,
      courses: deduplicateAndMergeCourses(courses),
      initialized: true,
      lastImportedAt: new Date().toISOString(),
    }));
  }, []);

  const mergeCourses = useCallback((incoming: CourseItem[]) => {
    setState((prev) => ({
      ...prev,
      courses: deduplicateAndMergeCourses([...prev.courses, ...incoming]),
      initialized: true,
      lastImportedAt: new Date().toISOString(),
    }));
  }, []);

  const upsertCourse = useCallback((course: CourseItem) => {
    setState((prev) => {
      const idx = prev.courses.findIndex((c) => c.id === course.id);
      const nextCourses =
        idx >= 0
          ? prev.courses.map((c) => (c.id === course.id ? course : c))
          : [...prev.courses, course];
      return {
        ...prev,
        courses: nextCourses,
        initialized: true,
      };
    });
  }, []);

  const deleteCourse = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      courses: prev.courses.filter((c) => c.id !== id),
    }));
  }, []);

  const clearAllCourses = useCallback(() => {
    setState((prev) => ({
      ...prev,
      courses: [],
      initialized: true,
    }));
  }, []);

  const replaceExams = useCallback((exams: ExamItem[]) => {
    setState((prev) => ({
      ...prev,
      exams: deduplicateAndSortExams(exams),
      initialized: true,
    }));
  }, []);

  const mergeExams = useCallback((exams: ExamItem[]) => {
    setState((prev) => ({
      ...prev,
      exams: deduplicateAndSortExams([...(prev.exams || []), ...exams]),
      initialized: true,
    }));
  }, []);

  const upsertExam = useCallback((exam: ExamItem) => {
    setState((prev) => {
      const list = prev.exams || [];
      const idx = list.findIndex((x) => x.id === exam.id);
      const next = idx >= 0 ? list.map((x) => (x.id === exam.id ? exam : x)) : [...list, exam];
      return {
        ...prev,
        exams: deduplicateAndSortExams(next),
        initialized: true,
      };
    });
  }, []);

  const deleteExam = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      exams: (prev.exams || []).filter((x) => x.id !== id),
    }));
  }, []);

  const clearAllExams = useCallback(() => {
    setState((prev) => ({
      ...prev,
      exams: [],
    }));
  }, []);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        ...patch,
      },
    }));
  }, []);

  const updateBellPeriod = useCallback((section: number, startTime: string, endTime: string) => {
    setState((prev) => {
      const nextBells: BellPeriod[] = prev.settings.bellSchedule.map((p) =>
        p.section === section ? { ...p, startTime, endTime } : p,
      );
      return {
        ...prev,
        settings: {
          ...prev.settings,
          bellPresetId: 'custom',
          bellSchedule: nextBells,
        },
      };
    });
  }, []);

  const addCustomShortcut = useCallback((shortcut: Omit<PortalShortcut, 'id' | 'category'>) => {
    setState((prev) => ({
      ...prev,
      customShortcuts: [
        ...prev.customShortcuts,
        {
          ...shortcut,
          id: `custom-${Date.now().toString(36)}`,
          category: 'custom',
        },
      ],
    }));
  }, []);

  const removeCustomShortcut = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      customShortcuts: prev.customShortcuts.filter((s) => s.id !== id),
    }));
  }, []);

  const dismissOnboarding = useCallback(() => {
    setState((prev) => ({ ...prev, initialized: true }));
  }, []);

  const exportFullBackupCode = useCallback(() => buildFullBackupPayload(state), [state]);

  const restoreFullBackup = useCallback(
    (rawText: string): { ok: boolean; count: number; message: string } => {
      const parsed = parseFullBackupPayload(rawText);
      if (!parsed) {
        return {
          ok: false,
          count: 0,
          message: '未识别到有效的智慧琴园全量备份数据，请确认复制完整。',
        };
      }
      const count = parsed.courses?.length ?? 0;
      setState((prev) => {
        const next = normalizeScheduleState(parsed, {
          appBg: prev.settings.backgroundImage,
          widgetBg: prev.settings.widget.customBgImage,
        });
        persistStateSafely(next);
        return next;
      });
      return {
        ok: true,
        count,
        message: `已成功恢复 ${count} 门课程及个人设置与作息配置！`,
      };
    },
    [],
  );

  return {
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
    updateBellPeriod,
    addCustomShortcut,
    removeCustomShortcut,
    dismissOnboarding,
    exportFullBackupCode,
    restoreFullBackup,
    storageWarning,
    clearStorageWarning: useCallback(() => setStorageWarning(null), []),
  };
}
