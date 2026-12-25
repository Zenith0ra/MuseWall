import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { ensureServerReady, PROJECT_ROOT, readPort } from '../scripts/server-util.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ICON_PATH = path.join(PROJECT_ROOT, 'public', 'icon.ico');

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
  await ensureServerReady(port, { timeoutMs: 30000, useElectronAsNode: true });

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
      sandbox: true,
    },
  });

  mainWindow = win;
  win.on('closed', () => {
    mainWindow = null;
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        shell.openExternal(parsed.toString()).catch(() => {});
      }
    } catch {
      // ignore invalid URLs
    }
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
  createWindow().catch((err) => {
    console.error('[electron] Failed to create window:', err?.message || err);
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow().catch((err) => {
    console.error('[electron] Failed to create window:', err?.message || err);
  });
    }
  });
});

app.on('window-all-closed', () => {
  // Background Express server stays detached & alive for mobile Tailscale access
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
