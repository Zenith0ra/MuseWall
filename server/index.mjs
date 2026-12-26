import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import express from 'express';
import multer from 'multer';
import { loadConfig, saveConfig, PROJECT_ROOT, DATA_DIR } from './config.mjs';
import {
  scanAllMediaAsync,
  enrichDimensionsAsync,
  toPublicItem,
  resolveLibraryAbsPath,
  isInsideDir,
  IMAGE_EXTS,
  VIDEO_EXTS,
} from './scanner.mjs';
import { FeedSampler, computeEffectivePercentages, createRng } from './sampler.mjs';
import { getOrCreateThumb, MIME_MAP } from './thumbs.mjs';
import { loadFavorites, saveFavorites } from './favorites.mjs';
import {
  loadAuth,
  getAuthState,
  setPassword,
  disableAuth,
  verifyPassword,
  createSessionCookie,
  clearSessionCookie,
  isDirectLocalRequest,
  isLoopbackAddress,
  isAuthenticated,
  checkRateLimit,
  recordFailure,
  clearFailures,
} from './auth.mjs';

const naturalCollator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

let config = loadConfig();
loadAuth();
let favorites = loadFavorites();
let indexData = {
  itemsById: new Map(),
  itemsByLibrary: new Map(),
  libraries: [],
  totalItems: 0,
  durationMs: 0,
  scannedAt: 0,
  dimCache: new Map(),
  seenPaths: new Set(),
  uncachedItems: [],
};
let configVersion = 1;
let isScanning = false;
let pendingRescan = false;
let enrichmentToken = 0;
const sampler = new FeedSampler(10);
let rootWatcher = null;
let watchDebounceTimer = null;

function isIgnoredRelativePath(relPath) {
  const ignoreSet = new Set((config.ignoreDirs || []).map((d) => d.toLowerCase()));
  const parts = String(relPath).replace(/\\/g, '/').split('/').filter(Boolean);
  return parts.some((seg) => ignoreSet.has(seg.toLowerCase()));
}

function scheduleAutoRescan(reason) {
  if (watchDebounceTimer) clearTimeout(watchDebounceTimer);
  watchDebounceTimer = setTimeout(() => {
    watchDebounceTimer = null;
    if (isScanning) {
      pendingRescan = true;
      return;
    }
    console.log(`[watcher] Detected change (${reason}), running rescan...`);
    void runRescan();
  }, 3000);
}

function setupRootWatcher() {
  if (rootWatcher) {
    try {
      rootWatcher.close();
    } catch {
      // ignore
    }
    rootWatcher = null;
  }
  if (!config.rootDir || !fs.existsSync(config.rootDir)) return;
  try {
    rootWatcher = fs.watch(config.rootDir, { recursive: true }, (_eventType, filename) => {
      if (!filename) return;
      const rel = String(filename).replace(/\\/g, '/');
      if (isIgnoredRelativePath(rel)) return;
      const ext = path.extname(rel).toLowerCase();
      if (!ext || IMAGE_EXTS.has(ext) || VIDEO_EXTS.has(ext)) {
        scheduleAutoRescan(rel);
      }
    });
    rootWatcher.on('error', (err) => {
      console.warn('[watcher] Watch error:', err.message);
    });
    console.log(`[watcher] Watching ${config.rootDir} for new media (3s debounce)`);
  } catch (err) {
    console.warn(`[watcher] Could not watch ${config.rootDir}:`, err.message);
  }
}

function startMetaEnrichment(targetIndex) {
  const token = ++enrichmentToken;
  isScanning = true;
  return enrichDimensionsAsync(targetIndex, config.rootDir)
    .then((elapsed) => {
      if (elapsed > 0 && indexData === targetIndex) {
        sampler.clear();
        configVersion += 1;
      }
    })
    .catch((err) => {
      console.error('[scanner] Metadata enrichment error:', err.message);
    })
    .finally(() => {
      if (token === enrichmentToken) {
        isScanning = false;
        if (pendingRescan) {
          pendingRescan = false;
          void runRescan();
        }
      }
    });
}

function isTailscaleIp(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4) return false;
  // CGNAT 100.64.0.0/10 used by Tailscale
  return parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

function getNetworkUrls(port) {
  const local = `http://localhost:${port}`;
  const tailscale = [];
  const lan = [];
  const ifaces = os.networkInterfaces();
  for (const [name, addrs] of Object.entries(ifaces)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      if (/tailscale/i.test(name) || isTailscaleIp(addr.address)) {
        tailscale.push(`http://${addr.address}:${port}`);
      } else {
        lan.push(`http://${addr.address}:${port}`);
      }
    }
  }
  return { local, tailscale, lan };
}

function pickCoverIds(items, count = 4, seed = 1337) {
  if (!items || items.length === 0) return [];
  const imgs = items.filter((it) => it.type === 'image');
  const pool = imgs.length > 0 ? imgs : items;
  if (pool.length <= count) return pool.map((it) => it.id);
  const rng = createRng(seed);
  const picked = new Set();
  const out = [];
  let guard = 0;
  while (out.length < count && guard < count * 10) {
    guard += 1;
    const idx = Math.floor(rng() * pool.length);
    const id = pool[idx].id;
    if (!picked.has(id)) {
      picked.add(id);
      out.push(id);
    }
  }
  return out;
}

function buildLibraryPayload() {
  const pctMap = computeEffectivePercentages(
    indexData.libraries.map((lib) => {
      const cfgLib = config.libraries.find((c) => c.id === lib.id);
      return {
        ...lib,
        weight: cfgLib ? cfgLib.weight : lib.weight,
      };
    })
  );

  return indexData.libraries.map((lib) => {
    const cfgLib = config.libraries.find((c) => c.id === lib.id);
    const items = indexData.itemsByLibrary.get(lib.id) || [];
    const weight = cfgLib ? cfgLib.weight : lib.weight;
    const seed = lib.id.split('').reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 7);
    return {
      ...lib,
      name: cfgLib?.name || lib.name,
      weight,
      accent: cfgLib?.accent || lib.accent,
      description: cfgLib?.description || lib.description,
      icon: cfgLib?.icon || lib.icon,
      effectivePercent: pctMap.get(lib.id) || 0,
      coverIds: pickCoverIds(items, 4, seed),
    };
  });
}

function makeItemFilter(type, query) {
  const q = String(query || '').trim().toLowerCase();
  if ((!type || type === 'all') && !q) return null;
  return (item) => {
    if (type === 'image' && item.type !== 'image') return false;
    if (type === 'video' && item.type !== 'video') return false;
    if (q) {
      const hay = `${item.fileName} ${item.folderName} ${item.relPath}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  };
}

function enrichItem(item) {
  return {
    ...toPublicItem(item),
    isFavorite: favorites.has(item.id),
  };
}

async function runRescan() {
  if (isScanning) {
    pendingRescan = true;
    return;
  }
  isScanning = true;
  try {
    indexData = await scanAllMediaAsync(config);
    sampler.clear();
    configVersion += 1;
    if (indexData.uncachedItems.length <= 200) {
      await startMetaEnrichment(indexData);
    } else {
      void startMetaEnrichment(indexData);
    }
  } catch (err) {
    isScanning = false;
    console.error('[scanner] Rescan failed:', err.message);
  }
}

const app = express();
app.use(express.json({ limit: '2mb' }));

// Reject cross-site state-changing API requests (CSRF protection for bypassLocalhost)
function checkSameOrigin(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const sfs = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (sfs === 'cross-site') {
    return res.status(403).json({ error: 'Cross-site request blocked' });
  }
  const origin = req.headers.origin;
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const reqHost = String(req.headers.host || '').toLowerCase();
      const fwdHost = isLoopbackAddress(req.socket?.remoteAddress)
        ? String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase()
        : '';
      const hostMatches =
        (originHost && reqHost && originHost === reqHost) ||
        (originHost && fwdHost && originHost === fwdHost);
      if (!hostMatches) {
        return res.status(403).json({ error: 'Origin mismatch' });
      }
    } catch {
      return res.status(403).json({ error: 'Invalid Origin header' });
    }
  }
  next();
}
app.use('/api', checkSameOrigin);

// Public minimal health probe (no personal data)
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// Public Auth Endpoints
app.get('/api/auth/status', (req, res) => {
  const authState = getAuthState();
  res.json({
    enabled: authState.enabled,
    authenticated: isAuthenticated(req, config.port),
    isLocalDirect: isDirectLocalRequest(req, config.port),
  });
});

app.post('/api/auth/login', async (req, res) => {
  const limit = checkRateLimit(req);
  if (!limit.allowed) {
    return res.status(429).json({
      error: `尝试次数过多，请 ${Math.ceil(limit.retryAfterSec / 60)} 分钟后再试`,
    });
  }
  const password = String(req.body?.password || '');
  if (!(await verifyPassword(password))) {
    recordFailure(req);
    return res.status(401).json({ error: '访问密码不正确' });
  }
  clearFailures(req);
  res.setHeader('Set-Cookie', createSessionCookie(req));
  res.json({ ok: true });
});

app.post('/api/auth/logout', (req, res) => {
  res.setHeader('Set-Cookie', clearSessionCookie(req));
  res.json({ ok: true });
});

// Global API Auth Gate (explicit allowlist — NEVER prefix-match /auth/ because /auth/update is protected!)
const PUBLIC_API_PATHS = new Set(['/health', '/auth/status', '/auth/login', '/auth/logout']);
app.use('/api', (req, res, next) => {
  if (PUBLIC_API_PATHS.has(req.path)) return next();
  if (!isAuthenticated(req, config.port)) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
});

// Authenticated password update
app.post('/api/auth/update', async (req, res) => {
  if (!isAuthenticated(req, config.port)) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const cur = getAuthState();
  const isLocal = isDirectLocalRequest(req, config.port);
  if (cur.enabled && !isLocal) {
    const currentPassword = String(req.body?.currentPassword || '');
    if (!(await verifyPassword(currentPassword))) {
      return res.status(403).json({ error: '远程修改或关闭密码需提供当前密码' });
    }
  }
  const enabled = Boolean(req.body?.enabled);
  const password = String(req.body?.password || '');
  if (!enabled) {
    disableAuth();
    return res.json({ ok: true, enabled: false });
  }
  if (!password) {
    if (!cur.enabled) {
      return res.status(400).json({ error: '请先输入至少 4 位密码' });
    }
    return res.json({ ok: true, enabled: true });
  }
  try {
    await setPassword(password);
    res.setHeader('Set-Cookie', createSessionCookie(req));
    res.json({ ok: true, enabled: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Bootstrap payload
app.get('/api/bootstrap', (_req, res) => {
  res.json({
    config,
    libraries: buildLibraryPayload(),
    totalItems: indexData.totalItems,
    favoritesCount: favorites.size,
    networkUrls: getNetworkUrls(config.port),
    scanning: isScanning,
    scanDurationMs: indexData.durationMs,
    scannedAt: indexData.scannedAt,
  });
});

// Unified Feed API
app.get('/api/feed', (req, res) => {
  const scope = String(req.query.scope || 'home');
  const sort = String(req.query.sort || (scope === 'home' ? 'weighted' : 'random'));
  const seed = Number(req.query.seed) || 42;
  const offset = Math.max(0, Number(req.query.offset) || 0);
  const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 40));
  const type = String(req.query.type || 'all');
  const q = String(req.query.q || '').trim();

  const filterFn = makeItemFilter(type, q);
  const cacheKey = `${configVersion}|${scope}|${sort}|${seed}|${type}|${q}|${config.equalizeSubfolders}`;

  const sequence = sampler.getCachedOrBuild(cacheKey, () => {
    const libsWithWeight = indexData.libraries.map((lib) => {
      const cfgLib = config.libraries.find((c) => c.id === lib.id);
      return { ...lib, weight: cfgLib ? cfgLib.weight : lib.weight };
    });

    if (scope === 'home' && sort === 'weighted') {
      return sampler.sampleWeightedHome({
        seed,
        libraries: libsWithWeight,
        itemsByLibrary: indexData.itemsByLibrary,
        equalizeSubfolders: config.equalizeSubfolders,
        filterFn,
      });
    }

    let pool = [];
    if (scope === 'home') {
      for (const lib of libsWithWeight) {
        if ((lib.weight || 0) <= 0) continue;
        pool.push(...(indexData.itemsByLibrary.get(lib.id) || []));
      }
    } else if (scope === 'favorites') {
      for (const id of favorites) {
        const it = indexData.itemsById.get(id);
        if (it) pool.push(it);
      }
    } else if (scope.startsWith('library:')) {
      const libId = scope.slice('library:'.length);
      pool = [...(indexData.itemsByLibrary.get(libId) || [])];
    }

    if (filterFn) {
      pool = pool.filter(filterFn);
    }

    if (sort === 'random' || sort === 'weighted') {
      return sampler.sampleRandomList({
        seed,
        items: pool,
        equalizeSubfolders: config.equalizeSubfolders,
      });
    }
    if (sort === 'newest') {
      return [...pool].sort((a, b) => b.mtimeMs - a.mtimeMs);
    }
    if (sort === 'name') {
      return [...pool].sort((a, b) => naturalCollator.compare(a.relPath, b.relPath));
    }
    return pool;
  });

  const slice = sequence.slice(offset, offset + limit).map(enrichItem);
  res.json({
    items: slice,
    total: sequence.length,
    hasMore: offset + slice.length < sequence.length,
    seed,
  });
});

// Nested folder shelf for a library
app.get('/api/libraries/:id/folders', (req, res) => {
  const libId = req.params.id;
  const prefix = String(req.query.prefix || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const items = indexData.itemsByLibrary.get(libId);
  if (!items) {
    return res.status(404).json({ error: 'Library not found' });
  }

  const folderMap = new Map();
  const directItems = [];

  for (const item of items) {
    const fp = item.folderPath || '';
    if (prefix) {
      if (fp === prefix) {
        directItems.push(item);
        continue;
      }
      if (!fp.startsWith(prefix + '/')) continue;
      const remainder = fp.slice(prefix.length + 1);
      const nextSeg = remainder.split('/')[0];
      const childPath = `${prefix}/${nextSeg}`;
      if (!folderMap.has(childPath)) {
        folderMap.set(childPath, { name: nextSeg, path: childPath, items: [], latestMtime: 0 });
      }
      const entry = folderMap.get(childPath);
      entry.items.push(item);
      if (item.mtimeMs > entry.latestMtime) entry.latestMtime = item.mtimeMs;
    } else {
      if (!fp) {
        directItems.push(item);
        continue;
      }
      const nextSeg = fp.split('/')[0];
      if (!folderMap.has(nextSeg)) {
        folderMap.set(nextSeg, { name: nextSeg, path: nextSeg, items: [], latestMtime: 0 });
      }
      const entry = folderMap.get(nextSeg);
      entry.items.push(item);
      if (item.mtimeMs > entry.latestMtime) entry.latestMtime = item.mtimeMs;
    }
  }

  const folders = [...folderMap.values()].map((entry) => ({
    name: entry.name,
    path: entry.path,
    itemCount: entry.items.length,
    coverIds: pickCoverIds(entry.items, 4, entry.name.length * 97 + entry.items.length),
    latestMtime: entry.latestMtime,
  }));

  // If mostly date-prefixed names (e.g. 2023-09-01-event), sort newest-first, else natural ascending
  const dateLike = folders.filter((f) => /^\d{4}-\d{2}/.test(f.name)).length;
  if (folders.length > 0 && dateLike >= folders.length * 0.5) {
    folders.sort((a, b) => naturalCollator.compare(b.name, a.name));
  } else {
    folders.sort((a, b) => naturalCollator.compare(a.name, b.name));
  }

  directItems.sort((a, b) => naturalCollator.compare(a.fileName, b.fileName));

  res.json({
    libraryId: libId,
    prefix,
    folders,
    directItems: directItems.map(enrichItem),
  });
});

// All items in a specific folder in natural filename order (powers StripReader & "看整套")
app.get('/api/folder-items', (req, res) => {
  const libId = String(req.query.libraryId || '');
  const folderPath = String(req.query.folderPath || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const libItems = indexData.itemsByLibrary.get(libId);
  if (!libItems) {
    return res.status(404).json({ error: 'Library not found' });
  }
  const matched = libItems
    .filter((it) => (it.folderPath || '') === folderPath)
    .sort((a, b) => naturalCollator.compare(a.fileName, b.fileName))
    .map(enrichItem);

  res.json({
    libraryId: libId,
    folderPath,
    folderName: folderPath ? path.posix.basename(folderPath) : libId,
    items: matched,
  });
});

// Cached WebP thumbnail endpoint
app.get('/api/thumb/:id', async (req, res) => {
  const item = indexData.itemsById.get(req.params.id);
  if (!item) return res.status(404).end();
  if (item.type !== 'image') {
    return res.status(400).json({ error: 'Not an image' });
  }

  try {
    const result = await getOrCreateThumb(item, req.query.w);
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=604800');
    const stream = fs.createReadStream(result.path);
    res.on('close', () => stream.destroy());
    stream.on('error', () => {
      if (!res.headersSent) res.status(404).end();
    });
    stream.pipe(res);
  } catch (err) {
    console.error('[thumb] Error serving thumb:', err.message);
    if (!res.headersSent) res.status(500).end();
  }
});

// Full original media endpoint with HTTP Range support for videos
app.get('/api/media/:id', (req, res) => {
  const item = indexData.itemsById.get(req.params.id);
  if (!item) return res.status(404).end();

  let stat;
  try {
    stat = fs.statSync(item.fullPath);
  } catch {
    return res.status(404).end();
  }

  const contentType = MIME_MAP[item.ext] || 'application/octet-stream';
  const fileSize = stat.size;
  const range = req.headers.range;

  res.setHeader('Content-Type', contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, max-age=86400');

  if (req.query.download === '1') {
    const safeExt = /^[a-z0-9.]+$/i.test(item.ext) ? item.ext : '';
    const asciiFallback = `media${safeExt}`;
    const encodedName = encodeURIComponent(item.fileName);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedName}`
    );
  }

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
    if (!match || (!match[1] && !match[2])) {
      res.setHeader('Content-Range', `bytes */${fileSize}`);
      return res.status(416).end();
    }
    let start;
    let end;
    if (!match[1]) {
      // Suffix range: bytes=-500
      const suffix = parseInt(match[2], 10);
      if (!suffix || suffix <= 0) {
        res.setHeader('Content-Range', `bytes */${fileSize}`);
        return res.status(416).end();
      }
      start = Math.max(0, fileSize - suffix);
      end = fileSize - 1;
    } else {
      start = parseInt(match[1], 10);
      end = match[2] ? Math.min(parseInt(match[2], 10), fileSize - 1) : fileSize - 1;
    }
    if (start >= fileSize || start > end) {
      res.setHeader('Content-Range', `bytes */${fileSize}`);
      return res.status(416).end();
    }
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Content-Length': chunkSize,
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff',
      'Accept-Ranges': 'bytes',
    });
    const stream = fs.createReadStream(item.fullPath, { start, end });
    res.on('close', () => stream.destroy());
    stream.on('error', () => res.destroy());
    stream.pipe(res);
    return;
  }

  res.setHeader('Content-Length', fileSize);
  const stream = fs.createReadStream(item.fullPath);
  res.on('close', () => stream.destroy());
  stream.on('error', () => {
    if (!res.headersSent) res.status(404).end();
  });
  stream.pipe(res);
});

// Favorites
app.post('/api/favorites/toggle', (req, res) => {
  const id = String(req.body?.id || '').trim();
  if (!id || !indexData.itemsById.has(id)) {
    return res.status(404).json({ error: 'Item not found' });
  }
  let isFavorite;
  if (favorites.has(id)) {
    favorites.delete(id);
    isFavorite = false;
  } else {
    favorites.add(id);
    isFavorite = true;
  }
  saveFavorites(favorites);
  sampler.clear();
  res.json({ id, isFavorite, favoritesCount: favorites.size });
});

// Config update
app.put('/api/config', async (req, res) => {
  const prevRoot = config.rootDir;
  const prevIgnore = JSON.stringify(config.ignoreDirs);
  const prevLibPaths = JSON.stringify(config.libraries.map((l) => `${l.id}:${l.path}`));

  const incoming = req.body || {};
  const incomingRoot = incoming.rootDir !== undefined ? String(incoming.rootDir) : config.rootDir;
  const incomingLibs = Array.isArray(incoming.libraries) ? incoming.libraries : config.libraries;
  const incomingLibPaths = JSON.stringify(incomingLibs.map((l) => `${l.id}:${l.path}`));
  const triesToChangePaths = incomingRoot !== prevRoot || incomingLibPaths !== prevLibPaths;
  if (triesToChangePaths && !isDirectLocalRequest(req, config.port)) {
    return res.status(403).json({ error: '仅限电脑本机修改图库根目录或目录映射' });
  }
  const next = saveConfig({
    ...config,
    ...incoming,
    // Keep server port untouched via API for safety
    port: config.port,
  });
  config = next;

  const pathsChanged =
    prevRoot !== config.rootDir ||
    prevIgnore !== JSON.stringify(config.ignoreDirs) ||
    prevLibPaths !== JSON.stringify(config.libraries.map((l) => `${l.id}:${l.path}`));

  if (pathsChanged) {
    await runRescan();
    if (prevRoot !== config.rootDir) {
      setupRootWatcher();
    }
  } else {
    sampler.clear();
    configVersion += 1;
  }

  res.json({
    config,
    libraries: buildLibraryPayload(),
    totalItems: indexData.totalItems,
    rescanned: pathsChanged,
  });
});

// Manual rescan
app.post('/api/rescan', async (_req, res) => {
  await runRescan();
  res.json({
    libraries: buildLibraryPayload(),
    totalItems: indexData.totalItems,
    scanDurationMs: indexData.durationMs,
    scannedAt: indexData.scannedAt,
  });
});

const TMP_UPLOAD_DIR = path.join(DATA_DIR, 'tmp-uploads');
fs.mkdirSync(TMP_UPLOAD_DIR, { recursive: true });

const upload = multer({
  dest: TMP_UPLOAD_DIR,
  limits: {
    files: 100,
    fileSize: 200 * 1024 * 1024, // 200MB per file
  },
});

function sanitizeSegment(seg) {
  return String(seg || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\.+$/g, '')
    .trim();
}

function sanitizeFilename(rawName) {
  const base = path.basename(String(rawName || '').replace(/\\/g, '/'));
  const ext = path.extname(base).toLowerCase();
  if (!IMAGE_EXTS.has(ext) && !VIDEO_EXTS.has(ext)) return null;
  const stem = base
    .slice(0, base.length - ext.length)
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .trim()
    .slice(0, 120);
  return `${stem || 'upload'}${ext}`;
}

function resolveUniqueFilePath(dir, fileName) {
  const ext = path.extname(fileName);
  const stem = fileName.slice(0, fileName.length - ext.length);
  let candidate = path.join(dir, fileName);
  let i = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${stem}_${i}${ext}`);
    i += 1;
  }
  return candidate;
}

function moveFileSafe(src, dest) {
  try {
    fs.renameSync(src, dest);
  } catch (err) {
    if (err && err.code === 'EXDEV') {
      fs.copyFileSync(src, dest);
      fs.unlinkSync(src);
    } else {
      throw err;
    }
  }
}

// Multi-file upload into any library root, existing subfolder, or new subfolder
app.post('/api/upload', upload.array('files', 100), async (req, res) => {
  req.setTimeout(0);
  res.setTimeout(0);
  const files = Array.isArray(req.files) ? req.files : [];
  try {
    if (files.length === 0) {
      return res.status(400).json({ error: '请先选择要上传的图片或视频' });
    }

    const libraryId = String(req.body?.libraryId || '').trim();
    const lib =
      config.libraries.find((l) => l.id === libraryId) ||
      indexData.libraries.find((l) => l.id === libraryId);
    if (!lib) {
      return res.status(404).json({ error: '未找到目标图库' });
    }

    const libAbsPath = resolveLibraryAbsPath(config.rootDir, lib.path);
    if (!libAbsPath) {
      return res.status(400).json({ error: '目标图库路径无效' });
    }

    const rawSubPath = String(req.body?.subPath || '').replace(/\\/g, '/').trim();
    const subParts = rawSubPath ? rawSubPath.split('/').filter(Boolean) : [];
    for (const seg of subParts) {
      if (seg === '.' || seg === '..' || /[:\x00-\x1f]/.test(seg)) {
        return res.status(400).json({ error: '非法的子文件夹路径' });
      }
    }

    const rawNewFolder = String(req.body?.newFolder || '').trim();
    const safeNewFolder = rawNewFolder ? sanitizeSegment(rawNewFolder) : '';
    if (
      rawNewFolder &&
      (!safeNewFolder || safeNewFolder === '.' || safeNewFolder === '..' || rawNewFolder.includes('/') || rawNewFolder.includes('\\'))
    ) {
      return res.status(400).json({ error: '新建文件夹名称不合法' });
    }

    const allSegs = [...subParts];
    if (safeNewFolder) allSegs.push(safeNewFolder);

    const targetDir = allSegs.length > 0 ? path.resolve(libAbsPath, ...allSegs) : libAbsPath;
    if (!isInsideDir(targetDir, libAbsPath)) {
      return res.status(400).json({ error: '目标目录超出图库允许范围' });
    }

    fs.mkdirSync(targetDir, { recursive: true });

    let utf8Names = [];
    if (req.body?.fileNames) {
      try {
        const parsed = JSON.parse(req.body.fileNames);
        if (Array.isArray(parsed)) utf8Names = parsed.map((n) => String(n || ''));
      } catch {
        // ignore invalid metadata
      }
    }

    const savedFiles = [];
    let skippedCount = 0;

    for (let i = 0; i < files.length; i += 1) {
      const f = files[i];
      const rawName = utf8Names[i] || Buffer.from(f.originalname || '', 'latin1').toString('utf8');
      const cleanName = sanitizeFilename(rawName);
      if (!cleanName) {
        skippedCount += 1;
        continue;
      }
      const destPath = resolveUniqueFilePath(targetDir, cleanName);
      moveFileSafe(f.path, destPath);
      savedFiles.push(path.basename(destPath));
    }

    if (savedFiles.length === 0) {
      return res.status(400).json({ error: '没有支持的图片或视频文件（已跳过不支持的格式）' });
    }

    const skipRescan = req.body?.skipRescan === '1' || req.query?.skipRescan === '1';
    if (!skipRescan) {
      await runRescan();
    }

    res.json({
      ok: true,
      uploadedCount: savedFiles.length,
      skippedCount,
      libraryId: lib.id,
      targetSubPath: allSegs.join('/'),
      savedFiles,
      ...(skipRescan
        ? {}
        : {
            libraries: buildLibraryPayload(),
            totalItems: indexData.totalItems,
          }),
    });
  } catch (err) {
    console.error('[upload] Error:', err.message);
    res.status(500).json({ error: err.message || '上传失败' });
  } finally {
    // Ensure all temporary files are cleaned up
    for (const f of files) {
      try {
        if (f?.path && fs.existsSync(f.path)) fs.unlinkSync(f.path);
      } catch {
        // ignore
      }
    }
  }
});

// Helper to browse subdirectories for adding custom libraries (local direct access only)
app.get('/api/browse-dirs', (req, res) => {
  if (!isDirectLocalRequest(req, config.port)) {
    return res.status(403).json({ error: '仅限电脑本机浏览服务器目录' });
  }
  const requested = String(req.query.dir || config.rootDir || os.homedir()).trim();
  const resolved = path.resolve(requested);
  if (!fs.existsSync(resolved)) {
    return res.status(404).json({ error: 'Directory not found', dir: resolved });
  }
  try {
    const entries = fs.readdirSync(resolved, { withFileTypes: true });
    const dirs = entries
      .filter((e) => e.isDirectory())
      .map((e) => ({
        name: e.name,
        fullPath: path.join(resolved, e.name),
      }))
      .sort((a, b) => naturalCollator.compare(a.name, b.name));
    const parent = path.dirname(resolved);
    res.json({
      dir: resolved,
      parent: parent !== resolved ? parent : null,
      dirs,
    });
  } catch (err) {
    res.status(403).json({ error: err.message });
  }
});

// JSON error handler for Multer & API errors
app.use('/api', (err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    const msg =
      err.code === 'LIMIT_FILE_SIZE'
        ? '单个文件超过 200MB 限制'
        : err.code === 'LIMIT_FILE_COUNT'
        ? '单次最多上传 100 个文件'
        : `上传错误：${err.message}`;
    return res.status(400).json({ error: msg });
  }
  console.error('[api] Unhandled error:', err?.message || err);
  return res.status(500).json({ error: '服务器内部错误' });
});

// Static Vite build
const distDir = path.join(PROJECT_ROOT, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    if (req.method !== 'GET') return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const server = app.listen(config.port, '0.0.0.0', () => {
  const urls = getNetworkUrls(config.port);
  console.log('\n=== MuseWall Gallery Running ===');
  console.log(`  Local     : ${urls.local}`);
  for (const u of urls.tailscale) {
    console.log(`  Tailscale : ${u}`);
  }
  for (const u of urls.lan) {
    console.log(`  LAN       : ${u}`);
  }
  console.log(`  Root Dir  : ${config.rootDir}`);
  setupRootWatcher();
  void runRescan().then(() => {
    console.log(`  Indexed   : ${indexData.totalItems} media files\n`);
  });
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.log(`[server] MuseWall is already running on port ${config.port}. Exiting cleanly.`);
    process.exit(0);
  }
  console.error('[server] Failed to start:', err);
  process.exit(1);
});
