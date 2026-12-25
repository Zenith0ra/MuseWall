import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { DATA_DIR, ensureDataDir } from './config.mjs';

const INDEX_CACHE_PATH = path.join(DATA_DIR, 'index-cache.json');

export const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.bmp']);
export const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov']);

const DYNAMIC_ACCENTS = ['#f472b6', '#a78bfa', '#38bdf8', '#fb923c', '#34d399', '#facc15', '#f87171', '#2dd4bf'];

function normalizePathKey(p) {
  return path.resolve(p).replace(/\\/g, '/').toLowerCase();
}

function makeItemId(fullPath) {
  return crypto.createHash('sha1').update(normalizePathKey(fullPath)).digest('hex').slice(0, 16);
}

function makeDynamicId(relDir) {
  const hash = crypto.createHash('sha1').update(relDir.toLowerCase()).digest('hex').slice(0, 6);
  const slug = relDir
    .replace(/[\\/]+/g, '-')
    .replace(/[^\w\u4e00-\u9fa5-]/g, '')
    .toLowerCase()
    .slice(0, 20);
  return `auto-${slug || 'dir'}-${hash}`;
}

let memoryDimCache = null;

function loadDimCache() {
  if (memoryDimCache) return memoryDimCache;
  ensureDataDir();
  if (!fs.existsSync(INDEX_CACHE_PATH)) {
    memoryDimCache = new Map();
    return memoryDimCache;
  }
  try {
    const obj = JSON.parse(fs.readFileSync(INDEX_CACHE_PATH, 'utf8'));
    memoryDimCache = new Map(Object.entries(obj));
  } catch {
    memoryDimCache = new Map();
  }
  return memoryDimCache;
}

function saveDimCache(cacheMap) {
  ensureDataDir();
  memoryDimCache = cacheMap;
  const obj = Object.fromEntries(cacheMap.entries());
  const tmpPath = `${INDEX_CACHE_PATH}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(obj), 'utf8');
    fs.renameSync(tmpPath, INDEX_CACHE_PATH);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
    console.warn('[scanner] Failed to save index-cache.json:', err.message);
  }
}

export function resolveLibraryAbsPath(rootDir, libPath) {
  if (!libPath) return '';
  if (path.isAbsolute(libPath)) return path.resolve(libPath);
  return path.resolve(rootDir, libPath);
}

export function isInsideDir(filePath, dirPath) {
  const normFile = normalizePathKey(filePath);
  const normDir = normalizePathKey(dirPath).replace(/\/+$/, '');
  return normFile === normDir || normFile.startsWith(normDir + '/');
}

async function walkDirectoryAsync(dirPath, ignoreSet, onFile) {
  let entries;
  try {
    entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
  } catch (err) {
    console.warn(`[scanner] Cannot read directory ${dirPath}:`, err.message);
    return;
  }

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      if (ignoreSet.has(entry.name.toLowerCase())) continue;
      await walkDirectoryAsync(fullPath, ignoreSet, onFile);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (IMAGE_EXTS.has(ext) || VIDEO_EXTS.has(ext)) {
        await onFile(fullPath, entry.name, ext);
      }
    }
  }
}

export async function scanAllMediaAsync(config) {
  const startTime = Date.now();
  const ignoreSet = new Set((config.ignoreDirs || []).map((d) => d.toLowerCase()));
  const dimCache = loadDimCache();

  const configuredLibs = config.libraries
    .map((lib) => ({
      ...lib,
      absPath: resolveLibraryAbsPath(config.rootDir, lib.path),
      isAuto: false,
    }))
    .filter((lib) => Boolean(lib.absPath))
    .sort((a, b) => normalizePathKey(b.absPath).length - normalizePathKey(a.absPath).length);

  const libsMap = new Map();
  for (const lib of config.libraries) {
    libsMap.set(lib.id, { ...lib, isAuto: false });
  }

  const seenPaths = new Set();
  const itemsById = new Map();
  const itemsByLibrary = new Map();
  const uncachedItems = [];
  let cacheHits = 0;

  async function addLibraryItem(libObj, fullPath, fileName, ext) {
    const normFull = normalizePathKey(fullPath);
    if (seenPaths.has(normFull)) return;
    seenPaths.add(normFull);

    let stat;
    try {
      stat = await fs.promises.stat(fullPath);
    } catch {
      return;
    }

    const isVideo = VIDEO_EXTS.has(ext);
    let width = isVideo ? 1280 : 1000;
    let height = isVideo ? 720 : 1000;
    let needsMeta = false;

    if (!isVideo) {
      const cached = dimCache.get(normFull);
      if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size && cached.width > 0 && cached.height > 0) {
        width = cached.width;
        height = cached.height;
        cacheHits += 1;
      } else {
        needsMeta = true;
      }
    }

    const id = makeItemId(fullPath);
    const relToLib = path.relative(libObj.absPath, fullPath).replace(/\\/g, '/');
    const relDir = path.dirname(relToLib).replace(/\\/g, '/');
    const folderPath = relDir === '.' ? '' : relDir;
    const folderName = folderPath ? path.posix.basename(folderPath) : libObj.name;

    const rootRel = isInsideDir(fullPath, config.rootDir)
      ? path.relative(config.rootDir, fullPath).replace(/\\/g, '/')
      : relToLib;

    const item = {
      id,
      libraryId: libObj.id,
      relPath: rootRel,
      folderPath,
      folderName,
      fileName,
      ext,
      type: isVideo ? 'video' : 'image',
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      width,
      height,
      fullPath, // stripped before sending to client
    };

    itemsById.set(id, item);
    if (!itemsByLibrary.has(libObj.id)) itemsByLibrary.set(libObj.id, []);
    itemsByLibrary.get(libObj.id).push(item);

    if (needsMeta) {
      uncachedItems.push({ item, key: normFull });
    }
  }

  function findOrCreateLibrary(fullPath) {
    const rel = path.relative(config.rootDir, fullPath).replace(/\\/g, '/');
    const parts = rel.split('/').filter(Boolean);
    const isRootFile = parts.length <= 1;

    for (const lib of configuredLibs) {
      // Never let a configured root-level '.' library swallow nested subfolders
      if (!isRootFile && normalizePathKey(lib.absPath) === normalizePathKey(config.rootDir)) {
        continue;
      }
      if (isInsideDir(fullPath, lib.absPath)) {
        return lib;
      }
    }

    let bucketRel = isRootFile ? '' : parts[0];
    if (!isRootFile && parts[0]?.toLowerCase() === 'collections' && parts.length >= 3) {
      bucketRel = `${parts[0]}/${parts[1]}`;
    }

    const dynId = isRootFile ? 'root-media' : makeDynamicId(bucketRel);
    if (!libsMap.has(dynId)) {
      const absPath = isRootFile ? path.resolve(config.rootDir) : path.resolve(config.rootDir, bucketRel);
      const name = isRootFile ? '根目录' : path.posix.basename(bucketRel);
      const accent = DYNAMIC_ACCENTS[libsMap.size % DYNAMIC_ACCENTS.length];
      const newLib = {
        id: dynId,
        name,
        path: bucketRel || '.',
        absPath,
        weight: 25,
        accent,
        description: isRootFile ? '根目录下的媒体文件' : `自动发现的目录：${bucketRel}`,
        icon: 'folder',
        isAuto: true,
      };
      libsMap.set(dynId, newLib);
      if (!isRootFile) {
        configuredLibs.push(newLib);
        configuredLibs.sort((a, b) => normalizePathKey(b.absPath).length - normalizePathKey(a.absPath).length);
      }
    }
    return libsMap.get(dynId);
  }

  if (config.rootDir && fs.existsSync(config.rootDir)) {
    await walkDirectoryAsync(config.rootDir, ignoreSet, async (fullPath, fileName, ext) => {
      const lib = findOrCreateLibrary(fullPath);
      await addLibraryItem(lib, fullPath, fileName, ext);
    });
  }

  for (const lib of configuredLibs) {
    if (lib.isAuto) continue;
    if (!isInsideDir(lib.absPath, config.rootDir) && fs.existsSync(lib.absPath)) {
      await walkDirectoryAsync(lib.absPath, ignoreSet, async (fullPath, fileName, ext) => {
        await addLibraryItem(lib, fullPath, fileName, ext);
      });
    }
  }

  const allLibraries = [];
  for (const lib of libsMap.values()) {
    const items = itemsByLibrary.get(lib.id) || [];
    const folderSet = new Set(items.map((it) => it.folderPath).filter(Boolean));
    allLibraries.push({
      id: lib.id,
      name: lib.name,
      path: lib.path,
      weight: lib.weight,
      accent: lib.accent,
      description: lib.description,
      icon: lib.icon,
      isAuto: Boolean(lib.isAuto),
      itemCount: items.length,
      folderCount: folderSet.size,
    });
  }

  const durationMs = Date.now() - startTime;
  console.log(
    `[scanner] Fast walk indexed ${itemsById.size} media files across ${allLibraries.length} libraries in ${durationMs}ms (cache hits: ${cacheHits}, pending meta: ${uncachedItems.length})`
  );

  return {
    itemsById,
    itemsByLibrary,
    libraries: allLibraries,
    totalItems: itemsById.size,
    durationMs,
    scannedAt: Date.now(),
    dimCache,
    seenPaths,
    uncachedItems,
  };
}

export async function enrichDimensionsAsync(indexData, rootDir) {
  const { uncachedItems, dimCache, seenPaths } = indexData;
  if (!uncachedItems || uncachedItems.length === 0) {
    // Still prune stale entries if any
    if (rootDir && fs.existsSync(rootDir)) {
      let pruned = 0;
      for (const key of dimCache.keys()) {
        if (!seenPaths.has(key) && isInsideDir(key, rootDir)) {
          dimCache.delete(key);
          pruned += 1;
        }
      }
      if (pruned > 0) saveDimCache(dimCache);
    }
    return 0;
  }

  const t0 = Date.now();
  const CONCURRENCY = 16;
  let cursor = 0;
  let processed = 0;
  let okCount = 0;

  async function worker() {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= uncachedItems.length) break;

      const { item, key } = uncachedItems[idx];
      try {
        const meta = await sharp(item.fullPath, { failOn: 'none' }).metadata();
        if (meta?.width && meta?.height) {
          let w = meta.width;
          let h = meta.height;
          if (meta.orientation && meta.orientation >= 5 && meta.orientation <= 8) {
            [w, h] = [h, w];
          }
          item.width = w;
          item.height = h;
          dimCache.set(key, { mtimeMs: item.mtimeMs, size: item.size, width: w, height: h });
          okCount += 1;
        }
      } catch {
        // Keep default 1000x1000
        dimCache.set(key, { mtimeMs: item.mtimeMs, size: item.size, width: item.width, height: item.height });
      }

      processed += 1;
      if (processed % 1500 === 0) {
        saveDimCache(dimCache);
        console.log(`[scanner] Metadata progress: ${processed}/${uncachedItems.length}`);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, uncachedItems.length) }, () => worker()));

  if (rootDir && fs.existsSync(rootDir)) {
    for (const key of dimCache.keys()) {
      if (!seenPaths.has(key) && isInsideDir(key, rootDir)) {
        dimCache.delete(key);
      }
    }
  }
  saveDimCache(dimCache);

  const elapsed = Date.now() - t0;
  console.log(`[scanner] Enriched ${okCount}/${uncachedItems.length} image dimensions via sharp in ${elapsed}ms`);
  indexData.uncachedItems = [];
  indexData.durationMs += elapsed;
  return elapsed;
}

export function toPublicItem(item) {
  return {
    id: item.id,
    libraryId: item.libraryId,
    relPath: item.relPath,
    folderPath: item.folderPath,
    folderName: item.folderName,
    fileName: item.fileName,
    type: item.type,
    size: item.size,
    mtimeMs: item.mtimeMs,
    width: item.width,
    height: item.height,
  };
}
