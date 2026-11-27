// Electron main process for KeyRGB Desktop.
// Serves the web app over http://127.0.0.1 so WebHID gets a secure context,
// bridges the HID device chooser to the renderer, and keeps running in the
// system tray after the window is closed so LED effects keep playing.
const { app, BrowserWindow, session, Tray, Menu, nativeImage } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');

const APP_DIR = __dirname;

// Keep timers (GIF/LED loop) running even when the window is hidden to tray.
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

let server = null;
let serverPort = 0;
let mainWindow = null;
let tray = null;
let isQuitting = false;

const FIXED_PORT = 47831;

function startServer() {
  return new Promise((resolve, reject) => {
    server = http.createServer((req, res) => {
      let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      if (urlPath === '/') urlPath = '/index.html';
      const filePath = path.join(APP_DIR, urlPath);
      if (!filePath.startsWith(APP_DIR)) { res.statusCode = 403; res.end(); return; }
      fs.readFile(filePath, (err, data) => {
        if (err) { res.statusCode = 404; res.end('Not found'); return; }
        const ext = path.extname(filePath).toLowerCase();
        res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
        res.setHeader('Cache-Control', 'no-store');
        res.end(data);
      });
    });
    server.listen(FIXED_PORT, '127.0.0.1', () => {
      serverPort = FIXED_PORT;
      resolve(serverPort);
    });
    server.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE') {
        // Fall back to an ephemeral port; persistence may be lost but app still runs.
        server.listen(0, '127.0.0.1', () => {
          serverPort = server.address().port;
          resolve(serverPort);
        });
      } else {
        reject(err);
      }
    });
  });
}

function loadTrayIcon() {
  const candidates = [
    path.join(APP_DIR, 'build', 'tray.png'),
    path.join(APP_DIR, 'build', 'tray16.png'),
    path.join(APP_DIR, 'build', 'icon.png'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try { return nativeImage.createFromPath(p); } catch (_) {}
    }
  }
  return nativeImage.createEmpty();
}

function createTray() {
  tray = new Tray(loadTrayIcon());
  tray.setToolTip('KeyRGB — đang chạy nền. Click để mở.');
  const menu = Menu.buildFromTemplate([
    { label: 'Mở KeyRGB', click: () => showWindow() },
    { type: 'separator' },
    { label: 'Thoát hoàn toàn', click: () => { isQuitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
  tray.on('click', () => showWindow());
}

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'KeyRGB — AULA F75 / LEOBOG Hi75',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.loadURL(`http://127.0.0.1:${serverPort}/`);
  // Closing the window only hides it — the app (and LED effects) keep running.
  win.on('close', (e) => {
    if (isQuitting) return;
    e.preventDefault();
    win.hide();
    if (tray) tray.displayBalloon({ title: 'KeyRGB', content: 'Vẫn chạy nền. Click icon khay hệ thống để mở lại.' });
  });
  return win;
}

// Auto-select the first HID device matching our known VIDs so requestDevice()
// resolves without a native chooser dialog.
const TARGET_VIDS = new Set([0x258a, 0x3554]);

// Single instance: if already running, focus the existing window instead of
// starting a second server (which would change the origin and break storage).
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

app.whenReady().then(async () => {
  await startServer();

  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(permission === 'hid' || permission === 'hid-device');
  });
  ses.on('select-hid-device', (event, details, callback) => {
    event.preventDefault();
    const devices = details.deviceList || [];
    const preferred = devices.find((d) => TARGET_VIDS.has(d.vendorId)) || devices[0];
    callback(preferred ? preferred.deviceId : '');
  });

  mainWindow = createWindow();
  createTray();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createWindow();
    } else {
      showWindow();
    }
  });
});

// Do NOT quit when all windows are closed — keep running in the tray.
app.on('window-all-closed', () => {
  // keep running
});

app.on('before-quit', () => {
  isQuitting = true;
  if (server) { try { server.close(); } catch (_) {} server = null; }
  if (tray) { try { tray.destroy(); } catch (_) {} tray = null; }
});