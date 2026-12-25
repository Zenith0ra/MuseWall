import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  FolderPlus,
  FolderSearch,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { browseDirs, triggerRescan, updateAuthSettings } from '../api';
import type { AppConfig, HomeMode, LibraryConfig, LibraryInfo, NetworkUrls } from '../types';

interface SettingsViewProps {
  config: AppConfig;
  libraries: LibraryInfo[];
  networkUrls: NetworkUrls;
  totalItems: number;
  scanDurationMs: number;
  authEnabled?: boolean;
  isLocalDirect?: boolean;
  onAuthChanged?: (enabled: boolean) => void;
  onLogout?: () => Promise<void>;
  onSaveConfig: (patch: Partial<AppConfig>) => Promise<void>;
  onRescanned: (data: { libraries: LibraryInfo[]; totalItems: number; scanDurationMs: number }) => void;
}

const ACCENT_CHOICES = ['#f472b6', '#a78bfa', '#38bdf8', '#facc15', '#fb923c', '#2dd4bf', '#4ade80', '#f87171'];

function toDraftLibs(libraries: LibraryInfo[]): LibraryConfig[] {
  return libraries.map((l) => ({
    id: l.id,
    name: l.name,
    path: l.path,
    weight: l.weight,
    accent: l.accent,
    description: l.description,
    icon: l.icon,
  }));
}

export function SettingsView({
  config,
  libraries,
  networkUrls,
  totalItems,
  scanDurationMs,
  authEnabled = false,
  isLocalDirect = true,
  onAuthChanged,
  onLogout,
  onSaveConfig,
  onRescanned,
}: SettingsViewProps) {
  const [tab, setTab] = useState<'weights' | 'libraries'>('weights');
  const [draftLibs, setDraftLibs] = useState<LibraryConfig[]>(() => toDraftLibs(libraries));
  const [homeMode, setHomeMode] = useState<HomeMode>(config.homeMode);
  const [pinnedLibraryId, setPinnedLibraryId] = useState(config.pinnedLibraryId);
  const [equalizeSubfolders, setEqualizeSubfolders] = useState(config.equalizeSubfolders);
  const [activePreset, setActivePreset] = useState(config.activePreset);
  const [ignoreText, setIgnoreText] = useState(config.ignoreDirs.join(', '));
  const [rootDir, setRootDir] = useState(config.rootDir);

  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [rescanning, setRescanning] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwStatus, setPwStatus] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  const handleUpdatePassword = async () => {
    if (!newPassword || newPassword.length < 4) {
      setPwStatus('请输入至少 4 位新密码');
      return;
    }
    if (authEnabled && !isLocalDirect && !currentPassword) {
      setPwStatus('远程修改密码请先输入当前密码');
      return;
    }
    setPwBusy(true);
    setPwStatus('');
    try {
      await updateAuthSettings({
        enabled: true,
        password: newPassword,
        ...(authEnabled && !isLocalDirect ? { currentPassword } : {}),
      });
      setCurrentPassword('');
      setNewPassword('');
      onAuthChanged?.(true);
      setPwStatus('✓ 密码已更新（其他设备需重新登录）');
    } catch (err) {
      setPwStatus(err instanceof Error ? err.message : '更新失败');
    } finally {
      setPwBusy(false);
    }
  };

  // Folder picker state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerDir, setPickerDir] = useState(config.rootDir);
  const [pickerParent, setPickerParent] = useState<string | null>(null);
  const [pickerDirs, setPickerDirs] = useState<{ name: string; fullPath: string }[]>([]);

  // Sync draft state when external config/libraries change (e.g. after save or rescan)
  useEffect(() => {
    setDraftLibs(toDraftLibs(libraries));
    setHomeMode(config.homeMode);
    setPinnedLibraryId(config.pinnedLibraryId);
    setEqualizeSubfolders(config.equalizeSubfolders);
    setActivePreset(config.activePreset);
    setIgnoreText(config.ignoreDirs.join(', '));
    setRootDir(config.rootDir);
  }, [config, libraries]);

  const itemCountById = useMemo(() => {
    const m = new Map<string, number>();
    libraries.forEach((l) => m.set(l.id, l.itemCount));
    return m;
  }, [libraries]);

  const effectivePercents = useMemo(() => {
    let totalW = 0;
    for (const l of draftLibs) {
      const cnt = itemCountById.get(l.id) ?? 1;
      if (cnt > 0 && l.weight > 0) totalW += l.weight;
    }
    const m = new Map<string, number>();
    for (const l of draftLibs) {
      const cnt = itemCountById.get(l.id) ?? 1;
      m.set(l.id, totalW > 0 && cnt > 0 && l.weight > 0 ? Math.round((l.weight / totalW) * 1000) / 10 : 0);
    }
    return m;
  }, [draftLibs, itemCountById]);

  const openPicker = async (dir?: string) => {
    setPickerOpen(true);
    try {
      const res = await browseDirs(dir || rootDir);
      setPickerDir(res.dir);
      setPickerParent(res.parent);
      setPickerDirs(res.dirs);
    } catch {
      // ignore
    }
  };

  const applyPreset = (presetId: string) => {
    const preset = config.presets.find((p) => p.id === presetId);
    if (!preset) return;
    setActivePreset(presetId);
    setSavedNotice(false);
    setDraftLibs((prev) =>
      prev.map((l) => {
        if (Object.prototype.hasOwnProperty.call(preset.weights, l.id)) {
          return { ...l, weight: preset.weights[l.id] };
        }
        if (Object.prototype.hasOwnProperty.call(preset.weights, '*')) {
          return { ...l, weight: preset.weights['*'] };
        }
        return l;
      })
    );
  };

  const updateLib = (id: string, patch: Partial<LibraryConfig>) => {
    setActivePreset('custom');
    setSavedNotice(false);
    setDraftLibs((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const addLibrary = (folderPath?: string) => {
    const pathStr = folderPath || '';
    const baseName = pathStr ? pathStr.split(/[\\/]/).filter(Boolean).pop() || '新图库' : '新图库';
    const newLib: LibraryConfig = {
      id: `custom-${Date.now().toString(36)}`,
      name: baseName,
      path: pathStr,
      weight: 0,
      accent: ACCENT_CHOICES[draftLibs.length % ACCENT_CHOICES.length],
      description: '',
      icon: 'folder',
    };
    setDraftLibs((prev) => [...prev, newLib]);
    setPickerOpen(false);
    setSavedNotice(false);
  };

  const removeLibrary = (id: string) => {
    setDraftLibs((prev) => prev.filter((l) => l.id !== id));
    setSavedNotice(false);
  };

  const handleSave = async () => {
    setSaving(true);
    setSavedNotice(false);
    setSaveError('');
    try {
      const effectivePinned =
        homeMode === 'library' ? pinnedLibraryId || draftLibs[0]?.id || '' : pinnedLibraryId;
      await onSaveConfig({
        rootDir,
        homeMode,
        pinnedLibraryId: effectivePinned,
        equalizeSubfolders,
        activePreset,
        ignoreDirs: ignoreText
          .split(/[,，\n]/)
          .map((s) => s.trim())
          .filter(Boolean),
        // Exclude auto-discovered '.' root-media placeholder so it doesn't freeze subfolder auto-discovery
        libraries: draftLibs.filter((l) => l.path.trim() && !(l.id === 'root-media' && l.path.trim() === '.')),
      });
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2600);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const handleRescan = async () => {
    setRescanning(true);
    setSaveError('');
    try {
      const res = await triggerRescan();
      onRescanned(res);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '重新扫描失败');
    } finally {
      setRescanning(false);
    }
  };

  const copyUrl = (url: string) => {
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedUrl(url);
    setTimeout(() => setCopiedUrl(''), 1800);
  };

  return (
    <div className="max-w-3xl mx-auto space-y-5 pb-6">
      {/* Page Title & Action */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <Sliders className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold leading-tight">权重与图库设置</h1>
            <p className="text-[11px] mt-0.5 tabular-nums" style={{ color: 'var(--text-dim)' }}>
              已索引 {totalItems} 项媒体 · 上次扫描耗时 {scanDurationMs}ms
            </p>
          </div>
        </div>

        <button
          onClick={handleSave}
          disabled={saving}
          className="flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-black transition-all cursor-pointer disabled:opacity-60 active:scale-95"
        >
          {savedNotice ? (
            <>
              <Check className="w-3.5 h-3.5" />
              已保存并生效
            </>
          ) : saving ? (
            '保存中…'
          ) : (
            '保存并应用'
          )}
        </button>
      </div>
      {saveError && (
        <p className="text-xs text-rose-400 px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/20">
          {saveError}
        </p>
      )}

      {/* Sub-tabs */}
      <div className="flex gap-2 border-b" style={{ borderColor: 'var(--border)' }}>
        <button
          onClick={() => setTab('weights')}
          className={`pb-2.5 px-3 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
            tab === 'weights' ? 'border-amber-400' : 'border-transparent opacity-60 hover:opacity-100'
          }`}
        >
          权重与首页
        </button>
        <button
          onClick={() => setTab('libraries')}
          className={`pb-2.5 px-3 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
            tab === 'libraries' ? 'border-amber-400' : 'border-transparent opacity-60 hover:opacity-100'
          }`}
        >
          图库与目录管理
        </button>
      </div>

      {/* Content */}
      <div className="space-y-5">
        {tab === 'weights' ? (
          <>
            {/* Presets */}
            <div className="space-y-2">
              <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>一键场景预设</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {config.presets.map((preset) => (
                  <button
                    key={preset.id}
                    onClick={() => applyPreset(preset.id)}
                    className="text-left p-3 rounded-2xl border transition-all cursor-pointer"
                    style={{
                      borderColor: activePreset === preset.id ? 'var(--accent)' : 'var(--border)',
                      background: activePreset === preset.id ? 'var(--accent-soft)' : 'var(--bg-chip)',
                    }}
                  >
                    <p className="text-xs font-semibold">{preset.name}</p>
                    <p className="text-[10px] mt-0.5 line-clamp-2" style={{ color: 'var(--text-dim)' }}>
                      {preset.description}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            {/* Stacked Probability Bar */}
            <div className="space-y-1.5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 text-xs">
                <span style={{ color: 'var(--text-muted)' }}>首页出现概率分布预览</span>
                <span className="text-[11px]" style={{ color: 'var(--text-dim)' }}>
                  权重 0 = 首页隐藏（仍可在图库中进入）
                </span>
              </div>
              <div
                className="h-3.5 w-full rounded-full overflow-hidden flex bg-white/5 border"
                style={{ borderColor: 'var(--border)' }}
              >
                {draftLibs.map((lib) => {
                  const pct = effectivePercents.get(lib.id) || 0;
                  if (pct <= 0) return null;
                  return (
                    <div
                      key={lib.id}
                      style={{ width: `${pct}%`, background: lib.accent }}
                      title={`${lib.name}: ${pct}%`}
                      className="h-full transition-all duration-300"
                    />
                  );
                })}
              </div>
            </div>

            {/* Sliders */}
            <div className="space-y-2.5">
              {draftLibs.map((lib) => {
                const pct = effectivePercents.get(lib.id) || 0;
                const cnt = itemCountById.get(lib.id) ?? 0;
                return (
                  <div
                    key={lib.id}
                    className="p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4"
                    style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}
                  >
                    <div className="flex items-center gap-2.5 sm:w-48 shrink-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: lib.accent }} />
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-medium truncate">{lib.name}</p>
                        <p className="text-[10px] tabular-nums" style={{ color: 'var(--text-dim)' }}>
                          {cnt} 项
                        </p>
                      </div>
                    </div>

                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={lib.weight}
                      onChange={(e) => updateLib(lib.id, { weight: Number(e.target.value) })}
                      className="weight-slider flex-1"
                      style={{ ['--thumb-color' as string]: lib.accent }}
                    />

                    <div className="flex items-center justify-between sm:justify-end gap-2 sm:w-28 shrink-0 text-xs tabular-nums">
                      <span style={{ color: 'var(--text-muted)' }}>权重 {lib.weight}</span>
                      <span
                        className="px-2 py-0.5 rounded-full font-semibold"
                        style={{
                          background: pct > 0 ? `${lib.accent}26` : 'var(--bg-chip-hover)',
                          color: pct > 0 ? lib.accent : 'var(--text-dim)',
                        }}
                      >
                        {pct}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Equalize toggle & Home mode */}
            <div className="grid sm:grid-cols-2 gap-3 pt-1">
              <label
                className="p-3.5 rounded-2xl border flex items-start gap-3 cursor-pointer"
                style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}
              >
                <input
                  type="checkbox"
                  checked={equalizeSubfolders}
                  onChange={(e) => {
                    setEqualizeSubfolders(e.target.checked);
                    setSavedNotice(false);
                  }}
                  className="mt-0.5 accent-amber-400"
                />
                <div>
                  <p className="text-xs font-semibold">子文件夹均衡抽样</p>
                  <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-dim)' }}>
                    避免单个几百张的大文件夹霸屏，让每个小相册都有公平出场机会
                  </p>
                </div>
              </label>

              <div
                className="p-3.5 rounded-2xl border space-y-2"
                style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}
              >
                <p className="text-xs font-semibold">打开网页时的默认首页</p>
                <select
                  value={homeMode}
                  onChange={(e) => {
                    setHomeMode(e.target.value as HomeMode);
                    setSavedNotice(false);
                  }}
                  className="w-full text-xs px-2.5 py-2 rounded-lg border outline-none"
                  style={{ background: 'var(--bg-chip)', borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                >
                  <option value="discovery">加权随机发现展板（推荐）</option>
                  <option value="hub">全部图库封面展厅</option>
                  <option value="library">直接进入指定图库</option>
                </select>
                {homeMode === 'library' && (
                  <select
                    value={pinnedLibraryId || draftLibs[0]?.id || ''}
                    onChange={(e) => {
                      setPinnedLibraryId(e.target.value);
                      setSavedNotice(false);
                    }}
                    className="w-full text-xs px-2.5 py-2 rounded-lg border outline-none"
                    style={{ background: 'var(--bg-chip)', borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                  >
                    {draftLibs.map((l) => (
                      <option key={l.id} value={l.id}>{l.name}</option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Mobile / Tailscale Access URLs */}
            <div
              className="p-4 rounded-2xl border space-y-2.5"
              style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}
            >
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Smartphone className="w-4 h-4 text-emerald-400" />
                手机 / 平板访问地址（Tailscale & 局域网）
              </div>
              <div className="space-y-1.5">
                {[
                  ...networkUrls.tailscale.map((u) => ({ label: 'Tailscale', url: u, color: '#34d399' })),
                  ...networkUrls.lan.map((u) => ({ label: '局域网', url: u, color: '#38bdf8' })),
                  { label: '本机', url: networkUrls.local, color: '#fbbf24' },
                ].map((entry) => (
                  <div
                    key={entry.url}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs"
                    style={{ background: 'var(--bg-chip)', borderColor: 'var(--border)' }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0"
                        style={{ background: `${entry.color}22`, color: entry.color }}
                      >
                        {entry.label}
                      </span>
                      <code className="truncate">{entry.url}</code>
                    </div>
                    <button
                      onClick={() => copyUrl(entry.url)}
                      className="shrink-0 p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
                      title="复制地址"
                    >
                      {copiedUrl === entry.url ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Security / Password Card */}
            <div
              className="p-4 rounded-2xl border space-y-3"
              style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <ShieldCheck className={`w-4 h-4 ${authEnabled ? 'text-emerald-400' : 'text-amber-400'}`} />
                  访问密码与安全
                </div>
                <span
                  className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                  style={{
                    background: authEnabled ? 'rgba(52,211,153,0.16)' : 'rgba(245,158,11,0.16)',
                    color: authEnabled ? '#34d399' : '#fbbf24',
                  }}
                >
                  {authEnabled ? '已开启密码保护' : '未设置密码'}
                </span>
              </div>
              <p className="text-[11px]" style={{ color: 'var(--text-dim)' }}>
                通过公网 / Tailscale Funnel 访问必须输入密码（本机桌面窗口自动免密直进）。
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                {authEnabled && !isLocalDirect && (
                  <input
                    type="password"
                    value={currentPassword}
                    onChange={(e) => {
                      setCurrentPassword(e.target.value);
                      if (pwStatus) setPwStatus('');
                    }}
                    placeholder="当前密码"
                    className="w-36 text-xs px-3 py-2 rounded-xl border outline-none"
                    style={{ background: 'var(--bg-chip)', borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                  />
                )}
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (pwStatus) setPwStatus('');
                  }}
                  placeholder={authEnabled ? '输入新密码以修改（至少 4 位）' : '设置访问密码（至少 4 位）'}
                  className="flex-1 text-xs px-3 py-2 rounded-xl border outline-none"
                  style={{ background: 'var(--bg-chip)', borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                />
                <button
                  type="button"
                  onClick={handleUpdatePassword}
                  disabled={pwBusy}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-black cursor-pointer disabled:opacity-60 shrink-0"
                >
                  {pwBusy ? '保存中…' : authEnabled ? '修改密码' : '启用密码'}
                </button>
              </div>
              {pwStatus && (
                <p className={`text-[11px] ${pwStatus.startsWith('✓') ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {pwStatus}
                </p>
              )}
              {authEnabled && !isLocalDirect && onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="flex items-center gap-1.5 text-xs text-rose-400 hover:text-rose-300 cursor-pointer pt-1"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  退出当前设备登录
                </button>
              )}
            </div>

            {/* Root Dir & Ignore list */}
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>主图片根目录</label>
                <input
                  value={rootDir}
                  onChange={(e) => {
                    setRootDir(e.target.value);
                    setSavedNotice(false);
                  }}
                  className="w-full text-xs px-3 py-2 rounded-xl border outline-none"
                  style={{ background: 'var(--bg-card)', borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>忽略目录名（逗号分隔）</label>
                <input
                  value={ignoreText}
                  onChange={(e) => {
                    setIgnoreText(e.target.value);
                    setSavedNotice(false);
                  }}
                  className="w-full text-xs px-3 py-2 rounded-xl border outline-none"
                  style={{ background: 'var(--bg-card)', borderColor: 'var(--border-strong)', color: 'var(--text)' }}
                />
              </div>
            </div>

            {/* Library list */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>图库映射列表</p>
                <div className="flex gap-2">
                  <button
                    onClick={() => openPicker(rootDir)}
                    className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border hover:bg-white/10 cursor-pointer"
                    style={{ borderColor: 'var(--border-strong)' }}
                  >
                    <FolderSearch className="w-3.5 h-3.5" />
                    浏览目录添加
                  </button>
                  <button
                    onClick={() => addLibrary()}
                    className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border hover:bg-white/10 cursor-pointer"
                    style={{ borderColor: 'var(--border-strong)' }}
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    手动添加
                  </button>
                </div>
              </div>

              {pickerOpen && (
                <div
                  className="p-3 rounded-xl border space-y-2"
                  style={{ borderColor: 'var(--accent)', background: 'var(--bg-card)' }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <code className="truncate opacity-80 max-w-full">{pickerDir}</code>
                    <div className="flex gap-1.5 shrink-0">
                      {pickerParent && (
                        <button
                          onClick={() => openPicker(pickerParent)}
                          className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 cursor-pointer"
                        >
                          上一级
                        </button>
                      )}
                      <button
                        onClick={() => addLibrary(pickerDir)}
                        className="px-2 py-1 rounded bg-amber-500 text-black font-medium cursor-pointer"
                      >
                        添加此目录
                      </button>
                      <button
                        onClick={() => setPickerOpen(false)}
                        className="px-2 py-1 rounded bg-white/10 cursor-pointer"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                  <div className="max-h-44 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {pickerDirs.map((d) => (
                      <button
                        key={d.fullPath}
                        onClick={() => openPicker(d.fullPath)}
                        className="text-left text-xs px-2 py-1.5 rounded-lg truncate hover:bg-white/10 cursor-pointer border"
                        style={{ borderColor: 'var(--border)' }}
                      >
                        📁 {d.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {draftLibs.map((lib) => (
                  <div
                    key={lib.id}
                    className="p-2.5 rounded-xl border flex flex-col sm:flex-row gap-2 sm:items-center"
                    style={{ borderColor: 'var(--border)', background: 'var(--bg-card)' }}
                  >
                    <input
                      value={lib.name}
                      onChange={(e) => updateLib(lib.id, { name: e.target.value })}
                      placeholder="图库名称"
                      className="sm:w-36 text-xs px-2.5 py-1.5 rounded-lg border outline-none"
                      style={{ background: 'var(--bg-chip)', borderColor: 'var(--border)', color: 'var(--text)' }}
                    />
                    <input
                      value={lib.path}
                      onChange={(e) => updateLib(lib.id, { path: e.target.value })}
                      placeholder="相对主目录路径或绝对路径"
                      className="flex-1 text-xs px-2.5 py-1.5 rounded-lg border outline-none font-mono"
                      style={{ background: 'var(--bg-chip)', borderColor: 'var(--border)', color: 'var(--text)' }}
                    />
                    <button
                      onClick={() => removeLibrary(lib.id)}
                      className="self-end sm:self-center p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                      title="移除映射（不会删除硬盘文件）"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <button
              onClick={handleRescan}
              disabled={rescanning}
              className="w-full py-2.5 rounded-xl border flex items-center justify-center gap-2 text-xs font-medium hover:bg-white/10 transition-colors cursor-pointer"
              style={{ borderColor: 'var(--border-strong)', background: 'var(--bg-card)' }}
            >
              <RefreshCw className={`w-4 h-4 ${rescanning ? 'animate-spin' : ''}`} />
              {rescanning ? '正在重新扫描图库…' : '立即重新扫描图库目录'}
            </button>
          </>
        )}
      </div>

      {/* Bottom Save Button for convenient scrolling */}
      <div className="pt-2 flex justify-end">
        <button
          onClick={handleSave}
          disabled={saving}
          className="w-full sm:w-auto px-6 py-2.5 rounded-xl text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-black transition-all cursor-pointer disabled:opacity-60 active:scale-[0.98]"
        >
          {savedNotice ? '✓ 已保存并生效' : saving ? '保存中…' : '保存并应用修改'}
        </button>
      </div>
    </div>
  );
}
