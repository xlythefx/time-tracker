import { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, shell, Notification } from 'electron';
import path from 'path';
import { fileURLToPath } from 'url';
import store from './store.js';
import * as api from './api.js';
import * as session from './session.js';
import * as queue from './queue.js';
import { getLatestScreenshotMeta } from './screenshots.js';
import { stopActivityMonitor } from './activity.js';
import fs from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const ICON_PATH = path.resolve(app.getAppPath(), 'assets/time.png');

// Required on Windows so notifications carry our app identity instead of
// "electron.app". Without this, toasts may not appear at all on Win 10/11.
if (process.platform === 'win32') {
  app.setAppUserModelId('com.napai.timetracker');
}

let mainWindow = null;
let tray = null;
let backgroundNotifShown = false;

function notify(title, body, { silent = false } = {}) {
  if (!Notification.isSupported()) return;
  try {
    new Notification({ title, body, icon: ICON_PATH, silent }).show();
  } catch (e) {
    console.warn('[notify] failed:', e.message);
  }
}

function shortTime(takenAt) {
  // takenAt is "YYYY-MM-DD HH:MM:SS" local. Render as 12-hour PH time.
  const m = String(takenAt).match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/);
  const d = m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : new Date();
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit', hour12: true,
  }).format(d);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 420,
    height: 670,
    minWidth: 420,
    maxWidth: 420,
    minHeight: 670,
    maxHeight: 670,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    autoHideMenuBar: true,
    title: 'Nap.AI Time Tracker',
    icon: ICON_PATH,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  // Let the tracker window show up in screenshots (proof the user has
  // it open). Time-Doctor-style.
  mainWindow.setContentProtection(false);

  mainWindow.on('ready-to-show', () => {
    if (process.env.ELECTRON_RENDERER_URL) {
      mainWindow.showInactive(); // don't steal focus from editor on dev restarts
    } else {
      mainWindow.show();
    }
  });

  mainWindow.on('close', (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      mainWindow.hide();
      // First time the user sends the window to tray, let them know the
      // tracker is still running. Avoid spamming on every close.
      if (!backgroundNotifShown) {
        backgroundNotifShown = true;
        const running = session.getStatus().running;
        notify(
          'Nap.AI Time Tracker',
          running
            ? 'Still tracking in the background. Right-click the tray icon to quit.'
            : 'Running in the background. Right-click the tray icon to quit.'
        );
      }
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }
}

function buildTray() {
  let icon;
  try {
    icon = nativeImage.createFromPath(ICON_PATH);
    if (icon.isEmpty()) throw new Error('logo.png missing or unreadable');
    // Windows tray ideal size is 16x16 logical pixels
    icon = icon.resize({ width: 16, height: 16 });
  } catch (e) {
    console.warn('[tray] using empty icon:', e.message);
    icon = nativeImage.createEmpty();
  }
  try {
    tray = new Tray(icon);
  } catch (e) {
    console.warn('[tray] could not create tray icon:', e.message);
    return;
  }
  refreshTray();
  tray.on('click', () => { mainWindow?.show(); mainWindow?.focus(); });
}

function refreshTray() {
  if (!tray) return;
  const status = session.getStatus();
  tray.setToolTip(
    status.running
      ? `Nap.AI Time Tracker — tracking ${status.task || '(no task)'}`
      : 'Nap.AI Time Tracker — idle'
  );
  const menu = Menu.buildFromTemplate([
    {
      label: status.running ? `Tracking: ${status.task || '(no task)'}` : 'Not tracking',
      enabled: false,
    },
    { type: 'separator' },
    { label: 'Show window', click: () => { mainWindow?.show(); mainWindow?.focus(); } },
    {
      label: 'Stop tracking',
      enabled: status.running,
      click: async () => {
        try { await session.stop(); } catch {}
        refreshTray();
        mainWindow?.webContents.send('session:auto-stopped', { task: null });
      },
    },
    { type: 'separator' },
    { label: 'Quit', click: () => { app.isQuitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
}

function focusForPrompt() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.setAlwaysOnTop(true);
  mainWindow.focus();
  mainWindow.setAlwaysOnTop(false);
}

session.setAutoStopHandler(({ task }) => {
  focusForPrompt();
  mainWindow?.webContents.send('session:auto-stopped', { task });
  notify('Nap.AI Time Tracker', `Tracking paused — no activity. Last task: ${task || '—'}`);
});

session.setScreenshotHandler(({ takenAt, activityLevel }) => {
  // silent: true so we don't ding every 10 minutes; the toast still appears.
  notify(
    'Screenshot captured',
    `Saved at ${shortTime(takenAt)} · activity ${activityLevel}%`,
    { silent: true }
  );
});

function registerIpc() {
  ipcMain.handle('store:getSnapshot', () => ({
    apiBaseUrl: store.get('apiBaseUrl'),
    developerEmail: store.get('developerEmail'),
    developerName: store.get('developerName'),
    developerId: store.get('developerId'),
    developerRole: store.get('developerRole'),
    timeTrackingEnabled: store.get('timeTrackingEnabled') !== false,
    lastTask: store.get('lastTask')
  }));

  ipcMain.handle('store:setApiBaseUrl', (_e, value) => {
    store.set('apiBaseUrl', value);
    return true;
  });

  ipcMain.handle('auth:login', async (_e, { email, password }) => {
    try {
      const res = await api.login(email, password);
      if (res?.developer) {
        store.set('developerEmail', res.developer.email);
        store.set('developerName', res.developer.name);
        store.set('developerId', res.developer.id);
        store.set('developerRole', res.developer.role || 'developer');
        store.set(
          'timeTrackingEnabled',
          res.developer.time_tracking_enabled !== false
        );
      }
      return res;
    } catch (e) {
      // Convert thrown errors into a clean { error } payload so the renderer
      // doesn't see "Error invoking remote method 'auth:login': ..." noise.
      return { error: e?.message || 'Login failed' };
    }
  });

  ipcMain.handle('auth:logout', () => {
    store.set('developerEmail', null);
    store.set('developerName', null);
    store.set('developerId', null);
    store.set('developerRole', null);
    store.set('timeTrackingEnabled', true);
    return true;
  });

  ipcMain.handle('stats:today', async () => {
    const email = store.get('developerEmail');
    if (!email) throw new Error('Not logged in');
    return api.getTodayTotal(email);
  });

  ipcMain.handle('session:latestScreenshot', (_e, knownMtime) => {
    const devId = store.get('developerId');
    if (!devId) return null;
    const meta = getLatestScreenshotMeta(devId);
    if (!meta) return null;
    try {
      const stat = fs.statSync(meta.path);
      // Caller already has this version — skip re-reading & re-encoding.
      if (knownMtime && stat.mtimeMs === knownMtime) {
        return { mtime: stat.mtimeMs, unchanged: true };
      }
      const buf = fs.readFileSync(meta.path);
      return {
        dataUrl: `data:image/jpeg;base64,${buf.toString('base64')}`,
        takenAt: meta.takenAt,
        mtime: stat.mtimeMs,
      };
    } catch {
      return null;
    }
  });

  ipcMain.handle('cheat:screenshotNow', async () => {
    if (store.get('developerRole') !== 'admin') throw new Error('Admin only');
    return session.triggerScreenshotNow();
  });

  ipcMain.handle('cheat:addTime', async (_e, { seconds }) => {
    if (store.get('developerRole') !== 'admin') throw new Error('Admin only');
    return session.addCheatActiveSeconds(Number(seconds) || 0);
  });

  ipcMain.handle('cheat:getAutoStopDisabled', () => session.isAutoStopDisabled());

  ipcMain.handle('cheat:setAutoStopDisabled', (_e, { disabled }) => {
    if (store.get('developerRole') !== 'admin') throw new Error('Admin only');
    return session.setAutoStopDisabled(!!disabled);
  });

  ipcMain.handle('projects:list', async () => {
    return api.listProjects();
  });

  ipcMain.handle('session:start', async (_e, { task, projectId }) => {
    const email = store.get('developerEmail');
    const devId = store.get('developerId');
    if (!email) throw new Error('Not logged in');
    if (task) store.set('lastTask', task);
    const res = await session.start(email, task, projectId, devId);
    refreshTray();
    return res;
  });

  ipcMain.handle('session:stop', async () => {
    const res = await session.stop();
    refreshTray();
    return res;
  });

  ipcMain.handle('session:status', () => session.getStatus());
}

app.whenReady().then(() => {
  // One-time cleanup: previous versions wrote a single shared latest_screenshot.jpg
  // that could leak across users. Per-developer files replace it.
  try { fs.unlinkSync(path.join(app.getPath('userData'), 'latest_screenshot.jpg')); } catch {}

  registerIpc();
  queue.startQueueFlusher();
  createWindow();
  buildTray();
});

app.on('window-all-closed', (e) => {
  // keep running in tray
});

app.on('before-quit', (e) => {
  if (app.isCleanedUp) return;
  e.preventDefault();
  app.isQuitting = true;
  (async () => {
    try { await session.stop(); } catch {}
    try { stopActivityMonitor(); } catch {}
    try { queue.stopQueueFlusher(); } catch {}
    try { queue.closeDb(); } catch {}
    try { tray?.destroy(); tray = null; } catch {}
    app.isCleanedUp = true;
    app.exit(0);
  })();
});
