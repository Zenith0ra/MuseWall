import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ensureServerReady, PROFILE_DIR, PROJECT_ROOT, readPort } from './server-util.mjs';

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
  await ensureServerReady(port, { timeoutMs: 30000 });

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

  const opener = spawn('cmd.exe', ['/c', 'start', '', url], {
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
  });
  opener.unref();
}

main().catch((err) => {
  console.error('[launch-app] Failed:', err?.message || err);
  process.exit(1);
});
