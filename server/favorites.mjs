import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, ensureDataDir } from './config.mjs';

const FAVORITES_PATH = path.join(DATA_DIR, 'favorites.json');

export function loadFavorites() {
  ensureDataDir();
  if (!fs.existsSync(FAVORITES_PATH)) return new Set();
  try {
    const data = JSON.parse(fs.readFileSync(FAVORITES_PATH, 'utf8'));
    const ids = Array.isArray(data?.ids) ? data.ids : [];
    return new Set(ids.map((id) => String(id)));
  } catch {
    return new Set();
  }
}

export function saveFavorites(favSet) {
  ensureDataDir();
  try {
    fs.writeFileSync(FAVORITES_PATH, JSON.stringify({ ids: [...favSet] }, null, 2), 'utf8');
  } catch (err) {
    console.error('[favorites] Failed to save favorites.json:', err.message);
  }
}
