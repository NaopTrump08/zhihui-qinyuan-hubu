import { useCallback, useEffect, useState } from 'react';
import {
  BELL_SCHEDULE_PRESETS,
  DEFAULT_SETTINGS,
  DEMO_HUBU_COURSES,
} from '../constants/hubuPresets';
import type {
  AppSettings,
  BellPeriod,
  CourseItem,
  PortalShortcut,
  ScheduleStoreState,
  TabKey,
} from '../types/schedule';

const VALID_TABS: TabKey[] = ['today', 'week', 'portal', 'import', 'settings'];

function normalizeDockTabs(tabs: unknown): TabKey[] {
  if (!Array.isArray(tabs)) return DEFAULT_SETTINGS.dockTabs;
  const filtered = tabs.filter((t): t is TabKey => VALID_TABS.includes(t as TabKey));
  if (!filtered.includes('settings')) filtered.push('settings');
  if (filtered.length < 2) return DEFAULT_SETTINGS.dockTabs;
  return Array.from(new Set(filtered));
}

const STORAGE_KEY = 'hubu_qinyuan_schedule_v1';

const INITIAL_STATE: ScheduleStoreState = {
  courses: [],
  settings: DEFAULT_SETTINGS,
  customShortcuts: [],
  initialized: false,
};

function loadInitialState(): ScheduleStoreState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_STATE;
    const parsed = JSON.parse(raw) as Partial<ScheduleStoreState>;
    return {
      courses: Array.isArray(parsed.courses) ? parsed.courses : [],
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings || {}),
        bellSchedule:
          Array.isArray(parsed.settings?.bellSchedule) &&
          parsed.settings.bellSchedule.length === 12
            ? parsed.settings.bellSchedule
            : BELL_SCHEDULE_PRESETS[0].periods,
        dockTabs: normalizeDockTabs(parsed.settings?.dockTabs),
        islandReminder: {
          ...DEFAULT_SETTINGS.islandReminder,
          ...(parsed.settings?.islandReminder || {}),
        },
        widget: {
          ...DEFAULT_SETTINGS.widget,
          ...(parsed.settings?.widget || {}),
        },
        wallpaperPresetId: parsed.settings?.wallpaperPresetId || DEFAULT_SETTINGS.wallpaperPresetId,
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
  } catch {
    return INITIAL_STATE;
  }
}

export function useScheduleStore() {
  const [state, setState] = useState<ScheduleStoreState>(loadInitialState);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      console.warn('保存本地课表数据失败（可能壁纸图片过大）：', err);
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
      courses,
      initialized: true,
      lastImportedAt: new Date().toISOString(),
    }));
  }, []);

  const mergeCourses = useCallback((incoming: CourseItem[]) => {
    setState((prev) => {
      const existingKeys = new Set(
        prev.courses.map((c) => `${c.name}|${c.dayOfWeek}|${c.startSection}|${c.endSection}`),
      );
      const added = incoming.filter(
        (c) => !existingKeys.has(`${c.name}|${c.dayOfWeek}|${c.startSection}|${c.endSection}`),
      );
      return {
        ...prev,
        courses: [...prev.courses, ...added],
        initialized: true,
        lastImportedAt: new Date().toISOString(),
      };
    });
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

  return {
    state,
    loadDemoSchedule,
    replaceCourses,
    mergeCourses,
    upsertCourse,
    deleteCourse,
    clearAllCourses,
    updateSettings,
    updateBellPeriod,
    addCustomShortcut,
    removeCustomShortcut,
    dismissOnboarding,
  };
}
