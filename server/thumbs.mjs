import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { DATA_DIR, ensureDataDir } from './config.mjs';

export const MIME_MAP = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
};

export const THUMB_DIR = path.join(DATA_DIR, 'thumbs');

const MAX_CONCURRENCY = 4;
let activeJobs = 0;
const waitQueue = [];

function ensureThumbDir() {
  ensureDataDir();
  if (!fs.existsSync(THUMB_DIR)) {
    fs.mkdirSync(THUMB_DIR, { recursive: true });
  }
}

function runWithLimit(fn) {
  return new Promise((resolve, reject) => {
    const execute = async () => {
      activeJobs += 1;
      try {
        resolve(await fn());
      } catch (err) {
        reject(err);
      } finally {
        activeJobs -= 1;
        if (waitQueue.length > 0) {
          const next = waitQueue.shift();
          next();
        }
      }
    };
    if (activeJobs < MAX_CONCURRENCY) {
      execute();
    } else {
      waitQueue.push(execute);
    }
  });
}

const inFlight = new Map();

export function normalizeThumbWidth(raw) {
  const w = Number(raw);
  if (w >= 720) return 900;
  if (w > 0 && w <= 480) return 480;
  return 520;
}

export async function getOrCreateThumb(item, requestedWidth) {
  ensureThumbDir();
  const width = normalizeThumbWidth(requestedWidth);

  // Preserve animated GIFs directly
  if (item.ext === '.gif') {
    return { path: item.fullPath, contentType: 'image/gif', isOriginal: true };
  }

  const outPath = path.join(THUMB_DIR, `${item.id}_w${width}.webp`);
  if (fs.existsSync(outPath)) {
    try {
      const thumbStat = fs.statSync(outPath);
      if (thumbStat.size > 0 && thumbStat.mtimeMs >= item.mtimeMs) {
        return { path: outPath, contentType: 'image/webp', isOriginal: false };
      }
    } catch {
      // regenerate
    }
  }

  if (inFlight.has(outPath)) {
    await inFlight.get(outPath);
    if (fs.existsSync(outPath)) {
      return { path: outPath, contentType: 'image/webp', isOriginal: false };
    }
  }

  const job = runWithLimit(async () => {
    const tmpPath = `${outPath}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      await sharp(item.fullPath, { failOn: 'none' })
        .rotate()
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: 82 })
        .toFile(tmpPath);
      let renamed = false;
      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          fs.renameSync(tmpPath, outPath);
          renamed = true;
          break;
        } catch (err) {
          if ((err?.code === 'EPERM' || err?.code === 'EBUSY') && attempt < 3) {
            await new Promise((r) => setTimeout(r, 40 * (attempt + 1)));
          } else {
            throw err;
          }
        }
      }
      return renamed;
    } catch (err) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // ignore
      }
      console.warn(`[thumbs] Failed to generate thumb for ${item.fileName}:`, err.message);
      return false;
    }
  });

  inFlight.set(outPath, job);
  try {
    const ok = await job;
    if (ok && fs.existsSync(outPath)) {
      return { path: outPath, contentType: 'image/webp', isOriginal: false };
    }
  } finally {
    inFlight.delete(outPath);
  }

  // Fallback to original file
  const fallbackMime = MIME_MAP[item.ext] || 'application/octet-stream';

  return { path: item.fullPath, contentType: fallbackMime, isOriginal: true };
}
