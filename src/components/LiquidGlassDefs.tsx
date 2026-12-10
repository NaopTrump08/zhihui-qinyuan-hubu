import React, { useMemo } from 'react';

const GLASS_IOR = 1.52;

function sdRoundedBox(
  px: number,
  py: number,
  halfW: number,
  halfH: number,
  r: number,
): number {
  const qx = Math.abs(px) - (halfW - r);
  const qy = Math.abs(py) - (halfH - r);
  const outX = Math.max(qx, 0);
  const outY = Math.max(qy, 0);
  return Math.hypot(outX, outY) + Math.min(Math.max(qx, qy), 0) - r;
}

/**
 * 生成具有真实「双区段平滑光学剖面」的法线位移贴图：
 * - 内区段：平滑凸面透镜汇聚折射（沿法线向中心聚焦放大）；
 * - 最外缘 lipPx 唇边：平滑过渡的弯月面反折高光弧，防止多彩背景下边缘产生生硬像素接缝。
 */
function buildMeniscusLensMap(
  width: number,
  height: number,
  radius: number,
  bezelPx: number,
  lipPx = 2.5,
  domeWeight = 1.0,
): string {
  if (typeof document === 'undefined' || width <= 0 || height <= 0) return '';
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const img = ctx.createImageData(width, height);
  const data = img.data;
  const halfW = width / 2;
  const halfH = height / 2;
  const r = Math.min(radius, halfW, halfH);
  const eps = 0.75;
  const maxDeflect = Math.sin(Math.PI / 2 - Math.asin(1 / GLASS_IOR));

  for (let y = 0; y < height; y += 1) {
    const py = y + 0.5 - halfH;
    for (let x = 0; x < width; x += 1) {
      const px = x + 0.5 - halfW;
      const sd = sdRoundedBox(px, py, halfW, halfH, r);
      const distFromEdge = Math.max(0, -sd);

      let rVal = 128;
      let gVal = 128;

      if (distFromEdge < bezelPx) {
        const nxRaw =
          sdRoundedBox(px + eps, py, halfW, halfH, r) -
          sdRoundedBox(px - eps, py, halfW, halfH, r);
        const nyRaw =
          sdRoundedBox(px, py + eps, halfW, halfH, r) -
          sdRoundedBox(px, py - eps, halfW, halfH, r);
        const nLen = Math.hypot(nxRaw, nyRaw) || 1;
        const nx = nxRaw / nLen;
        const ny = nyRaw / nLen;

        const lipU = Math.max(0, Math.min(1, 1 - distFromEdge / Math.max(1, lipPx)));
        const lipStrength = -Math.sin(lipU * Math.PI * 0.5) * 0.88;

        const u = Math.max(
          0,
          Math.min(1, 1 - (distFromEdge - lipPx) / Math.max(1, bezelPx - lipPx)),
        );
        const sinTheta1 = Math.min(0.985, Math.pow(u, 1.25));
        const theta1 = Math.asin(sinTheta1);
        const theta2 = Math.asin(sinTheta1 / GLASS_IOR);
        const domeStrength = Math.min(1, (Math.sin(theta1 - theta2) / maxDeflect) * domeWeight);

        // 在 [lipPx - 1, lipPx + 1.5] 区间进行平滑 Hermite 混合，消除复杂背景下的像素撕裂接缝
        const blendT = Math.max(0, Math.min(1, (distFromEdge - (lipPx - 1)) / 2.5));
        const smoothBlend = blendT * blendT * (3 - 2 * blendT);
        const signedStrength = lipStrength * (1 - smoothBlend) + domeStrength * smoothBlend;

        rVal = Math.round(128 + nx * signedStrength * 127);
        gVal = Math.round(128 + ny * signedStrength * 127);
      }

      const idx = (y * width + x) * 4;
      data[idx] = Math.max(0, Math.min(255, rVal));
      data[idx + 1] = Math.max(0, Math.min(255, gVal));
      data[idx + 2] = 200;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

function buildDropletLensMap(width = 160, height = 96): string {
  return buildMeniscusLensMap(width, height, Math.round(height * 0.48), Math.round(height * 0.44), 3, 1.08);
}

const DOCK_MAP_CACHE = new Map<string, string>();
let CACHED_DROPLET_MAP: string | null = null;
let CACHED_TOOLBAR_MAP: string | null = null;
let CACHED_CARD_MAP: string | null = null;
let CACHED_DRAG_MAP: string | null = null;

function getCachedDockMap(width: number, height: number): string {
  const key = `${width}x${height}`;
  const hit = DOCK_MAP_CACHE.get(key);
  if (hit) return hit;
  const built = buildMeniscusLensMap(width, height, Math.round(height / 2), 20, 2.5);
  if (built) {
    if (DOCK_MAP_CACHE.size > 16) DOCK_MAP_CACHE.clear();
    DOCK_MAP_CACHE.set(key, built);
  }
  return built;
}

interface LiquidGlassDefsProps {
  dockWidth?: number;
  dockHeight?: number;
}

/**
 * 3D 光学折射滤镜集合（带微光学预平滑与贴图缓存，切换底栏数量零卡顿）：
 * - #lg-dock-refract：专用于底部悬浮胶囊坞（实时像素尺寸 userSpaceOnUse + 溢出采样）
 * - #lg-droplet-refract：专用于底部滑动液态水滴透镜（全向凸面水滴折射 + 色散）
 * - #lg-toolbar-refract：专用于吸顶工具栏
 * - #lg-drag-refract：专用于纵向课程拖拽浮层（objectBoundingBox 1×1 自适应）
 */
export const LiquidGlassDefs: React.FC<LiquidGlassDefsProps> = ({
  dockWidth = 480,
  dockHeight = 60,
}) => {
  const safeW = Math.max(180, Math.round(dockWidth));
  const safeH = Math.max(48, Math.round(dockHeight));

  const staticMaps = useMemo(() => {
    if (CACHED_DROPLET_MAP === null) CACHED_DROPLET_MAP = buildDropletLensMap(160, 96);
    if (CACHED_TOOLBAR_MAP === null) CACHED_TOOLBAR_MAP = buildMeniscusLensMap(512, 92, 22, 20, 2);
    if (CACHED_CARD_MAP === null) CACHED_CARD_MAP = buildMeniscusLensMap(384, 240, 22, 18, 2.5, 0.85);
    if (CACHED_DRAG_MAP === null) CACHED_DRAG_MAP = buildMeniscusLensMap(140, 220, 14, 15, 2);
    return {
      dropletMap: CACHED_DROPLET_MAP,
      toolbarMap: CACHED_TOOLBAR_MAP,
      cardMap: CACHED_CARD_MAP,
      dragCardMap: CACHED_DRAG_MAP,
    };
  }, []);

  const dockMap = useMemo(() => getCachedDockMap(safeW, safeH), [safeW, safeH]);
  const { dropletMap, toolbarMap, cardMap, dragCardMap } = staticMaps;

  if (!dockMap || !dropletMap || !toolbarMap || !cardMap || !dragCardMap) return null;

  return (
    <svg
      aria-hidden="true"
      width={safeW}
      height={safeH}
      style={{
        position: 'fixed',
        top: '-9999px',
        left: '-9999px',
        width: safeW,
        height: safeH,
        opacity: 0,
        pointerEvents: 'none',
      }}
    >
      <defs>
        <filter
          id="lg-dock-refract"
          x="-8%"
          y="-40%"
          width="116%"
          height="180%"
          filterUnits="objectBoundingBox"
          primitiveUnits="userSpaceOnUse"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur in="SourceGraphic" stdDeviation="1.35" edgeMode="duplicate" result="smoothSrc" />
          <feImage
            href={dockMap}
            x="0"
            y="0"
            width={safeW}
            height={safeH}
            preserveAspectRatio="none"
            result="lensMap"
          />
          <feDisplacementMap
            in="smoothSrc"
            in2="lensMap"
            scale="32"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispMain"
          />
          <feColorMatrix
            in="dispMain"
            type="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"
            result="onlyRG"
          />
          <feDisplacementMap
            in="smoothSrc"
            in2="lensMap"
            scale="23"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dispBlue"
          />
          <feColorMatrix
            in="dispBlue"
            type="matrix"
            values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
            result="onlyB"
          />
          <feComposite in="onlyRG" in2="onlyB" operator="arithmetic" k2="1" k3="1" result="refractRgb" />
          <feColorMatrix in="refractRgb" type="saturate" values="1.16" />
        </filter>

        <filter
          id="lg-droplet-refract"
          x="-12%"
          y="-22%"
          width="124%"
          height="144%"
          filterUnits="objectBoundingBox"
          primitiveUnits="objectBoundingBox"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur
            in="SourceGraphic"
            stdDeviation="0.012 0.024"
            edgeMode="duplicate"
            result="smoothDrop"
          />
          <feImage
            href={dropletMap}
            x="0"
            y="0"
            width="1"
            height="1"
            preserveAspectRatio="none"
            result="dropMap"
          />
          <feDisplacementMap
            in="smoothDrop"
            in2="dropMap"
            scale="0.18"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dropRG"
          />
          <feColorMatrix
            in="dropRG"
            type="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"
            result="dropOnlyRG"
          />
          <feDisplacementMap
            in="smoothDrop"
            in2="dropMap"
            scale="0.12"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dropB"
          />
          <feColorMatrix
            in="dropB"
            type="matrix"
            values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
            result="dropOnlyB"
          />
          <feComposite in="dropOnlyRG" in2="dropOnlyB" operator="arithmetic" k2="1" k3="1" result="dropCombined" />
          <feColorMatrix in="dropCombined" type="saturate" values="1.22" />
        </filter>

        <filter
          id="lg-toolbar-refract"
          x="0%"
          y="-15%"
          width="100%"
          height="130%"
          filterUnits="objectBoundingBox"
          primitiveUnits="objectBoundingBox"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur
            in="SourceGraphic"
            stdDeviation="0.003 0.016"
            edgeMode="duplicate"
            result="smoothToolbar"
          />
          <feImage
            href={toolbarMap}
            x="0"
            y="0"
            width="1"
            height="1"
            preserveAspectRatio="none"
            result="toolbarMap"
          />
          <feDisplacementMap
            in="smoothToolbar"
            in2="toolbarMap"
            scale="0.085"
            xChannelSelector="R"
            yChannelSelector="G"
            result="toolbarDisp"
          />
          <feColorMatrix in="toolbarDisp" type="saturate" values="1.15" />
        </filter>

        <filter
          id="lg-card-refract"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          filterUnits="objectBoundingBox"
          primitiveUnits="objectBoundingBox"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur
            in="SourceGraphic"
            stdDeviation="0.0025 0.005"
            edgeMode="duplicate"
            result="smoothCard"
          />
          <feImage
            href={cardMap}
            x="0"
            y="0"
            width="1"
            height="1"
            preserveAspectRatio="none"
            result="cardLensMap"
          />
          <feDisplacementMap
            in="smoothCard"
            in2="cardLensMap"
            scale="0.055"
            xChannelSelector="R"
            yChannelSelector="G"
            result="cardDisp"
          />
          <feColorMatrix in="cardDisp" type="saturate" values="1.16" />
        </filter>

        <filter
          id="lg-drag-refract"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          filterUnits="objectBoundingBox"
          primitiveUnits="objectBoundingBox"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur
            in="SourceGraphic"
            stdDeviation="0.014 0.009"
            edgeMode="duplicate"
            result="smoothDrag"
          />
          <feImage
            href={dragCardMap}
            x="0"
            y="0"
            width="1"
            height="1"
            preserveAspectRatio="none"
            result="dragMap"
          />
          <feDisplacementMap
            in="smoothDrag"
            in2="dragMap"
            scale="0.105"
            xChannelSelector="R"
            yChannelSelector="G"
            result="dragDisp"
          />
          <feColorMatrix in="dragDisp" type="saturate" values="1.18" />
        </filter>
      </defs>
    </svg>
  );
};
