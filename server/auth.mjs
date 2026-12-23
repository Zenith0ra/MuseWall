import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, ensureDataDir } from './config.mjs';

const AUTH_PATH = path.join(DATA_DIR, 'auth.json');
const COOKIE_NAME = 'musewall_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_FAILS = 8;
const LOCK_MS = 15 * 60 * 1000; // 15 minutes

let state = null;
const failTracker = new Map();

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), String(salt), 64).toString('hex');
}

function defaultState() {
  const envPw = String(process.env.MUSEWALL_PASSWORD || '').trim();
  const sessionSecret = crypto.randomBytes(32).toString('hex');
  if (envPw) {
    const salt = crypto.randomBytes(16).toString('hex');
    return {
      enabled: true,
      salt,
      passwordHash: hashPassword(envPw, salt),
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
    state = {
      enabled: Boolean(raw?.enabled && raw?.salt && raw?.passwordHash),
      salt: String(raw?.salt || ''),
      passwordHash: String(raw?.passwordHash || ''),
      sessionSecret: String(raw?.sessionSecret || crypto.randomBytes(32).toString('hex')),
      bypassLocalhost: raw?.bypassLocalhost !== false,
    };
    return state;
  } catch {
    state = defaultState();
    saveAuth(state);
    return state;
  }
}

function saveAuth(next) {
  ensureDataDir();
  fs.writeFileSync(AUTH_PATH, JSON.stringify(next, null, 2), 'utf8');
  state = next;
}

export function getAuthState() {
  if (!state) return loadAuth();
  return state;
}

export function setPassword(newPassword) {
  const pw = String(newPassword || '');
  if (pw.length < 4) {
    throw new Error('密码至少需要 4 个字符');
  }
  const current = getAuthState();
  const salt = crypto.randomBytes(16).toString('hex');
  const next = {
    enabled: true,
    salt,
    passwordHash: hashPassword(pw, salt),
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

export function verifyPassword(password) {
  const cur = getAuthState();
  if (!cur.enabled || !cur.salt || !cur.passwordHash) return false;
  const candidate = Buffer.from(hashPassword(password, cur.salt), 'hex');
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
    map[k] = decodeURIComponent(v);
  }
  return map;
}

function signPayload(payloadB64, secret) {
  return crypto.createHmac('sha256', secret).update(payloadB64).digest('hex');
}

export function createSessionCookie(req) {
  const cur = getAuthState();
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + SESSION_TTL_MS })).toString('base64url');
  const sig = signPayload(payload, cur.sessionSecret);
  const token = `${payload}.${sig}`;
  const isHttps = String(req?.headers?.['x-forwarded-proto'] || '').toLowerCase() === 'https';
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${isHttps ? '; Secure' : ''}`;
}

export function clearSessionCookie() {
  return `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}

export function isDirectLocalRequest(req, port) {
  const remote = String(req.socket?.remoteAddress || '');
  const isLoopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
  if (!isLoopback) return false;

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
  const fwd = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || String(req.socket?.remoteAddress || 'unknown');
}

export function checkRateLimit(req) {
  const key = getClientKey(req);
  const entry = failTracker.get(key);
  if (!entry) return { allowed: true, retryAfterSec: 0 };
  if (entry.lockUntil && entry.lockUntil > Date.now()) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.lockUntil - Date.now()) / 1000) };
  }
  if (entry.lockUntil && entry.lockUntil <= Date.now()) {
    failTracker.delete(key);
    return { allowed: true, retryAfterSec: 0 };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordFailure(req) {
  const key = getClientKey(req);
  const entry = failTracker.get(key) || { count: 0, lockUntil: 0 };
  entry.count += 1;
  if (entry.count >= MAX_FAILS) {
    entry.lockUntil = Date.now() + LOCK_MS;
    entry.count = 0;
  }
  failTracker.set(key, entry);
}

export function clearFailures(req) {
  failTracker.delete(getClientKey(req));
}
