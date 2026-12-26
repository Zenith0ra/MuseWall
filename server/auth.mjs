import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { DATA_DIR, ensureDataDir } from './config.mjs';

const scryptAsync = promisify(crypto.scrypt);

const AUTH_PATH = path.join(DATA_DIR, 'auth.json');
const COOKIE_NAME = 'musewall_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_FAILS = 8;
const LOCK_MS = 15 * 60 * 1000; // 15 minutes
const MAX_TRACKED_CLIENTS = 1000;

let state = null;
const failTracker = new Map();

function hashPasswordSync(password, salt) {
  return crypto.scryptSync(String(password), String(salt), 64).toString('hex');
}

async function hashPasswordAsync(password, salt) {
  const buf = await scryptAsync(String(password), String(salt), 64);
  return buf.toString('hex');
}

function defaultState() {
  const envPw = String(process.env.MUSEWALL_PASSWORD || '').trim();
  const sessionSecret = crypto.randomBytes(32).toString('hex');
  if (envPw) {
    const salt = crypto.randomBytes(16).toString('hex');
    return {
      enabled: true,
      salt,
      passwordHash: hashPasswordSync(envPw, salt),
      sessionSecret,
      bypassLocalhost: true,
    };
  }
  return {
    enabled: false,
    salt: '',
    passwordHash: '',
    sessionSecret,
    bypassLocalhost: true,
  };
}

export function loadAuth() {
  ensureDataDir();
  if (!fs.existsSync(AUTH_PATH)) {
    state = defaultState();
    saveAuth(state);
    return state;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(AUTH_PATH, 'utf8'));
    const hadSecret = Boolean(raw?.sessionSecret);
    state = {
      enabled: Boolean(raw?.enabled && raw?.salt && raw?.passwordHash),
      salt: String(raw?.salt || ''),
      passwordHash: String(raw?.passwordHash || ''),
      sessionSecret: String(raw?.sessionSecret || crypto.randomBytes(32).toString('hex')),
      bypassLocalhost: raw?.bypassLocalhost !== false,
    };
    if (!hadSecret) {
      saveAuth(state);
    }
    return state;
  } catch {
    state = defaultState();
    saveAuth(state);
    return state;
  }
}

function saveAuth(next) {
  ensureDataDir();
  const tmpPath = `${AUTH_PATH}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(tmpPath, AUTH_PATH);
  state = next;
}

export function getAuthState() {
  if (!state) return loadAuth();
  return state;
}

export async function setPassword(newPassword) {
  const pw = String(newPassword || '');
  if (pw.length < 4) {
    throw new Error('密码至少需要 4 个字符');
  }
  const current = getAuthState();
  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = await hashPasswordAsync(pw, salt);
  const next = {
    enabled: true,
    salt,
    passwordHash,
    // Rotate session secret so old sessions are invalidated on password change
    sessionSecret: crypto.randomBytes(32).toString('hex'),
    bypassLocalhost: current.bypassLocalhost !== false,
  };
  saveAuth(next);
  return next;
}

export function disableAuth() {
  const current = getAuthState();
  const next = {
    ...current,
    enabled: false,
  };
  saveAuth(next);
  return next;
}

export async function verifyPassword(password) {
  const cur = getAuthState();
  if (!cur.enabled || !cur.salt || !cur.passwordHash) return false;
  const candidate = Buffer.from(await hashPasswordAsync(password, cur.salt), 'hex');
  const expected = Buffer.from(cur.passwordHash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

function parseCookies(header) {
  const map = {};
  if (!header) return map;
  for (const part of String(header).split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      map[k] = decodeURIComponent(v);
    } catch {
      map[k] = v;
    }
  }
  return map;
}

function signPayload(payloadB64, secret) {
  return crypto.createHmac('sha256', secret).update(payloadB64).digest('hex');
}

function isHttpsRequest(req) {
  return String(req?.headers?.['x-forwarded-proto'] || '').toLowerCase() === 'https';
}

export function createSessionCookie(req) {
  const cur = getAuthState();
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + SESSION_TTL_MS })).toString('base64url');
  const sig = signPayload(payload, cur.sessionSecret);
  const token = `${payload}.${sig}`;
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${isHttpsRequest(req) ? '; Secure' : ''}`;
}

export function clearSessionCookie(req) {
  return `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${isHttpsRequest(req) ? '; Secure' : ''}`;
}

export function isLoopbackAddress(addr) {
  const s = String(addr || '');
  return s === '127.0.0.1' || s === '::1' || s === '::ffff:127.0.0.1';
}

export function isDirectLocalRequest(req, port) {
  if (!isLoopbackAddress(req.socket?.remoteAddress)) return false;

  const host = String(req.headers?.host || '').toLowerCase();
  const allowedHosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
  if (!allowedHosts.has(host)) return false;

  // Any proxy header means the request arrived through Tailscale Funnel / Serve / reverse proxy
  if (
    req.headers['x-forwarded-for'] ||
    req.headers['x-forwarded-host'] ||
    req.headers['tailscale-funnel-request'] ||
    req.headers['tailscale-user-login'] ||
    req.headers.forwarded
  ) {
    return false;
  }

  return true;
}

export function isAuthenticated(req, port) {
  const cur = getAuthState();
  if (!cur.enabled) return true;
  if (cur.bypassLocalhost && isDirectLocalRequest(req, port)) return true;

  const cookies = parseCookies(req.headers?.cookie);
  const token = cookies[COOKIE_NAME];
  if (!token) return false;

  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return false;
  const payloadB64 = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expected = signPayload(payloadB64, cur.sessionSecret);
  if (sig.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(sig, 'utf8'), Buffer.from(expected, 'utf8'))) return false;

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    return Number(payload?.exp) > Date.now();
  } catch {
    return false;
  }
}

function getClientKey(req) {
  const remote = String(req.socket?.remoteAddress || 'unknown');
  if (isLoopbackAddress(remote) && req.headers?.['x-forwarded-for']) {
    const hops = String(req.headers['x-forwarded-for'])
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (let i = hops.length - 1; i >= 0; i -= 1) {
      if (!isLoopbackAddress(hops[i])) return hops[i];
    }
    if (hops.length > 0) return hops[hops.length - 1];
  }
  return remote;
}

function pruneFailTracker(now) {
  for (const [k, entry] of failTracker) {
    if (entry.lockUntil && entry.lockUntil <= now) {
      failTracker.delete(k);
    } else if (!entry.lockUntil && entry.updatedAt && now - entry.updatedAt > LOCK_MS) {
      failTracker.delete(k);
    }
  }
  while (failTracker.size >= MAX_TRACKED_CLIENTS) {
    const oldest = failTracker.keys().next().value;
    if (oldest === undefined) break;
    failTracker.delete(oldest);
  }
}

export function checkRateLimit(req) {
  const key = getClientKey(req);
  const now = Date.now();
  const entry = failTracker.get(key);
  if (!entry) return { allowed: true, retryAfterSec: 0 };
  if (entry.lockUntil && entry.lockUntil > now) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.lockUntil - now) / 1000) };
  }
  if (entry.lockUntil && entry.lockUntil <= now) {
    failTracker.delete(key);
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordFailure(req) {
  const key = getClientKey(req);
  const now = Date.now();
  let entry = failTracker.get(key);
  if (!entry) {
    pruneFailTracker(now);
    entry = { count: 0, lockUntil: 0, updatedAt: now };
  }
  entry.count += 1;
  entry.updatedAt = now;
  if (entry.count >= MAX_FAILS) {
    entry.lockUntil = now + LOCK_MS;
    entry.count = 0;
  }
  failTracker.set(key, entry);
}

export function clearFailures(req) {
  failTracker.delete(getClientKey(req));
}
