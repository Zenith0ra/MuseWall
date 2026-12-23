import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, ipcMain, shell } from 'electron';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(PROJECT_ROOT, 'data');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const LOG_PATH = path.join(DATA_DIR, 'server.log');
const ICON_PATH = path.join(PROJECT_ROOT, 'public', 'icon.ico');

function readPort() {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    const p = Number(raw?.port);
    if (Number.isInteger(p) && p > 0 && p < 65536) return p;
  } catch {
    // fallback
  }
  return Number(process.env.PORT) || 3845;
}

async function isServerReady(port) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 900);
    const res = await fetch(`http://127.0.0.1:${port}/api/bootstrap`, { signal: ctrl.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

function startBackgroundServer() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const out = fs.openSync(LOG_PATH, 'a');
  const child = spawn('node', [path.join(PROJECT_ROOT, 'server', 'index.mjs')], {
    cwd: PROJECT_ROOT,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', out, out],
  });
  child.unref();
  try {
    fs.closeSync(out);
  } catch {
    // ignore
  }
}

async function ensureServer(port) {
  if (await isServerReady(port)) return;
  startBackgroundServer();
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250));
    if (await isServerReady(port)) return;
  }
}

let mainWindow = null;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

async function createWindow() {
  const port = readPort();
  await ensureServer(port);

  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 420,
    minHeight: 600,
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    backgroundColor: '#0b0c11',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#00000000',
      symbolColor: '#f5f2eb',
      height: 54,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow = win;
  win.on('closed', () => {
    mainWindow = null;
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });

  await win.loadURL(`http://localhost:${port}`);
}

ipcMain.on('musewall:set-theme', (_event, theme) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const isLight = theme === 'light';
  try {
    mainWindow.setBackgroundColor(isLight ? '#f4f1ea' : '#0b0c11');
    mainWindow.setTitleBarOverlay({
      color: '#00000000',
      symbolColor: isLight ? '#14161c' : '#f5f2eb',
      height: 54,
    });
  } catch {
    // ignore on platforms without titleBarOverlay
  }
});

app.whenReady().then(() => {
  if (!gotLock) return;
  void createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  // Background Express server stays detached & alive for mobile Tailscale access
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
