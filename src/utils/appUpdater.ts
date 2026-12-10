export const APP_VERSION = 'v1.5.5';
export const APP_VERSION_CODE = 24;

export const LATEST_META_URL = 'https://naoptrump08.github.io/zhihui-qinyuan-hubu/latest.json';
export const DIRECT_LATEST_APK_URL =
  'https://github.com/NaopTrump08/zhihui-qinyuan-hubu/releases/latest/download/zhihui-qinyuan-latest.apk';
export const GITHUB_RELEASES_API_URL =
  'https://api.github.com/repos/NaopTrump08/zhihui-qinyuan-hubu/releases/latest';

const IGNORED_UPDATE_VERSION_KEY = 'qinyuan_ignored_update_version';

export interface RemoteReleaseInfo {
  version: string;
  versionCode?: number;
  apkName: string;
  apkUrl: string;
  releaseUrl?: string;
  notes?: string;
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

/**
 * 后台静默拉取远端版本信息：
 * - 若设备断网、超时或服务器暂不可达，始终静默返回 null，绝不报错打扰用户。
 */
export async function fetchLatestAppRelease(timeoutMs = 3500): Promise<RemoteReleaseInfo | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }

  try {
    const ctrl1 = new AbortController();
    const t1 = window.setTimeout(() => ctrl1.abort(), timeoutMs);
    const res = await fetch(`${LATEST_META_URL}?t=${Date.now()}`, {
      cache: 'no-store',
      signal: ctrl1.signal,
    });
    window.clearTimeout(t1);
    if (res.ok) {
      const meta = (await res.json()) as {
        version?: string;
        versionCode?: number;
        apkName?: string;
        apkUrl?: string;
        latestDirectUrl?: string;
        releaseUrl?: string;
        notes?: string;
      };
      if (meta.version) {
        return {
          version: meta.version,
          versionCode: typeof meta.versionCode === 'number' ? meta.versionCode : undefined,
          apkName: meta.apkName || 'zhihui-qinyuan-latest.apk',
          apkUrl: meta.apkUrl || meta.latestDirectUrl || DIRECT_LATEST_APK_URL,
          releaseUrl: meta.releaseUrl,
          notes: meta.notes,
        };
      }
    }
  } catch {
    // fallback silently to GitHub Releases API
  }

  try {
    const ctrl2 = new AbortController();
    const t2 = window.setTimeout(() => ctrl2.abort(), timeoutMs);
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
        return {
          version: data.tag_name,
          apkName: apkAsset?.name || 'zhihui-qinyuan-latest.apk',
          apkUrl: apkAsset?.browser_download_url || DIRECT_LATEST_APK_URL,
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
