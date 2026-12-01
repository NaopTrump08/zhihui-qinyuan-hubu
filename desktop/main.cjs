const { app, BrowserWindow, Menu, Notification, Tray, ipcMain, nativeImage, protocol, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const APP_ID = 'edu.hubu.qinyuan';
const APP_TITLE = '智慧琴园';
const SMOKE = process.argv.includes('--smoke');

app.setAppUserModelId(APP_ID);
app.setName(APP_TITLE);

if (SMOKE) {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('disable-gpu');
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('disable-dev-shm-usage');
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const distDir = path.resolve(__dirname, '..', 'dist');
const KINDS = new Set(['lead', 'start', 'end', 'live', 'preview']);
const timers = new Map();
const recentKeys = new Map();
let mainWindow = null;
let tray = null;
let isQuitting = false;
let trayHintShown = false;
let activeNotification = null;

function iconFile() {
  if (app.isPackaged) return path.join(process.resourcesPath, 'icon.png');
  return path.join(__dirname, '..', 'public', 'icon-512.png');
}

function asText(value, max) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, max);
}

function fromOurApp(event) {
  const frameUrl = event.senderFrame?.url || '';
  const pageUrl = typeof event.sender?.getURL === 'function' ? event.sender.getURL() : '';
  return frameUrl.startsWith('app://local/') || pageUrl.startsWith('app://local/');
}

function sanitizeNotify(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = KINDS.has(raw.kind) ? raw.kind : '';
  const title = asText(raw.title, 80);
  const body = asText(raw.body, 180);
  const dedupeKey = asText(raw.dedupeKey, 140);
  if (!kind || !title) return null;
  return { kind, title, body, dedupeKey };
}

function rememberKey(key) {
  const now = Date.now();
  for (const [saved, at] of recentKeys) {
    if (now - at > 3 * 60 * 1000) recentKeys.delete(saved);
  }
  if (!key) return false;
  if (recentKeys.has(key)) return true;
  recentKeys.set(key, now);
  return false;
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function showNotification(payload) {
  if (!payload || !Notification.isSupported()) return false;
  if (rememberKey(payload.dedupeKey)) return false;
  const notification = new Notification({
    title: payload.title,
    body: payload.body,
    icon: iconFile(),
    silent: false,
  });
  notification.on('click', () => showMainWindow());
  notification.on('failed', (_event, error) => {
    console.error('系统通知发送失败', error);
  });
  activeNotification = notification;
  notification.show();
  return true;
}

function clearScheduledReminders() {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
}

function scheduleReminders(items) {
  clearScheduledReminders();
  const now = Date.now();
  const pending = items
    .filter((item) => item.triggerAtMillis > now + 1000 && item.triggerAtMillis - now < 7 * 24 * 60 * 60 * 1000)
    .sort((a, b) => a.triggerAtMillis - b.triggerAtMillis)
    .slice(0, 64);

  pending.forEach((item) => {
    const delay = item.triggerAtMillis - Date.now();
    const timer = setTimeout(() => {
      timers.delete(item.id);
      showNotification(item);
    }, delay);
    timers.set(item.id, timer);
  });
  return pending.length;
}

function sanitizeScheduled(raw) {
  const base = sanitizeNotify(raw);
  if (!base || (base.kind !== 'lead' && base.kind !== 'start' && base.kind !== 'end')) return null;
  const triggerAtMillis = Number(raw.triggerAtMillis);
  if (!Number.isFinite(triggerAtMillis)) return null;
  const id = asText(raw.id, 120) || `${base.kind}-${triggerAtMillis}`;
  return { ...base, id, triggerAtMillis };
}

function openExternalIfHttp(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return;
  }
  if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
    shell.openExternal(parsed.toString()).catch(() => {});
  }
}

function serveApp(request) {
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return new Response('bad url', { status: 400 });
  }
  if (url.host !== 'local') return new Response('not found', { status: 404 });

  let rel = decodeURIComponent(url.pathname).replace(/^[/\\]+/, '');
  if (!rel || rel.endsWith('/')) rel += 'index.html';
  const filePath = path.resolve(distDir, rel);
  const relative = path.relative(distDir, filePath);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    return new Response('bad path', { status: 400 });
  }

  // fs 能读 asar 里的网页资源；net.fetch 对 asar 路径不稳定，所以直接读文件。
  return fs.promises.readFile(filePath).then(
    (body) => {
      const type = MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
      return new Response(body, {
        headers: {
          'content-type': type,
          'cache-control': 'no-cache',
        },
      });
    },
    () => new Response('not found', { status: 404 }),
  );
}

function createWindow() {
  const startHidden = process.argv.includes('--hidden') && !SMOKE;
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 780,
    minWidth: 420,
    minHeight: 640,
    show: false,
    title: APP_TITLE,
    backgroundColor: '#F3F7F5',
    autoHideMenuBar: true,
    icon: iconFile(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('app://local/')) {
      const child = new BrowserWindow({
        width: 760,
        height: 820,
        title: APP_TITLE,
        autoHideMenuBar: true,
        parent: mainWindow,
        webPreferences: {
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      child.setMenuBarVisibility(false);
      child.loadURL(url).catch(() => {});
      return { action: 'deny' };
    }
    openExternalIfHttp(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('app://local/')) return;
    event.preventDefault();
    openExternalIfHttp(url);
  });

  mainWindow.on('close', (event) => {
    if (isQuitting || SMOKE || !tray) return;
    event.preventDefault();
    mainWindow.hide();
    if (!trayHintShown) {
      trayHintShown = true;
      showNotification({
        title: '智慧琴园仍在运行',
        body: '窗口已收到托盘。上课和下课还会提醒。右键托盘图标可以选择退出。',
        kind: 'live',
        dedupeKey: 'tray-hint',
      });
    }
  });

  mainWindow.once('ready-to-show', () => {
    if (startHidden && tray) mainWindow.hide();
    else mainWindow.show();
  });

  if (SMOKE) {
    const fail = (reason) => {
      console.error(reason);
      app.exit(1);
    };
    const timer = setTimeout(() => fail('smoke timeout'), 20000);
    mainWindow.webContents.once('did-fail-load', (_event, code, description, url) => {
      fail(`did-fail-load ${code} ${description} ${url}`);
    });
    mainWindow.webContents.once('did-finish-load', () => {
      mainWindow.webContents
        .executeJavaScript(
          `(async () => ({
            title: document.title,
            ready: Boolean(document.querySelector('#root')?.childElementCount),
            desktop: Boolean(window.qinyuanDesktop && window.qinyuanDesktop.kind === 'windows' && window.qinyuanDesktop.version === '1.3.3'),
            supported: await window.qinyuanDesktop.notificationSupported(),
            scheduled: await window.qinyuanDesktop.scheduleReminders([])
          }))()`,
        )
        .then((result) => {
          clearTimeout(timer);
          if (
            result.title !== APP_TITLE ||
            !result.ready ||
            !result.desktop ||
            typeof result.supported !== 'boolean' ||
            result.scheduled !== 0
          ) {
            fail(`smoke mismatch ${JSON.stringify(result)}`);
            return;
          }
          app.exit(0);
        })
        .catch((error) => fail(String(error)));
    });
  }

  return mainWindow.loadURL('app://local/index.html');
}

function createTray() {
  try {
    const image = nativeImage.createFromPath(iconFile());
    if (image.isEmpty()) return null;
    tray = new Tray(image.resize({ width: 32, height: 32 }));
    const menu = [
      { label: '打开智慧琴园', click: () => showMainWindow() },
    ];
    if (app.isPackaged) {
      menu.push({
        label: '开机自动启动',
        type: 'checkbox',
        checked: app.getLoginItemSettings().openAtLogin,
        click: (item) => {
          app.setLoginItemSettings({
            openAtLogin: item.checked,
            args: item.checked ? ['--hidden'] : [],
          });
        },
      });
    }
    menu.push({ type: 'separator' });
    menu.push({
      label: '退出',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    });
    tray.setToolTip(APP_TITLE);
    tray.setContextMenu(Menu.buildFromTemplate(menu));
    tray.on('click', () => showMainWindow());
    return tray;
  } catch (error) {
    console.error('托盘图标创建失败', error);
    tray = null;
    return null;
  }
}

function registerIpc() {
  ipcMain.handle('desktop:notify', (event, raw) => {
    if (!fromOurApp(event)) return false;
    return showNotification(sanitizeNotify(raw));
  });
  ipcMain.handle('desktop:schedule', (event, raw) => {
    if (!fromOurApp(event) || !Array.isArray(raw)) return 0;
    const items = raw.map(sanitizeScheduled).filter(Boolean);
    return scheduleReminders(items);
  });
  ipcMain.handle('desktop:clear', (event) => {
    if (!fromOurApp(event)) return;
    clearScheduledReminders();
  });
  ipcMain.handle('desktop:close-active', (event) => {
    if (!fromOurApp(event)) return;
    try {
      activeNotification?.close();
    } catch {
      // 已经关掉的通知忽略
    }
    activeNotification = null;
  });
  ipcMain.handle('desktop:notification-supported', (event) => {
    if (!fromOurApp(event)) return false;
    return Notification.isSupported();
  });
  ipcMain.handle('desktop:open-notification-settings', (event) => {
    if (!fromOurApp(event)) return;
    return shell.openExternal('ms-settings:notifications');
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showMainWindow());
  app.on('before-quit', () => {
    isQuitting = true;
    clearScheduledReminders();
  });
  app.whenReady().then(() => {
    if (!fs.existsSync(path.join(distDir, 'index.html'))) {
      console.error('缺少 dist/index.html，请先运行 npm run build');
      app.exit(1);
      return;
    }
    Menu.setApplicationMenu(null);
    protocol.handle('app', serveApp);
    registerIpc();
    if (!SMOKE) createTray();
    return createWindow();
  }).catch((error) => {
    console.error(error);
    app.exit(1);
  });

  app.on('window-all-closed', () => {
    if (SMOKE || !tray) app.quit();
  });

  app.on('activate', () => showMainWindow());
}
