import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(PROJECT_ROOT, 'data');
const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const LOG_PATH = path.join(DATA_DIR, 'server.log');
const PROFILE_DIR = path.join(DATA_DIR, 'app-profile');

function readPort() {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    const p = Number(raw?.port);
    if (Number.isInteger(p) && p > 0 && p < 65536) return p;
  } catch {
    // use default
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
  const child = spawn(process.execPath, [path.join(PROJECT_ROOT, 'server', 'index.mjs')], {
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

function findChromiumExecutable() {
  const candidates = [
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env.LocalAppData || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ];
  for (const exe of candidates) {
    if (exe && fs.existsSync(exe)) return exe;
  }
  return null;
}

async function main() {
  const port = readPort();
  const ready = await isServerReady(port);
  if (!ready) {
    startBackgroundServer();
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 250));
      if (await isServerReady(port)) break;
    }
  }

  const url = `http://localhost:${port}`;
  const electronExe = path.join(PROJECT_ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
  if (fs.existsSync(electronExe)) {
    const elProc = spawn(electronExe, [path.join(PROJECT_ROOT, 'electron', 'main.mjs')], {
      cwd: PROJECT_ROOT,
      detached: true,
      windowsHide: false,
      stdio: 'ignore',
    });
    elProc.unref();
    return;
  }

  const exe = findChromiumExecutable();

  if (exe) {
    fs.mkdirSync(PROFILE_DIR, { recursive: true });
    const appProc = spawn(
      exe,
      [
        `--app=${url}`,
        `--user-data-dir=${PROFILE_DIR}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--window-size=1320,840',
      ],
      {
        cwd: PROJECT_ROOT,
        detached: true,
        stdio: 'ignore',
      }
    );
    appProc.unref();
    return;
  }

  // Fallback if neither Chrome nor Edge is found
  const opener = spawn('cmd.exe', ['/c', 'start', '', url], {
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
  });
  opener.unref();
}

main().catch((err) => {
  console.error('[launch-app] Failed:', err.message);
  process.exit(1);
});
