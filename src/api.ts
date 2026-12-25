import type {
  AppConfig,
  BootstrapResponse,
  FeedResponse,
  FolderItemsResponse,
  FoldersResponse,
  LibraryInfo,
  MediaFilter,
} from './types';

export function thumbUrl(id: string, width = 520, mtimeMs?: number): string {
  const v = mtimeMs ? `&v=${Math.round(mtimeMs)}` : '';
  return `/api/thumb/${encodeURIComponent(id)}?w=${width}${v}`;
}

export function mediaUrl(id: string): string {
  return `/api/media/${encodeURIComponent(id)}`;
}

export function downloadUrl(id: string): string {
  return `/api/media/${encodeURIComponent(id)}?download=1`;
}

export function triggerMediaDownload(item: { id: string; fileName: string }): void {
  const a = document.createElement('a');
  a.href = downloadUrl(item.id);
  a.download = item.fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface AuthStatus {
  enabled: boolean;
  authenticated: boolean;
  isLocalDirect: boolean;
}

export async function fetchAuthStatus(): Promise<AuthStatus> {
  const res = await fetch('/api/auth/status');
  if (!res.ok) throw new Error('无法检查登录状态');
  return res.json();
}

export async function loginWithPassword(password: string): Promise<void> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.error || '密码不正确');
  }
}

export async function logoutSession(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST' });
}

export class ApiAuthError extends Error {
  constructor(message = '登录已过期，请重新输入密码') {
    super(message);
    this.name = 'ApiAuthError';
  }
}

async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, init);
  if (res.status === 401) {
    throw new ApiAuthError();
  }
  return res;
}

export async function updateAuthSettings(payload: {
  enabled: boolean;
  password?: string;
  currentPassword?: string;
}): Promise<{ ok: boolean; enabled: boolean }> {
  const res = await apiFetch('/api/auth/update', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || '更新密码失败');
  }
  return data;
}

export async function fetchBootstrap(): Promise<BootstrapResponse> {
  const res = await apiFetch('/api/bootstrap');
  if (!res.ok) throw new Error('无法加载图库配置');
  return res.json();
}

export async function fetchFeed(params: {
  scope: string;
  sort: string;
  seed: number;
  offset: number;
  limit?: number;
  type: MediaFilter;
  q?: string;
}): Promise<FeedResponse> {
  const sp = new URLSearchParams({
    scope: params.scope,
    sort: params.sort,
    seed: String(params.seed),
    offset: String(params.offset),
    limit: String(params.limit ?? 40),
    type: params.type,
  });
  if (params.q) sp.set('q', params.q);
  const res = await apiFetch(`/api/feed?${sp.toString()}`);
  if (!res.ok) throw new Error('加载图片流失败');
  return res.json();
}

export async function fetchLibraryFolders(libraryId: string, prefix = ''): Promise<FoldersResponse> {
  const sp = new URLSearchParams();
  if (prefix) sp.set('prefix', prefix);
  const res = await apiFetch(`/api/libraries/${encodeURIComponent(libraryId)}/folders?${sp.toString()}`);
  if (!res.ok) throw new Error('加载文件夹列表失败');
  return res.json();
}

export async function fetchFolderItems(libraryId: string, folderPath: string): Promise<FolderItemsResponse> {
  const sp = new URLSearchParams({ libraryId, folderPath });
  const res = await apiFetch(`/api/folder-items?${sp.toString()}`);
  if (!res.ok) throw new Error('加载套图失败');
  return res.json();
}

export async function toggleFavorite(id: string): Promise<{ id: string; isFavorite: boolean; favoritesCount: number }> {
  const res = await apiFetch('/api/favorites/toggle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  });
  if (!res.ok) throw new Error('收藏操作失败');
  return res.json();
}

export async function updateConfig(
  patch: Partial<AppConfig>
): Promise<{ config: AppConfig; libraries: LibraryInfo[]; totalItems: number; rescanned: boolean }> {
  const res = await apiFetch('/api/config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || '保存配置失败');
  return data;
}

export async function triggerRescan(): Promise<{
  libraries: LibraryInfo[];
  totalItems: number;
  scanDurationMs: number;
  scannedAt: number;
}> {
  const res = await apiFetch('/api/rescan', { method: 'POST' });
  if (!res.ok) throw new Error('重新扫描失败');
  return res.json();
}

export async function browseDirs(dir?: string): Promise<{
  dir: string;
  parent: string | null;
  dirs: { name: string; fullPath: string }[];
}> {
  const sp = new URLSearchParams();
  if (dir) sp.set('dir', dir);
  const res = await apiFetch(`/api/browse-dirs?${sp.toString()}`);
  if (!res.ok) throw new Error('读取目录失败');
  return res.json();
}
