import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(PROJECT_ROOT, 'data');
export const CONFIG_PATH = path.join(DATA_DIR, 'config.json');

export const DEFAULT_PRESETS = [
  {
    id: 'equal',
    name: '全库均等',
    description: '所有图库按相同权重随机出现，适合均衡浏览',
    weights: {
      '*': 20,
    },
  },
];

export const DEFAULT_CONFIG = {
  port: Number(process.env.PORT) || 3845,
  rootDir: process.env.GALLERY_ROOT || path.join(os.homedir(), 'Pictures'),
  ignoreDirs: ['node_modules', '.git', '.thumbnails', '@eaDir', 'Thumbs.db'],
  homeMode: 'discovery', // 'discovery' | 'hub' | 'library'
  pinnedLibraryId: '',
  equalizeSubfolders: true,
  activePreset: 'equal',
  libraries: [],
  presets: DEFAULT_PRESETS,
};

function clampWeight(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function sanitizeLibrary(lib, idx) {
  const id = String(lib?.id || `lib-${idx}-${Date.now()}`).trim().replace(/[^\w\u4e00-\u9fa5-]/g, '-');
  const name = String(lib?.name || id).trim().slice(0, 60);
  const libPath = String(lib?.path || '').trim();
  const weight = clampWeight(lib?.weight ?? 20);
  const accent = /^#[0-9a-fA-F]{6}$/.test(lib?.accent || '') ? lib.accent : '#f59e0b';
  const description = String(lib?.description || '').trim().slice(0, 140);
  const icon = String(lib?.icon || 'folder').trim().slice(0, 24);
  return { id, name, path: libPath, weight, accent, description, icon };
}

export function normalizeConfig(raw) {
  const merged = {
    ...DEFAULT_CONFIG,
    ...(raw && typeof raw === 'object' ? raw : {}),
  };

  merged.port = Number.isInteger(Number(merged.port)) && Number(merged.port) > 0 && Number(merged.port) < 65536
    ? Number(merged.port)
    : DEFAULT_CONFIG.port;

  merged.rootDir = String(merged.rootDir || DEFAULT_CONFIG.rootDir).trim();

  merged.ignoreDirs = Array.isArray(merged.ignoreDirs)
    ? [...new Set(merged.ignoreDirs.map((s) => String(s || '').trim()).filter(Boolean))]
    : [...DEFAULT_CONFIG.ignoreDirs];

  merged.homeMode = ['discovery', 'hub', 'library'].includes(merged.homeMode)
    ? merged.homeMode
    : 'discovery';

  merged.pinnedLibraryId = String(merged.pinnedLibraryId || '').trim();
  merged.equalizeSubfolders = merged.equalizeSubfolders !== false;
  merged.activePreset = String(merged.activePreset || 'custom').trim();

  const seenIds = new Set();
  const libs = Array.isArray(merged.libraries) ? merged.libraries : DEFAULT_CONFIG.libraries;
  merged.libraries = libs
    .map((lib, idx) => sanitizeLibrary(lib, idx))
    .filter((lib) => {
      if (!lib.path || seenIds.has(lib.id)) return false;
      seenIds.add(lib.id);
      return true;
    });

  merged.presets = Array.isArray(raw?.presets) && raw.presets.length > 0
    ? raw.presets
    : DEFAULT_PRESETS;
  return merged;
}

export function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function loadConfig() {
  ensureDataDir();
  if (!fs.existsSync(CONFIG_PATH)) {
    const cfg = normalizeConfig(DEFAULT_CONFIG);
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), 'utf8');
    return cfg;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    return normalizeConfig(raw);
  } catch (err) {
    console.error('[config] Failed to parse config.json, using defaults:', err.message);
    return normalizeConfig(DEFAULT_CONFIG);
  }
}

export function saveConfig(nextConfig) {
  ensureDataDir();
  const normalized = normalizeConfig(nextConfig);
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(normalized, null, 2), 'utf8');
  return normalized;
}
