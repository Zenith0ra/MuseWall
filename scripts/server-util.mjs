import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(PROJECT_ROOT, 'data');
export const CONFIG_PATH = path.join(DATA_DIR, 'config.json');
export const LOG_PATH = path.join(DATA_DIR, 'server.log');
export const PROFILE_DIR = path.join(DATA_DIR, 'app-profile');

export function readPort() {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    const p = Number(raw?.port);
    if (Number.isInteger(p) && p > 0 && p < 65536) return p;
  } catch {
    // use default
  }
  return Number(process.env.PORT) || 3845;
}

export async function isServerReady(port) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 900);
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: ctrl.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

export function startBackgroundServer({ useElectronAsNode = false } = {}) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  // Rotate log if it exceeds 10 MB
  try {
    if (fs.existsSync(LOG_PATH) && fs.statSync(LOG_PATH).size > 10 * 1024 * 1024) {
      const backup = `${LOG_PATH}.old`;
      fs.renameSync(LOG_PATH, backup);
    }
  } catch {
    // ignore rotation error
  }
  const out = fs.openSync(LOG_PATH, 'a');
  const env = useElectronAsNode
    ? { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
    : process.env;
  const child = spawn(process.execPath, [path.join(PROJECT_ROOT, 'server', 'index.mjs')], {
    cwd: PROJECT_ROOT,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', out, out],
    env,
  });
  child.on('error', (err) => {
    try {
      fs.appendFileSync(LOG_PATH, `[launcher] Failed to start server: ${err.message}\n`);
    } catch {
      // ignore
    }
  });
  child.unref();
  try {
    fs.closeSync(out);
  } catch {
    // ignore
  }
}

export async function ensureServerReady(port, { timeoutMs = 30000, useElectronAsNode = false } = {}) {
  if (await isServerReady(port)) return true;
  startBackgroundServer({ useElectronAsNode });
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250));
    if (await isServerReady(port)) return true;
  }
  return false;
}
