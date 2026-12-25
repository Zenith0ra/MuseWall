// Seeded PRNG (mulberry32)
export function createRng(seed) {
  let a = (Number(seed) >>> 0) || 1;
  return function rng() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleInPlace(arr, rng) {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildLibrarySequence(items, rng, equalizeSubfolders) {
  if (!equalizeSubfolders || items.length <= 1) {
    return shuffleInPlace([...items], rng);
  }

  const byFolder = new Map();
  for (const item of items) {
    const key = item.folderPath || '__root__';
    if (!byFolder.has(key)) byFolder.set(key, []);
    byFolder.get(key).push(item);
  }

  if (byFolder.size <= 1) {
    return shuffleInPlace([...items], rng);
  }

  const buckets = [];
  for (const arr of byFolder.values()) {
    buckets.push({
      items: shuffleInPlace([...arr], rng),
      idx: 0,
    });
  }

  const result = [];
  while (buckets.length > 0) {
    const pick = Math.floor(rng() * buckets.length);
    const bucket = buckets[pick];
    result.push(bucket.items[bucket.idx]);
    bucket.idx += 1;
    if (bucket.idx >= bucket.items.length) {
      const last = buckets.length - 1;
      buckets[pick] = buckets[last];
      buckets.pop();
    }
  }
  return result;
}

export class FeedSampler {
  constructor(maxEntries = 10) {
    this.maxEntries = maxEntries;
    this.cache = new Map();
  }

  clear() {
    this.cache.clear();
  }

  getCachedOrBuild(key, builder) {
    if (this.cache.has(key)) {
      const value = this.cache.get(key);
      // refresh LRU order
      this.cache.delete(key);
      this.cache.set(key, value);
      return value;
    }
    const built = builder();
    this.cache.set(key, built);
    if (this.cache.size > this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      this.cache.delete(oldestKey);
    }
    return built;
  }

  sampleWeightedHome({ seed, libraries, itemsByLibrary, equalizeSubfolders, filterFn }) {
    const rng = createRng(seed);
    const active = [];

    for (const lib of libraries) {
      const w = Number(lib.weight) || 0;
      if (w <= 0) continue;
      const raw = itemsByLibrary.get(lib.id) || [];
      const filtered = filterFn ? raw.filter(filterFn) : raw;
      if (filtered.length === 0) continue;
      active.push({
        id: lib.id,
        weight: w,
        queue: buildLibrarySequence(filtered, rng, equalizeSubfolders),
        idx: 0,
      });
    }

    const result = [];
    while (active.length > 0) {
      let totalWeight = 0;
      for (const a of active) totalWeight += a.weight;

      let r = rng() * totalWeight;
      let chosenIdx = active.length - 1;
      for (let i = 0; i < active.length; i += 1) {
        r -= active[i].weight;
        if (r <= 0) {
          chosenIdx = i;
          break;
        }
      }

      const chosen = active[chosenIdx];
      result.push(chosen.queue[chosen.idx]);
      chosen.idx += 1;
      if (chosen.idx >= chosen.queue.length) {
        active.splice(chosenIdx, 1);
      }
    }

    return result;
  }

  sampleRandomList({ seed, items, equalizeSubfolders }) {
    const rng = createRng(seed);
    return buildLibrarySequence(items, rng, equalizeSubfolders);
  }
}

export function computeEffectivePercentages(libraries) {
  let totalWeight = 0;
  for (const lib of libraries) {
    if (lib.itemCount > 0 && lib.weight > 0) {
      totalWeight += lib.weight;
    }
  }
  const map = new Map();
  for (const lib of libraries) {
    if (totalWeight <= 0 || lib.itemCount === 0 || lib.weight <= 0) {
      map.set(lib.id, 0);
    } else {
      map.set(lib.id, Math.round((lib.weight / totalWeight) * 1000) / 10);
    }
  }
  return map;
}
