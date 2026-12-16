export const APP_VERSION = 'v1.6.8';
export const APP_VERSION_CODE = 36;

export const LATEST_META_URL = 'https://naoptrump08.github.io/zhihui-qinyuan-hubu/latest.json';
const RAW_LATEST_META_URL =
  'https://raw.githubusercontent.com/NaopTrump08/zhihui-qinyuan-hubu/gh-pages/latest.json';
export const JSDELIVR_LATEST_META_URL =
  'https://cdn.jsdelivr.net/gh/NaopTrump08/zhihui-qinyuan-hubu@gh-pages/latest.json';
export const DIRECT_LATEST_APK_URL =
  'https://github.com/NaopTrump08/zhihui-qinyuan-hubu/releases/latest/download/zhihui-qinyuan-latest.apk';
export const GITHUB_RELEASES_API_URL =
  'https://api.github.com/repos/NaopTrump08/zhihui-qinyuan-hubu/releases/latest';

export const DOMESTIC_GITHUB_PROXIES = [
  'https://edgeone.gh-proxy.com/',
  'https://ghfast.top/',
  'https://gh-proxy.com/',
  'https://hk.gh-proxy.com/',
] as const;

export const EDGEONE_LATEST_APK_URL = `${DOMESTIC_GITHUB_PROXIES[0]}${DIRECT_LATEST_APK_URL}`;

const IGNORED_UPDATE_VERSION_KEY = 'qinyuan_ignored_update_version';

export interface RemoteReleaseInfo {
  version: string;
  versionCode?: number;
  apkName: string;
  apkUrl: string;
  mirrorUrls: string[];
  releaseUrl?: string;
  notes?: string;
}

/**
 * 为 GitHub Release APK 构造国内优先的多线路下载列表（免梯子直连 + 自动故障切换）：
 * 国内加速线路 1 (ghfast.top) → 国内加速线路 2 (gh-proxy.com) → GitHub 官方直链
 */
export function buildApkMirrorUrls(directApkUrl: string): string[] {
  const clean = (directApkUrl || DIRECT_LATEST_APK_URL).trim();
  const list: string[] = [];
  const pushUnique = (u: string) => {
    if (u && !list.includes(u)) list.push(u);
  };

  if (clean.startsWith('https://github.com/')) {
    for (const prefix of DOMESTIC_GITHUB_PROXIES) {
      pushUnique(`${prefix}${clean}`);
    }
    pushUnique(clean);
  } else {
    pushUnique(clean);
  }

  if (clean !== DIRECT_LATEST_APK_URL) {
    for (const prefix of DOMESTIC_GITHUB_PROXIES) {
      pushUnique(`${prefix}${DIRECT_LATEST_APK_URL}`);
    }
    pushUnique(DIRECT_LATEST_APK_URL);
  }
  return list;
}

export function compareVersions(a: string, b: string): number {
  const parse = (raw: string) =>
    raw
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function isRemoteReleaseNewer(remote: { version?: string; versionCode?: number }): boolean {
  if (typeof remote.versionCode === 'number' && remote.versionCode > 0) {
    if (remote.versionCode > APP_VERSION_CODE) return true;
    if (remote.versionCode < APP_VERSION_CODE) return false;
  }
  if (remote.version) {
    return compareVersions(remote.version, APP_VERSION) > 0;
  }
  return false;
}

export function getIgnoredUpdateVersion(): string {
  try {
    return localStorage.getItem(IGNORED_UPDATE_VERSION_KEY) || '';
  } catch {
    return '';
  }
}

export function setIgnoredUpdateVersion(version: string): void {
  try {
    if (version) {
      localStorage.setItem(IGNORED_UPDATE_VERSION_KEY, version.trim());
    }
  } catch {
    // ignore storage errors
  }
}

export function clearIgnoredUpdateVersion(): void {
  try {
    localStorage.removeItem(IGNORED_UPDATE_VERSION_KEY);
  } catch {
    // ignore storage errors
  }
}

function parseMetaPayload(raw: unknown): RemoteReleaseInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const meta = raw as {
    version?: string;
    versionCode?: number;
    apkName?: string;
    apkUrl?: string;
    latestDirectUrl?: string;
    releaseUrl?: string;
    notes?: string;
  };
  if (!meta.version || typeof meta.version !== 'string') return null;
  const apkUrl = meta.apkUrl || meta.latestDirectUrl || DIRECT_LATEST_APK_URL;
  return {
    version: meta.version.trim(),
    versionCode: typeof meta.versionCode === 'number' ? meta.versionCode : undefined,
    apkName: meta.apkName || 'zhihui-qinyuan-latest.apk',
    apkUrl,
    mirrorUrls: buildApkMirrorUrls(apkUrl),
    releaseUrl: meta.releaseUrl,
    notes: meta.notes,
  };
}

function isCandidateHigher(a: RemoteReleaseInfo, b: RemoteReleaseInfo): boolean {
  if (typeof a.versionCode === 'number' && typeof b.versionCode === 'number') {
    if (a.versionCode !== b.versionCode) return a.versionCode > b.versionCode;
  }
  return compareVersions(a.version, b.version) > 0;
}

async function fetchJsonWithTimeout(url: string, timeoutMs: number): Promise<RemoteReleaseInfo | null> {
  const ctrl = new AbortController();
  const tid = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const json = await res.json();
    return parseMetaPayload(json);
  } catch {
    return null;
  } finally {
    window.clearTimeout(tid);
  }
}

/**
 * 国内外多线路并发探测最新版本信息：
 * - 同时并发请求国内零缓存代理（ghfast.top / gh-proxy.com）、jsDelivr 国内 CDN 与 GitHub Pages；
 * - 任一线路一旦探测到比当前更新的版本立刻返回（避免旧 CDN 缓存掩盖新版）；
 * - 若设备断网或全部线路超时，静默返回 null，绝不干扰前台体验。
 */
export async function fetchLatestAppRelease(timeoutMs = 5500): Promise<RemoteReleaseInfo | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }

  const ts = Date.now();
  const endpoints = [
    `${DOMESTIC_GITHUB_PROXIES[0]}${RAW_LATEST_META_URL}?t=${ts}`,
    `${DOMESTIC_GITHUB_PROXIES[1]}${RAW_LATEST_META_URL}?t=${ts}`,
    `${DOMESTIC_GITHUB_PROXIES[2]}${RAW_LATEST_META_URL}?t=${ts}`,
    `${LATEST_META_URL}?t=${ts}`,
    JSDELIVR_LATEST_META_URL,
  ];

  const multiMetaResult = await new Promise<RemoteReleaseInfo | null>((resolve) => {
    let settledCount = 0;
    let best: RemoteReleaseInfo | null = null;
    let done = false;

    const finish = (val: RemoteReleaseInfo | null) => {
      if (done) return;
      done = true;
      resolve(val);
    };

    endpoints.forEach((url) => {
      fetchJsonWithTimeout(url, timeoutMs)
        .then((info) => {
          if (done) return;
          if (info) {
            if (!best || isCandidateHigher(info, best)) {
              best = info;
            }
            if (isRemoteReleaseNewer(info)) {
              finish(info);
              return;
            }
          }
          settledCount += 1;
          if (settledCount >= endpoints.length) {
            finish(best);
          }
        })
        .catch(() => {
          settledCount += 1;
          if (!done && settledCount >= endpoints.length) {
            finish(best);
          }
        });
    });
  });

  if (multiMetaResult) {
    return multiMetaResult;
  }

  try {
    const ctrl2 = new AbortController();
    const t2 = window.setTimeout(() => ctrl2.abort(), Math.min(timeoutMs, 4500));
    const res = await fetch(GITHUB_RELEASES_API_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: ctrl2.signal,
    });
    window.clearTimeout(t2);
    if (res.ok) {
      const data = (await res.json()) as {
        tag_name?: string;
        name?: string;
        html_url?: string;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      };
      if (data.tag_name) {
        const apkAsset =
          data.assets?.find(
            (a) =>
              (a.name || '').toLowerCase().endsWith('.apk') &&
              !(a.name || '').toLowerCase().includes('latest'),
          ) || data.assets?.find((a) => (a.name || '').toLowerCase().endsWith('.apk'));
        const apkUrl = apkAsset?.browser_download_url || DIRECT_LATEST_APK_URL;
        return {
          version: data.tag_name,
          apkName: apkAsset?.name || 'zhihui-qinyuan-latest.apk',
          apkUrl,
          mirrorUrls: buildApkMirrorUrls(apkUrl),
          releaseUrl: data.html_url,
          notes: data.name,
        };
      }
    }
  } catch {
    // stay 100% silent when offline / unreachable
  }

  return null;
}
