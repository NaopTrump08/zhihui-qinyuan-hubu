import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { TabKey } from '../types/schedule';

interface TabMeta {
  label: string;
  icon: React.ReactNode;
}

interface LiquidBottomDockProps {
  dockTabs: TabKey[];
  activeTab: TabKey;
  tabConfig: Record<TabKey, TabMeta>;
  onSelectTab: (tab: TabKey) => void;
  onDockResize?: (size: { width: number; height: number }) => void;
}

const LONG_PRESS_SCRUB_MS = 160;
const HORIZONTAL_SCRUB_PX = 5;

/**
 * 3D 液态玻璃底部菜单栏：
 * - 三层同级光学结构（底栏折射轨道 + 独立水滴折射透镜 + 顶层图标栅格），避免 Backdrop Root 嵌套失效；
 * - 统一采用阻尼弹簧物理引擎驱动，依据实时速度与加速度产生体积守恒的水滴拉伸/回弹形变。
 */
export const LiquidBottomDock: React.FC<LiquidBottomDockProps> = ({
  dockTabs,
  activeTab,
  tabConfig,
  onSelectTab,
  onDockResize,
}) => {
  const navRef = useRef<HTMLElement>(null);
  const gliderRef = useRef<HTMLDivElement>(null);

  const [isScrubbing, setIsScrubbing] = useState(false);
  const isScrubbingRef = useRef(false);
  const wasScrubbingRef = useRef(false);
  const pressTimerRef = useRef<number | null>(null);
  const pressStartRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    tabIndex: number;
  } | null>(null);

  const physicsRef = useRef<{
    pos: number;
    vPos: number;
    targetPos: number;
    deform: number;
    lastTime: number;
    rafId: number | null;
    initialized: boolean;
  }>({
    pos: 0,
    vPos: 0,
    targetPos: 0,
    deform: 0,
    lastTime: 0,
    rafId: null,
    initialized: false,
  });

  const prevTabsLenRef = useRef(dockTabs.length);
  const activeDockIndex = dockTabs.indexOf(activeTab);
  const gliderIndex = activeDockIndex >= 0 ? activeDockIndex : dockTabs.indexOf('settings');
  const lastNotifiedIdxRef = useRef<number>(gliderIndex);
  lastNotifiedIdxRef.current = gliderIndex;

  const dockTabsRef = useRef(dockTabs);
  dockTabsRef.current = dockTabs;
  const onSelectTabRef = useRef(onSelectTab);
  onSelectTabRef.current = onSelectTab;

  const getDockGeometry = useCallback(() => {
    const navEl = navRef.current;
    const count = Math.max(1, dockTabsRef.current.length);
    if (!navEl) return null;
    const rect = navEl.getBoundingClientRect();
    const innerPad = 5;
    const innerWidth = Math.max(1, rect.width - innerPad * 2);
    const slotWidth = innerWidth / count;
    return { rect, innerPad, innerWidth, slotWidth, maxSlot: Math.max(0, count - 1), count };
  }, []);

  const applyGliderTransform = useCallback(
    (pos: number, vPos: number, slotWidth: number, deform: number, scrubbing: boolean) => {
      const gliderEl = gliderRef.current;
      if (!gliderEl) return;
      const base = scrubbing ? 1.08 : 1.0;
      const scaleX = base * (1 + deform);
      const scaleY = base / (1 + deform * 0.76);
      gliderEl.style.transform = `translate3d(${(pos * 100).toFixed(3)}%, 0, 0) scale3d(${scaleX.toFixed(
        3,
      )}, ${scaleY.toFixed(3)}, 1)`;
      const vxPx = vPos * slotWidth;
      const sheenShift = Math.max(-18, Math.min(18, vxPx / 55));
      gliderEl.style.setProperty('--glider-sheen-shift', `${sheenShift.toFixed(1)}px`);
    },
    [],
  );

  const ensurePhysicsLoop = useCallback(() => {
    const ph = physicsRef.current;
    if (ph.rafId !== null) return;
    ph.lastTime = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.032, Math.max(0.004, (now - ph.lastTime) / 1000));
      ph.lastTime = now;

      const scrubbing = isScrubbingRef.current;
      const k = scrubbing ? 210 : 265;
      const c = scrubbing ? 22 : 24;
      const aPos = k * (ph.targetPos - ph.pos) - c * ph.vPos;

      ph.vPos += aPos * dt;
      ph.pos += ph.vPos * dt;

      const slotW = getDockGeometry()?.slotWidth || 96;
      const vxPx = ph.vPos * slotW;
      const axPx = aPos * slotW;

      const dir = Math.abs(ph.vPos) > 0.08 ? Math.sign(ph.vPos) : Math.sign(ph.targetPos - ph.pos);
      const accelAlongVel = dir * axPx;
      const speedTerm = Math.min(0.22, Math.abs(vxPx) / 1800);
      const accelTerm = Math.max(-0.16, Math.min(0.2, accelAlongVel / 6200));
      const rawDeform = speedTerm + accelTerm;
      ph.deform += (rawDeform - ph.deform) * Math.min(1, dt * 18);

      applyGliderTransform(ph.pos, ph.vPos, slotW, ph.deform, scrubbing);

      const settled =
        !scrubbing &&
        Math.abs(ph.targetPos - ph.pos) < 0.0015 &&
        Math.abs(ph.vPos) < 0.01 &&
        Math.abs(ph.deform) < 0.003;

      if (settled) {
        ph.pos = ph.targetPos;
        ph.vPos = 0;
        ph.deform = 0;
        ph.rafId = null;
        applyGliderTransform(ph.pos, 0, slotW, 0, false);
        return;
      }

      ph.rafId = window.requestAnimationFrame(step);
    };

    ph.rafId = window.requestAnimationFrame(step);
  }, [applyGliderTransform, getDockGeometry]);

  // 清理 rAF
  useEffect(() => {
    return () => {
      if (physicsRef.current.rafId !== null) {
        window.cancelAnimationFrame(physicsRef.current.rafId);
        physicsRef.current.rafId = null;
      }
    };
  }, []);

  // 同步落位控制：菜单项数量变化时在绘制前瞬间百分比对齐，绝不越界错位；同栏数切换或排序时启动阻尼弹簧滑动
  useLayoutEffect(() => {
    if (gliderIndex < 0) return;
    const ph = physicsRef.current;
    const slotW = getDockGeometry()?.slotWidth || 96;

    if (!ph.initialized || dockTabs.length !== prevTabsLenRef.current) {
      if (ph.rafId !== null) {
        window.cancelAnimationFrame(ph.rafId);
        ph.rafId = null;
      }
      ph.initialized = true;
      prevTabsLenRef.current = dockTabs.length;
      ph.pos = gliderIndex;
      ph.targetPos = gliderIndex;
      ph.vPos = 0;
      ph.deform = 0;
      applyGliderTransform(gliderIndex, 0, slotW, 0, false);
      return;
    }

    if (!isScrubbingRef.current) {
      ph.targetPos = gliderIndex;
      ensurePhysicsLoop();
    }
  }, [gliderIndex, dockTabs.length, getDockGeometry, applyGliderTransform, ensurePhysicsLoop]);

  // 防抖监听底栏真实像素宽高用于 SVG userSpaceOnUse 光学折射贴图
  useEffect(() => {
    const el = navRef.current;
    if (!el || typeof ResizeObserver === 'undefined' || !onDockResize) return undefined;
    let timerId: number | null = null;
    let lastW = 0;
    let lastH = 0;

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.round(entry.contentRect.width);
      const h = Math.round(entry.contentRect.height);
      if (w <= 40 || h <= 20) return;
      if (w === lastW && h === lastH) return;
      lastW = w;
      lastH = h;
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        timerId = null;
        onDockResize({ width: w, height: h });
      }, 60);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [onDockResize]);

  const clearPendingTimer = useCallback(() => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  }, []);

  const updateScrubPosition = useCallback(
    (clientX: number) => {
      const geo = getDockGeometry();
      const tabs = dockTabsRef.current;
      if (!geo || tabs.length === 0) return;

      const rawSlotPos = (clientX - geo.rect.left - geo.innerPad - geo.slotWidth / 2) / geo.slotWidth;
      let targetPos = rawSlotPos;
      if (rawSlotPos < 0) {
        targetPos = rawSlotPos * 0.22;
      } else if (rawSlotPos > geo.maxSlot) {
        targetPos = geo.maxSlot + (rawSlotPos - geo.maxSlot) * 0.22;
      }

      physicsRef.current.targetPos = targetPos;
      ensurePhysicsLoop();

      const clampedSlotPos = Math.max(0, Math.min(geo.maxSlot, rawSlotPos));
      const targetIdx = Math.max(0, Math.min(tabs.length - 1, Math.round(clampedSlotPos)));

      if (targetIdx !== lastNotifiedIdxRef.current) {
        lastNotifiedIdxRef.current = targetIdx;
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
          navigator.vibrate(8);
        }
        onSelectTabRef.current(tabs[targetIdx]);
      }
    },
    [ensurePhysicsLoop, getDockGeometry],
  );

  const enterScrubbing = useCallback(
    (clientX: number) => {
      clearPendingTimer();
      isScrubbingRef.current = true;
      setIsScrubbing(true);
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(14);
      }
      updateScrubPosition(clientX);
    },
    [clearPendingTimer, updateScrubPosition],
  );

  const handleDockPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    clearPendingTimer();
    const startX = e.clientX;
    const startY = e.clientY;
    pressStartRef.current = {
      pointerId: e.pointerId,
      startX,
      startY,
      tabIndex: Math.max(0, lastNotifiedIdxRef.current),
    };

    pressTimerRef.current = window.setTimeout(() => {
      if (pressStartRef.current && pressStartRef.current.pointerId === e.pointerId) {
        enterScrubbing(startX);
      }
    }, LONG_PRESS_SCRUB_MS);
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (isScrubbingRef.current) {
        updateScrubPosition(e.clientX);
        return;
      }
      const pending = pressStartRef.current;
      if (!pending || e.pointerId !== pending.pointerId) return;

      const dx = Math.abs(e.clientX - pending.startX);
      const dy = Math.abs(e.clientY - pending.startY);
      if (dx >= HORIZONTAL_SCRUB_PX && dx >= dy) {
        enterScrubbing(e.clientX);
      } else if (dy > 14 && dx < dy) {
        clearPendingTimer();
        pressStartRef.current = null;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (isScrubbingRef.current) {
        e.preventDefault();
      }
    };

    const onUp = () => {
      clearPendingTimer();
      pressStartRef.current = null;
      if (isScrubbingRef.current) {
        isScrubbingRef.current = false;
        wasScrubbingRef.current = true;
        window.setTimeout(() => {
          wasScrubbingRef.current = false;
        }, 120);
        setIsScrubbing(false);
        physicsRef.current.targetPos = Math.max(0, lastNotifiedIdxRef.current);
        ensurePhysicsLoop();
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('touchmove', onTouchMove);
    };
  }, [clearPendingTimer, ensurePhysicsLoop, enterScrubbing, updateScrubPosition]);

  return (
    <div
      className="bottom-nav-wrap"
      style={{ '--tab-count': dockTabs.length } as React.CSSProperties}
    >
      <div className="bottom-nav-track" aria-hidden="true" />
      {gliderIndex >= 0 && (
        <div
          ref={gliderRef}
          aria-hidden="true"
          className={`nav-glider ${isScrubbing ? 'scrubbing' : ''}`}
          style={{
            width: `calc((100% - 10px) / ${dockTabs.length})`,
          }}
        />
      )}
      <nav
        ref={navRef}
        className={`bottom-nav ${isScrubbing ? 'is-scrubbing' : ''}`}
        aria-label="主导航"
        style={{ gridTemplateColumns: `repeat(${dockTabs.length}, 1fr)` }}
        onPointerDown={handleDockPointerDown}
        onContextMenu={(e) => e.preventDefault()}
      >
        {dockTabs.map((key) => {
          const meta = tabConfig[key];
          const isActive = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              className={`nav-item ${isActive ? 'active' : ''}`}
              onClick={() => {
                if (wasScrubbingRef.current) return;
                onSelectTab(key);
              }}
            >
              {meta.icon}
              <span>{meta.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
