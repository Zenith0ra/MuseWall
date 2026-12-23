import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Compass,
  FolderOpen,
  Heart,
  LayoutGrid,
  Moon,
  Search,
  Shuffle,
  Sliders,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { fetchBootstrap, fetchFeed, thumbUrl, toggleFavorite, updateConfig } from './api';
import { FolderShelf } from './components/FolderShelf';
import { LibraryStrip } from './components/LibraryStrip';
import { Lightbox } from './components/Lightbox';
import { MasonryGrid } from './components/MasonryGrid';
import { SettingsModal } from './components/SettingsModal';
import { StripReader } from './components/StripReader';
import type {
  AppConfig,
  Density,
  LibraryInfo,
  LibraryViewTab,
  MainTab,
  MediaFilter,
  MediaItem,
  NetworkUrls,
} from './types';

function makeRandomSeed(): number {
  return Math.floor(Math.random() * 1_000_000_000) + 1;
}

export default function App() {
  const [bootstrapped, setBootstrapped] = useState(false);
  const [bootError, setBootError] = useState('');
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [libraries, setLibraries] = useState<LibraryInfo[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [favoritesCount, setFavoritesCount] = useState(0);
  const [networkUrls, setNetworkUrls] = useState<NetworkUrls>({ local: '', tailscale: [], lan: [] });
  const [scanDurationMs, setScanDurationMs] = useState(0);

  // Navigation state
  const [mainTab, setMainTab] = useState<MainTab>('discovery');
  const [activeLibraryId, setActiveLibraryId] = useState<string | null>(null);
  const [libraryTab, setLibraryTab] = useState<LibraryViewTab>('random');
  const [folderPrefix, setFolderPrefix] = useState('');

  // Feed filters
  const [seed, setSeed] = useState<number>(() => makeRandomSeed());
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>('all');
  const [density, setDensity] = useState<Density>(() => {
    const saved = localStorage.getItem('musewall_density');
    return saved === 'cozy' || saved === 'compact' ? saved : 'normal';
  });
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('musewall_theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  // Feed data
  const [feedItems, setFeedItems] = useState<MediaItem[]>([]);
  const [feedTotal, setFeedTotal] = useState(0);
  const [feedHasMore, setFeedHasMore] = useState(false);
  const [feedLoading, setFeedLoading] = useState(false);
  const feedReqIdRef = useRef(0);

  // Modals / Overlays
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [lightboxState, setLightboxState] = useState<{ items: MediaItem[]; index: number } | null>(null);
  const [stripState, setStripState] = useState<{ libraryId: string; folderPath: string; folderName: string } | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('musewall_theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', theme === 'dark' ? '#0a0b0e' : '#f6f4ef');
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('musewall_density', density);
  }, [density]);

  // Debounce search input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearchQuery(searchInput.trim());
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Initial bootstrap
  useEffect(() => {
    fetchBootstrap()
      .then((data) => {
        setConfig(data.config);
        setLibraries(data.libraries);
        setTotalItems(data.totalItems);
        setFavoritesCount(data.favoritesCount);
        setNetworkUrls(data.networkUrls);
        setScanDurationMs(data.scanDurationMs);

        if (data.config.homeMode === 'hub') {
          setMainTab('hub');
        } else if (data.config.homeMode === 'library' && data.config.pinnedLibraryId) {
          const exists = data.libraries.some((l) => l.id === data.config.pinnedLibraryId);
          if (exists) {
            setActiveLibraryId(data.config.pinnedLibraryId);
            setLibraryTab('random');
          }
        }
        setBootstrapped(true);
      })
      .catch((err) => {
        setBootError(err.message || '加载失败');
      });
  }, []);

  const librariesById = useMemo(() => {
    const map = new Map<string, LibraryInfo>();
    libraries.forEach((l) => map.set(l.id, l));
    return map;
  }, [libraries]);

  const activeLibrary = activeLibraryId ? librariesById.get(activeLibraryId) || null : null;

  // Determine current feed scope & sort
  const feedContext = useMemo(() => {
    if (activeLibraryId) {
      if (libraryTab === 'folders') return null; // handled by FolderShelf
      return {
        scope: `library:${activeLibraryId}`,
        sort: libraryTab === 'random' ? 'random' : libraryTab,
      };
    }
    if (mainTab === 'hub') return null;
    if (mainTab === 'favorites') {
      return { scope: 'favorites', sort: 'random' };
    }
    return { scope: 'home', sort: 'weighted' };
  }, [activeLibraryId, libraryTab, mainTab]);

  const loadFeedPage = useCallback(
    async (offset: number, append: boolean) => {
      if (!feedContext) return;
      const reqId = ++feedReqIdRef.current;
      setFeedLoading(true);
      try {
        const res = await fetchFeed({
          scope: feedContext.scope,
          sort: feedContext.sort,
          seed,
          offset,
          limit: 42,
          type: mediaFilter,
          q: searchQuery,
        });
        if (reqId !== feedReqIdRef.current) return;
        setFeedItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setFeedTotal(res.total);
        setFeedHasMore(res.hasMore);
      } finally {
        if (reqId === feedReqIdRef.current) {
          setFeedLoading(false);
        }
      }
    },
    [feedContext, seed, mediaFilter, searchQuery]
  );

  useEffect(() => {
    if (!bootstrapped || !feedContext) return;
    loadFeedPage(0, false);
  }, [bootstrapped, feedContext, seed, mediaFilter, searchQuery, config?.activePreset, config?.equalizeSubfolders, loadFeedPage]);

  const handleLoadMore = useCallback(() => {
    if (feedLoading || !feedHasMore) return;
    loadFeedPage(feedItems.length, true);
  }, [feedLoading, feedHasMore, feedItems.length, loadFeedPage]);

  const handleShuffle = () => {
    setSeed(makeRandomSeed());
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const enterLibrary = (id: string, tab: LibraryViewTab = 'random') => {
    setActiveLibraryId(id);
    setLibraryTab(tab);
    setFolderPrefix('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const goMainTab = (tab: MainTab) => {
    setActiveLibraryId(null);
    setFolderPrefix('');
    setMainTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleFavorite = useCallback(async (item: MediaItem) => {
    try {
      const res = await toggleFavorite(item.id);
      setFavoritesCount(res.favoritesCount);
      setFeedItems((prev) =>
        prev.map((it) => (it.id === item.id ? { ...it, isFavorite: res.isFavorite } : it))
      );
      setLightboxState((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((it) =>
                it.id === item.id ? { ...it, isFavorite: res.isFavorite } : it
              ),
            }
          : null
      );
    } catch {
      // ignore
    }
  }, []);

  const handleQuickPreset = async (presetId: string) => {
    if (!config) return;
    const preset = config.presets.find((p) => p.id === presetId);
    if (!preset) return;
    const nextLibs = config.libraries.map((l) => {
      if (Object.prototype.hasOwnProperty.call(preset.weights, l.id)) {
        return { ...l, weight: preset.weights[l.id] };
      }
      if (Object.prototype.hasOwnProperty.call(preset.weights, '*')) {
        return { ...l, weight: preset.weights['*'] };
      }
      return l;
    });
    const res = await updateConfig({ activePreset: presetId, libraries: nextLibs });
    setConfig(res.config);
    setLibraries(res.libraries);
    setTotalItems(res.totalItems);
    setSeed(makeRandomSeed());
  };

  const handleSaveConfig = async (patch: Partial<AppConfig>) => {
    const res = await updateConfig(patch);
    setConfig(res.config);
    setLibraries(res.libraries);
    setTotalItems(res.totalItems);
    setSeed(makeRandomSeed());
  };

  if (bootError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 text-center">
        <div className="max-w-sm space-y-3">
          <h1 className="text-lg font-semibold">无法连接到 MuseWall 服务</h1>
          <p className="text-sm opacity-70">{bootError}</p>
          <button
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-full bg-amber-500 text-black text-sm font-semibold cursor-pointer"
          >
            重试
          </button>
        </div>
      </div>
    );
  }

  if (!bootstrapped || !config) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 rounded-full border-2 border-amber-400 border-t-transparent animate-spin" />
        <p className="text-xs tracking-wide" style={{ color: 'var(--text-dim)' }}>正在唤醒你的私人展板…</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col pb-20 md:pb-8">
      {/* Top Frosted Header */}
      <header className="sticky top-0 z-30 glass-panel border-b safe-pt">
        <div className="max-w-[1800px] mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-3">
          {/* Brand + Desktop Nav */}
          <div className="flex items-center gap-5 shrink-0">
            <button
              onClick={() => goMainTab('discovery')}
              className="flex items-center gap-2 cursor-pointer"
            >
              <img src="/icon.svg" alt="MuseWall" className="w-7 h-7 rounded-lg" />
              <span className="font-semibold tracking-tight text-sm sm:text-base whitespace-nowrap">
                Muse<span style={{ color: 'var(--accent)' }}>Wall</span>
              </span>
            </button>

            <nav className="hidden md:flex items-center gap-1">
              <button
                onClick={() => goMainTab('discovery')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                  !activeLibraryId && mainTab === 'discovery'
                    ? 'bg-amber-500/20 text-amber-400'
                    : 'hover:bg-white/10'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                发现
              </button>
              <button
                onClick={() => goMainTab('hub')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                  !activeLibraryId && mainTab === 'hub'
                    ? 'bg-amber-500/20 text-amber-400'
                    : 'hover:bg-white/10'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                图库
              </button>
              <button
                onClick={() => goMainTab('favorites')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                  !activeLibraryId && mainTab === 'favorites'
                    ? 'bg-rose-500/20 text-rose-400'
                    : 'hover:bg-white/10'
                }`}
              >
                <Heart className="w-3.5 h-3.5" />
                收藏
                {favoritesCount > 0 && (
                  <span className="text-[10px] opacity-80 tabular-nums">{favoritesCount}</span>
                )}
              </button>
            </nav>
          </div>

          {/* Search Input */}
          <div className="flex-1 max-w-md relative">
            <Search
              className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--text-dim)' }}
            />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索角色、文件夹、文件名…"
              className="w-full h-9 pl-8 pr-7 rounded-full text-xs border outline-none transition-colors"
              style={{
                background: 'var(--bg-chip)',
                borderColor: 'var(--border)',
                color: 'var(--text)',
              }}
            />
            {searchInput && (
              <button
                onClick={() => setSearchInput('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded-full hover:bg-white/10 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={handleShuffle}
              className="flex items-center gap-1.5 px-2.5 sm:px-3 h-9 rounded-full bg-amber-500 hover:bg-amber-400 text-black text-xs font-semibold transition-transform active:scale-95 cursor-pointer"
              title="换一批随机画面"
            >
              <Shuffle className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">换一批</span>
            </button>

            <button
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              className="w-9 h-9 rounded-full flex items-center justify-center border hover:bg-white/10 transition-colors cursor-pointer"
              style={{ borderColor: 'var(--border)' }}
              title={theme === 'dark' ? '切换到浅色展厅' : '切换到深色展厅'}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              onClick={() => setSettingsOpen(true)}
              className="hidden md:flex items-center gap-1.5 px-3 h-9 rounded-full border text-xs font-medium hover:bg-white/10 transition-colors cursor-pointer"
              style={{ borderColor: 'var(--border)' }}
            >
              <Sliders className="w-3.5 h-3.5" />
              权重设置
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1800px] w-full mx-auto px-3 sm:px-6 pt-3 sm:pt-4 space-y-4">
        {/* === Inside a Specific Library === */}
        {activeLibrary ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-1 border-b" style={{ borderColor: 'var(--border)' }}>
              <div className="flex items-center gap-3 min-w-0">
                <button
                  onClick={() => {
                    setActiveLibraryId(null);
                    setMainTab('hub');
                  }}
                  className="p-2 rounded-full border hover:bg-white/10 transition-colors cursor-pointer"
                  style={{ borderColor: 'var(--border)' }}
                  title="返回图库"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: activeLibrary.accent }} />
                    <h1 className="text-base sm:text-lg font-semibold truncate">{activeLibrary.name}</h1>
                    <span
                      className="text-[11px] px-2 py-0.5 rounded-full tabular-nums"
                      style={{ background: 'var(--bg-chip)', color: 'var(--text-muted)' }}
                    >
                      {activeLibrary.itemCount} 项
                    </span>
                  </div>
                  {activeLibrary.description && (
                    <p className="text-xs truncate mt-0.5" style={{ color: 'var(--text-dim)' }}>
                      {activeLibrary.description}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {[
                  { id: 'random', label: '随机漫游' },
                  { id: 'folders', label: '文件夹封面墙' },
                  { id: 'newest', label: '最新' },
                  { id: 'name', label: '名称顺序' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    onClick={() => {
                      setLibraryTab(tab.id as LibraryViewTab);
                      if (tab.id !== 'folders') setFolderPrefix('');
                    }}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                      libraryTab === tab.id ? 'text-black' : 'hover:bg-white/10'
                    }`}
                    style={{
                      background: libraryTab === tab.id ? activeLibrary.accent : 'var(--bg-chip)',
                      color: libraryTab === tab.id ? '#0b0c10' : 'var(--text-muted)',
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {libraryTab === 'folders' ? (
              <FolderShelf
                libraryId={activeLibrary.id}
                libraryName={activeLibrary.name}
                accent={activeLibrary.accent}
                prefix={folderPrefix}
                onChangePrefix={setFolderPrefix}
                onOpenStripReader={(folderPath, folderName) =>
                  setStripState({ libraryId: activeLibrary.id, folderPath, folderName })
                }
                onSelectDirectItem={(_item, list, idx) =>
                  setLightboxState({ items: list, index: idx })
                }
              />
            ) : (
              <>
                <FeedToolbar
                  mediaFilter={mediaFilter}
                  onChangeFilter={setMediaFilter}
                  density={density}
                  onChangeDensity={setDensity}
                  total={feedTotal}
                />
                <MasonryGrid
                  items={feedItems}
                  librariesById={librariesById}
                  density={density}
                  hasMore={feedHasMore}
                  loading={feedLoading}
                  onLoadMore={handleLoadMore}
                  onSelectItem={(_item, idx) => setLightboxState({ items: feedItems, index: idx })}
                  onToggleFavorite={handleToggleFavorite}
                  onOpenFolderStrip={(libId, folderPath, folderName) =>
                    setStripState({ libraryId: libId, folderPath, folderName })
                  }
                />
              </>
            )}
          </>
        ) : mainTab === 'hub' ? (
          /* === Library Exhibition Hub === */
          <div className="space-y-4">
            <div className="flex items-end justify-between gap-3">
              <div>
                <h1 className="text-lg sm:text-xl font-semibold">全部图库展厅</h1>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-dim)' }}>
                  共 {libraries.length} 个图库 · {totalItems} 项媒体 · 可直接点进套图或开启图库随机漫游
                </p>
              </div>
              <button
                onClick={() => setSettingsOpen(true)}
                className="px-3 py-1.5 rounded-full border text-xs font-medium hover:bg-white/10 cursor-pointer flex items-center gap-1.5"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                <Sliders className="w-3.5 h-3.5" />
                管理目录与权重
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {libraries.map((lib) => {
                const c0 = lib.coverIds[0];
                const c1 = lib.coverIds[1];
                const c2 = lib.coverIds[2];
                return (
                  <div
                    key={lib.id}
                    className="group rounded-2xl overflow-hidden border flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:shadow-2xl"
                    style={{ background: 'var(--bg-card)', borderColor: 'var(--border)' }}
                  >
                    {/* 3-photo mosaic hero */}
                    <button
                      onClick={() => enterLibrary(lib.id, 'random')}
                      className="relative aspect-[16/10] w-full grid grid-cols-3 gap-0.5 bg-black/30 overflow-hidden cursor-pointer"
                    >
                      {c0 ? (
                        <div className={`${c1 ? 'col-span-2' : 'col-span-3'} h-full overflow-hidden`}>
                          <img
                            src={thumbUrl(c0, 520)}
                            alt={lib.name}
                            loading="lazy"
                            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                          />
                        </div>
                      ) : (
                        <div className="col-span-3 flex items-center justify-center" style={{ color: 'var(--text-dim)' }}>
                          <FolderOpen className="w-8 h-8" />
                        </div>
                      )}
                      {c1 && (
                        <div className="col-span-1 grid grid-rows-2 gap-0.5 h-full">
                          <img src={thumbUrl(c1, 480)} alt="" loading="lazy" className="w-full h-full object-cover" />
                          {c2 ? (
                            <img src={thumbUrl(c2, 480)} alt="" loading="lazy" className="w-full h-full object-cover" />
                          ) : (
                            <img src={thumbUrl(c0, 480)} alt="" loading="lazy" className="w-full h-full object-cover opacity-70" />
                          )}
                        </div>
                      )}
                      <span
                        className="absolute top-2.5 left-2.5 text-[10px] font-semibold px-2 py-0.5 rounded-full backdrop-blur-md text-white border border-white/15"
                        style={{
                          background: lib.effectivePercent > 0 ? `${lib.accent}aa` : 'rgba(0,0,0,0.55)',
                        }}
                      >
                        {lib.effectivePercent > 0 ? `首页概率 ${lib.effectivePercent}%` : '首页隐藏'}
                      </span>
                    </button>

                    <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: lib.accent }} />
                          <h2 className="text-sm font-semibold truncate">{lib.name}</h2>
                        </div>
                        <p className="text-[11px] mt-1 line-clamp-1" style={{ color: 'var(--text-dim)' }}>
                          {lib.itemCount} 项{lib.folderCount > 0 ? ` · ${lib.folderCount} 个子文件夹` : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => enterLibrary(lib.id, 'random')}
                          className="flex-1 py-1.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-opacity hover:opacity-90"
                          style={{ background: `${lib.accent}24`, color: lib.accent }}
                        >
                          <Shuffle className="w-3.5 h-3.5" />
                          随机刷
                        </button>
                        {lib.folderCount > 0 && (
                          <button
                            onClick={() => enterLibrary(lib.id, 'folders')}
                            className="flex-1 py-1.5 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 border cursor-pointer hover:bg-white/10"
                            style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                            文件夹
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : mainTab === 'favorites' ? (
          /* === Favorites View === */
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Heart className="w-5 h-5 fill-rose-500 text-rose-500" />
                <h1 className="text-lg font-semibold">我的收藏</h1>
              </div>
              <FeedToolbar
                mediaFilter={mediaFilter}
                onChangeFilter={setMediaFilter}
                density={density}
                onChangeDensity={setDensity}
                total={feedTotal}
              />
            </div>

            {feedItems.length === 0 && !feedLoading ? (
              <div className="py-24 text-center space-y-2" style={{ color: 'var(--text-dim)' }}>
                <Heart className="w-10 h-10 mx-auto opacity-30" />
                <p className="text-sm">还没有收藏任何图片</p>
                <p className="text-xs">在展板或大图里点亮爱心，喜欢的瞬间会出现在这里</p>
              </div>
            ) : (
              <MasonryGrid
                items={feedItems}
                librariesById={librariesById}
                density={density}
                hasMore={feedHasMore}
                loading={feedLoading}
                onLoadMore={handleLoadMore}
                onSelectItem={(_item, idx) => setLightboxState({ items: feedItems, index: idx })}
                onToggleFavorite={handleToggleFavorite}
                onOpenFolderStrip={(libId, folderPath, folderName) =>
                  setStripState({ libraryId: libId, folderPath, folderName })
                }
              />
            )}
          </div>
        ) : (
          /* === Discovery Home Feed === */
          <div className="space-y-3">
            <LibraryStrip
              libraries={libraries}
              onSelectLibrary={(id) => enterLibrary(id, 'random')}
              onOpenHub={() => goMainTab('hub')}
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Quick Weight Presets */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {config.presets.slice(0, 3).map((preset) => {
                  const active = config.activePreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      onClick={() => handleQuickPreset(preset.id)}
                      className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap"
                      style={{
                        borderColor: active ? 'var(--accent)' : 'var(--border)',
                        background: active ? 'var(--accent-soft)' : 'var(--bg-chip)',
                        color: active ? 'var(--accent)' : 'var(--text-muted)',
                      }}
                    >
                      <Compass className="w-3 h-3" />
                      {preset.name}
                    </button>
                  );
                })}
              </div>

              <FeedToolbar
                mediaFilter={mediaFilter}
                onChangeFilter={setMediaFilter}
                density={density}
                onChangeDensity={setDensity}
                total={feedTotal}
              />
            </div>

            <MasonryGrid
              items={feedItems}
              librariesById={librariesById}
              density={density}
              hasMore={feedHasMore}
              loading={feedLoading}
              onLoadMore={handleLoadMore}
              onSelectItem={(_item, idx) => setLightboxState({ items: feedItems, index: idx })}
              onToggleFavorite={handleToggleFavorite}
              onOpenFolderStrip={(libId, folderPath, folderName) =>
                setStripState({ libraryId: libId, folderPath, folderName })
              }
            />
          </div>
        )}
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 glass-panel border-t safe-pb">
        <div className="grid grid-cols-4 h-14">
          <button
            onClick={() => goMainTab('discovery')}
            className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer"
            style={{ color: !activeLibraryId && mainTab === 'discovery' ? 'var(--accent)' : 'var(--text-muted)' }}
          >
            <Sparkles className="w-5 h-5" />
            发现
          </button>
          <button
            onClick={() => goMainTab('hub')}
            className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer"
            style={{ color: !activeLibraryId && mainTab === 'hub' ? 'var(--accent)' : 'var(--text-muted)' }}
          >
            <LayoutGrid className="w-5 h-5" />
            图库
          </button>
          <button
            onClick={() => goMainTab('favorites')}
            className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer"
            style={{ color: !activeLibraryId && mainTab === 'favorites' ? '#fb7185' : 'var(--text-muted)' }}
          >
            <Heart className="w-5 h-5" />
            收藏
          </button>
          <button
            onClick={() => setSettingsOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            <Sliders className="w-5 h-5" />
            权重
          </button>
        </div>
      </nav>

      {/* Overlays */}
      {lightboxState && (
        <Lightbox
          items={lightboxState.items}
          index={lightboxState.index}
          librariesById={librariesById}
          onChangeIndex={(nextIdx) =>
            setLightboxState((prev) => (prev ? { ...prev, index: nextIdx } : null))
          }
          onClose={() => setLightboxState(null)}
          onToggleFavorite={handleToggleFavorite}
          onOpenFolderStrip={(libraryId, folderPath, folderName) => {
            setLightboxState(null);
            setStripState({ libraryId, folderPath, folderName });
          }}
        />
      )}

      {stripState && (
        <StripReader
          libraryId={stripState.libraryId}
          folderPath={stripState.folderPath}
          folderName={stripState.folderName}
          onClose={() => setStripState(null)}
          onToggleFavorite={handleToggleFavorite}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          config={config}
          libraries={libraries}
          networkUrls={networkUrls}
          totalItems={totalItems}
          scanDurationMs={scanDurationMs}
          onClose={() => setSettingsOpen(false)}
          onSaveConfig={handleSaveConfig}
          onRescanned={(res) => {
            setLibraries(res.libraries);
            setTotalItems(res.totalItems);
            setScanDurationMs(res.scanDurationMs);
            setSeed(makeRandomSeed());
          }}
        />
      )}
    </div>
  );
}

function FeedToolbar({
  mediaFilter,
  onChangeFilter,
  density,
  onChangeDensity,
  total,
}: {
  mediaFilter: MediaFilter;
  onChangeFilter: (f: MediaFilter) => void;
  density: Density;
  onChangeDensity: (d: Density) => void;
  total: number;
}) {
  return (
    <div className="flex items-center gap-2 text-[11px] shrink-0">
      <span className="hidden sm:inline tabular-nums" style={{ color: 'var(--text-dim)' }}>
        {total} 项
      </span>

      <div className="flex items-center rounded-full p-0.5 border" style={{ background: 'var(--bg-chip)', borderColor: 'var(--border)' }}>
        {[
          { id: 'all', label: '全部' },
          { id: 'image', label: '图' },
          { id: 'video', label: '视频' },
        ].map((f) => (
          <button
            key={f.id}
            onClick={() => onChangeFilter(f.id as MediaFilter)}
            className="px-2.5 py-0.5 rounded-full transition-colors cursor-pointer"
            style={{
              background: mediaFilter === f.id ? 'var(--bg-card)' : 'transparent',
              color: mediaFilter === f.id ? 'var(--text)' : 'var(--text-muted)',
            }}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="hidden sm:flex items-center rounded-full p-0.5 border" style={{ background: 'var(--bg-chip)', borderColor: 'var(--border)' }}>
        {[
          { id: 'cozy', label: '宽松' },
          { id: 'normal', label: '适中' },
          { id: 'compact', label: '紧凑' },
        ].map((d) => (
          <button
            key={d.id}
            onClick={() => onChangeDensity(d.id as Density)}
            className="px-2.5 py-0.5 rounded-full transition-colors cursor-pointer"
            style={{
              background: density === d.id ? 'var(--bg-card)' : 'transparent',
              color: density === d.id ? 'var(--text)' : 'var(--text-muted)',
            }}
          >
            {d.label}
          </button>
        ))}
      </div>
    </div>
  );
}
