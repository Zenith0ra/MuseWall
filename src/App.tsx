import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Film,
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
import { fetchBootstrap, fetchFeed, mediaUrl, thumbUrl, toggleFavorite, updateConfig } from './api';
import { FolderShelf } from './components/FolderShelf';
import { LibraryPicker } from './components/LibraryPicker';
import { Lightbox } from './components/Lightbox';
import { MasonryGrid } from './components/MasonryGrid';
import { ReelView } from './components/ReelView';
import { SettingsView } from './components/SettingsView';
import { StripReader } from './components/StripReader';
import type {
  AppConfig,
  BoardStyle,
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
  const [boardStyle, setBoardStyle] = useState<BoardStyle>(() => {
    const saved = localStorage.getItem('musewall_board_style');
    return saved === 'polaroid' || saved === 'seamless' ? saved : 'dynamic';
  });
  const isElectron = Boolean(window.musewallDesktop?.isElectron);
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
  const [libraryPickerOpen, setLibraryPickerOpen] = useState(false);
  const [lightboxState, setLightboxState] = useState<{ items: MediaItem[]; index: number } | null>(null);
  const [stripState, setStripState] = useState<{ libraryId: string; folderPath: string; folderName: string } | null>(null);

  // History back-button management (Android back gesture / hardware back)
  const ignoreNextPopRef = useRef(false);
  const navStateRef = useRef({
    lightboxState,
    stripState,
    libraryPickerOpen,
    activeLibraryId,
    folderPrefix,
    mainTab,
  });
  navStateRef.current = {
    lightboxState,
    stripState,
    libraryPickerOpen,
    activeLibraryId,
    folderPrefix,
    mainTab,
  };

  const pushHistoryLayer = useCallback((layer: string) => {
    window.history.pushState({ musewallLayer: layer }, '');
  }, []);

  const popHistoryLayerIfMatches = useCallback((layer: string) => {
    if (window.history.state?.musewallLayer === layer) {
      ignoreNextPopRef.current = true;
      window.history.back();
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      if (ignoreNextPopRef.current) {
        ignoreNextPopRef.current = false;
        return;
      }
      const s = navStateRef.current;
      if (s.lightboxState) {
        setLightboxState(null);
        return;
      }
      if (s.stripState) {
        setStripState(null);
        return;
      }
      if (s.libraryPickerOpen) {
        setLibraryPickerOpen(false);
        return;
      }
      if (s.activeLibraryId && s.folderPrefix) {
        const parts = s.folderPrefix.split('/').filter(Boolean);
        parts.pop();
        setFolderPrefix(parts.join('/'));
        return;
      }
      if (s.activeLibraryId) {
        setActiveLibraryId(null);
        setFolderPrefix('');
        return;
      }
      if (s.mainTab !== 'discovery') {
        setMainTab('discovery');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const setPickerOpen = useCallback((nextOpen: boolean) => {
    if (nextOpen) {
      setLibraryPickerOpen(true);
      pushHistoryLayer('picker');
    } else {
      setLibraryPickerOpen(false);
      popHistoryLayerIfMatches('picker');
    }
  }, [pushHistoryLayer, popHistoryLayerIfMatches]);

  const openLightbox = useCallback((items: MediaItem[], index: number) => {
    setLightboxState({ items, index });
    pushHistoryLayer('lightbox');
  }, [pushHistoryLayer]);

  const closeLightbox = useCallback(() => {
    setLightboxState(null);
    popHistoryLayerIfMatches('lightbox');
  }, [popHistoryLayerIfMatches]);

  const openStrip = useCallback((libraryId: string, folderPath: string, folderName: string, replaceFromLightbox = false) => {
    if (replaceFromLightbox) {
      setLightboxState(null);
      setStripState({ libraryId, folderPath, folderName });
      window.history.replaceState({ musewallLayer: 'strip' }, '');
    } else {
      setStripState({ libraryId, folderPath, folderName });
      pushHistoryLayer('strip');
    }
  }, [pushHistoryLayer]);

  const closeStrip = useCallback(() => {
    setStripState(null);
    popHistoryLayerIfMatches('strip');
  }, [popHistoryLayerIfMatches]);

  const handleFolderPrefixChange = useCallback((nextPrefix: string) => {
    setFolderPrefix((prev) => {
      if (nextPrefix.length > prev.length && (!prev || nextPrefix.startsWith(prev + '/'))) {
        pushHistoryLayer('folder');
      }
      return nextPrefix;
    });
  }, [pushHistoryLayer]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('musewall_theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', theme === 'dark' ? '#0b0c11' : '#f4f1ea');
    window.musewallDesktop?.setTheme(theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('musewall_density', density);
  }, [density]);

  useEffect(() => {
    localStorage.setItem('musewall_board_style', boardStyle);
  }, [boardStyle]);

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
        sort: libraryTab === 'random' || libraryTab === 'reel' ? 'random' : libraryTab,
      };
    }
    if (mainTab === 'hub' || mainTab === 'settings') return null;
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

  const enterLibrary = (id: string, tab: LibraryViewTab = 'random', fromPicker = false) => {
    setActiveLibraryId(id);
    setLibraryTab(tab);
    setFolderPrefix('');
    if (fromPicker) {
      setLibraryPickerOpen(false);
      window.history.replaceState({ musewallLayer: 'library' }, '');
    } else {
      pushHistoryLayer('library');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const goMainTab = (tab: MainTab, fromPicker = false) => {
    setActiveLibraryId(null);
    setFolderPrefix('');
    setMainTab(tab);
    if (fromPicker) {
      setLibraryPickerOpen(false);
      window.history.replaceState({ musewallLayer: 'hub' }, '');
    } else if (tab !== 'discovery') {
      pushHistoryLayer(tab);
    }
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

  const isMobileReel = !activeLibraryId && mainTab === 'reel';

  return (
    <div className="min-h-screen flex flex-col pb-20 md:pb-8 gallery-atmosphere">
      {/* Top Frosted Header (acts as integrated frameless titlebar in Electron) */}
      <header
        className={`sticky top-0 z-30 glass-panel border-b safe-pt ${
          isElectron ? 'app-drag' : ''
        } ${isMobileReel ? 'hidden md:block' : ''}`}
      >
        <div
          className={`max-w-[1800px] mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-3 ${
            isElectron ? 'sm:pr-[148px]' : ''
          }`}
        >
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
                onClick={() => goMainTab('reel')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                  !activeLibraryId && mainTab === 'reel'
                    ? 'bg-amber-500/20 text-amber-400'
                    : 'hover:bg-white/10'
                }`}
              >
                <Film className="w-3.5 h-3.5" />
                漫游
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
              onClick={() => goMainTab('settings')}
              className={`hidden md:flex items-center gap-1.5 px-3 h-9 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                !activeLibraryId && mainTab === 'settings'
                  ? 'bg-amber-500/20 text-amber-400 border-amber-400/40'
                  : 'hover:bg-white/10'
              }`}
              style={!activeLibraryId && mainTab === 'settings' ? undefined : { borderColor: 'var(--border)' }}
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
                  { id: 'reel', label: '沉浸漫游' },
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

            {libraryTab === 'reel' ? (
              <ReelView
                items={feedItems}
                librariesById={librariesById}
                title={activeLibrary.name}
                hasMore={feedHasMore}
                loading={feedLoading}
                fullOverlay
                onLoadMore={handleLoadMore}
                onShuffle={handleShuffle}
                onToggleFavorite={handleToggleFavorite}
                onOpenLightbox={(idx) => openLightbox(feedItems, idx)}
                onOpenFolderStrip={(libId, folderPath, folderName) =>
                  openStrip(libId, folderPath, folderName)
                }
                onBack={() => setLibraryTab('random')}
              />
            ) : libraryTab === 'folders' ? (
              <FolderShelf
                libraryId={activeLibrary.id}
                libraryName={activeLibrary.name}
                accent={activeLibrary.accent}
                prefix={folderPrefix}
                onChangePrefix={handleFolderPrefixChange}
                onOpenStripReader={(folderPath, folderName) =>
                  openStrip(activeLibrary.id, folderPath, folderName)
                }
                onSelectDirectItem={(_item, list, idx) =>
                  openLightbox(list, idx)
                }
              />
            ) : (
              <>
                <FeedToolbar
                  mediaFilter={mediaFilter}
                  onChangeFilter={setMediaFilter}
                  density={density}
                  onChangeDensity={setDensity}
                  boardStyle={boardStyle}
                  onChangeBoardStyle={setBoardStyle}
                  total={feedTotal}
                  standalone
                />
                <MasonryGrid
                  items={feedItems}
                  librariesById={librariesById}
                  density={density}
                  boardStyle={boardStyle}
                  hasMore={feedHasMore}
                  loading={feedLoading}
                  onLoadMore={handleLoadMore}
                  onSelectItem={(_item, idx) => openLightbox(feedItems, idx)}
                  onToggleFavorite={handleToggleFavorite}
                  onOpenFolderStrip={(libId, folderPath, folderName) =>
                    openStrip(libId, folderPath, folderName)
                  }
                />
              </>
            )}
          </>
        ) : mainTab === 'reel' ? (
          /* === Douyin-style Fullscreen Framed Reel View === */
          <ReelView
            items={feedItems}
            librariesById={librariesById}
            title="漫游放映厅"
            hasMore={feedHasMore}
            loading={feedLoading}
            onLoadMore={handleLoadMore}
            onShuffle={handleShuffle}
            onToggleFavorite={handleToggleFavorite}
            onOpenLightbox={(idx) => openLightbox(feedItems, idx)}
            onOpenFolderStrip={(libId, folderPath, folderName) =>
              openStrip(libId, folderPath, folderName)
            }
          />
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
                onClick={() => goMainTab('settings')}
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
        ) : mainTab === 'settings' ? (
          /* === Full-Page Settings & Weights Tab === */
          <SettingsView
            config={config}
            libraries={libraries}
            networkUrls={networkUrls}
            totalItems={totalItems}
            scanDurationMs={scanDurationMs}
            onSaveConfig={handleSaveConfig}
            onRescanned={(res) => {
              setLibraries(res.libraries);
              setTotalItems(res.totalItems);
              setScanDurationMs(res.scanDurationMs);
              setSeed(makeRandomSeed());
            }}
          />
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
                boardStyle={boardStyle}
                onChangeBoardStyle={setBoardStyle}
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
                boardStyle={boardStyle}
                hasMore={feedHasMore}
                loading={feedLoading}
                onLoadMore={handleLoadMore}
                onSelectItem={(_item, idx) => openLightbox(feedItems, idx)}
                onToggleFavorite={handleToggleFavorite}
                onOpenFolderStrip={(libId, folderPath, folderName) =>
                  openStrip(libId, folderPath, folderName)
                }
              />
            )}
          </div>
        ) : (
          /* === Discovery Home Feed === */
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <LibraryPicker
                libraries={libraries}
                open={libraryPickerOpen}
                onOpenChange={setPickerOpen}
                onSelectLibrary={(id) => enterLibrary(id, 'random', true)}
                onOpenHub={() => goMainTab('hub', true)}
              />

              <FeedToolbar
                mediaFilter={mediaFilter}
                onChangeFilter={setMediaFilter}
                density={density}
                onChangeDensity={setDensity}
                boardStyle={boardStyle}
                onChangeBoardStyle={setBoardStyle}
                total={feedTotal}
              />
            </div>

            {/* Curated Asymmetric 3-Card Hero Bento Showcase */}
            {boardStyle === 'dynamic' && !searchQuery && feedItems.length >= 4 && (
              <HeroBento
                items={feedItems.slice(0, 3)}
                librariesById={librariesById}
                onSelect={(idx) => openLightbox(feedItems, idx)}
                onToggleFavorite={handleToggleFavorite}
              />
            )}

            <MasonryGrid
              items={
                boardStyle === 'dynamic' && !searchQuery && feedItems.length >= 4
                  ? feedItems.slice(3)
                  : feedItems
              }
              indexOffset={
                boardStyle === 'dynamic' && !searchQuery && feedItems.length >= 4 ? 3 : 0
              }
              librariesById={librariesById}
              density={density}
              boardStyle={boardStyle}
              hasMore={feedHasMore}
              loading={feedLoading}
              onLoadMore={handleLoadMore}
              onSelectItem={(_item, idx) => openLightbox(feedItems, idx)}
              onToggleFavorite={handleToggleFavorite}
              onOpenFolderStrip={(libId, folderPath, folderName) =>
                openStrip(libId, folderPath, folderName)
              }
            />
          </div>
        )}
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 glass-panel border-t safe-pb">
        <div className="grid grid-cols-5 h-14">
          <button
            onClick={() => goMainTab('discovery')}
            className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer"
            style={{ color: !activeLibraryId && mainTab === 'discovery' ? 'var(--accent)' : 'var(--text-muted)' }}
          >
            <Sparkles className="w-5 h-5" />
            发现
          </button>
          <button
            onClick={() => goMainTab('reel')}
            className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer"
            style={{ color: !activeLibraryId && mainTab === 'reel' ? 'var(--accent)' : 'var(--text-muted)' }}
          >
            <Film className="w-5 h-5" />
            漫游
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
            onClick={() => goMainTab('settings')}
            className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer"
            style={{ color: !activeLibraryId && mainTab === 'settings' ? 'var(--accent)' : 'var(--text-muted)' }}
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
          onClose={closeLightbox}
          onToggleFavorite={handleToggleFavorite}
          onOpenFolderStrip={(libraryId, folderPath, folderName) =>
            openStrip(libraryId, folderPath, folderName, true)
          }
          onLoadMore={handleLoadMore}
        />
      )}

      {stripState && (
        <StripReader
          libraryId={stripState.libraryId}
          folderPath={stripState.folderPath}
          folderName={stripState.folderName}
          onClose={closeStrip}
          onToggleFavorite={handleToggleFavorite}
        />
      )}
    </div>
  );
}

function HeroBento({
  items,
  librariesById,
  onSelect,
  onToggleFavorite,
}: {
  items: MediaItem[];
  librariesById: Map<string, LibraryInfo>;
  onSelect: (index: number) => void;
  onToggleFavorite: (item: MediaItem) => void;
}) {
  const renderCard = (item: MediaItem, idx: number, extraCls: string, isHero = false) => {
    const lib = librariesById.get(item.libraryId);
    const accent = lib?.accent || '#f59e0b';
    return (
      <div
        key={item.id}
        onClick={() => onSelect(idx)}
        className={`group relative overflow-hidden rounded-2xl cursor-pointer ring-1 ring-white/15 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-2xl ${extraCls}`}
        style={{ background: 'var(--bg-card)' }}
      >
        {item.type === 'video' ? (
          <video
            src={`${mediaUrl(item.id)}#t=0.5`}
            preload="metadata"
            muted
            playsInline
            className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-[1.04]"
          />
        ) : (
          <img
            src={thumbUrl(item.id, isHero ? 900 : 520, item.mtimeMs)}
            alt={item.fileName}
            className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-[1.04]"
          />
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent" />
        <div className="absolute top-2.5 right-2.5">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(item);
            }}
            className="w-8 h-8 rounded-full bg-black/45 hover:bg-black/75 backdrop-blur-md border border-white/15 flex items-center justify-center text-white cursor-pointer transition-transform active:scale-90"
          >
            <Heart
              className={`w-4 h-4 ${item.isFavorite ? 'fill-rose-500 text-rose-500' : 'text-white'}`}
            />
          </button>
        </div>
        <div className="pointer-events-none absolute inset-x-3 bottom-3 flex items-end justify-between gap-2">
          <div className="min-w-0">
            <span
              className="inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full text-white backdrop-blur-md mb-1 border border-white/15"
              style={{ background: `${accent}88` }}
            >
              {lib?.name || item.libraryId}
            </span>
            <p className={`font-semibold text-white truncate drop-shadow ${isHero ? 'text-sm sm:text-base' : 'text-xs'}`}>
              {item.folderPath ? item.folderName : item.fileName}
            </p>
          </div>
        </div>
      </div>
    );
  };

  return (
    <section className="grid grid-cols-2 md:grid-cols-12 gap-3 sm:gap-4">
      {renderCard(items[0], 0, 'col-span-2 md:col-span-7 h-[230px] sm:h-[340px] md:h-[400px]', true)}
      <div className="col-span-2 md:col-span-5 grid grid-cols-2 md:grid-cols-1 md:grid-rows-2 gap-3 sm:gap-4 h-[155px] sm:h-[200px] md:h-[400px]">
        {renderCard(items[1], 1, 'h-full')}
        {renderCard(items[2], 2, 'h-full')}
      </div>
    </section>
  );
}

function FeedToolbar({
  mediaFilter,
  onChangeFilter,
  density,
  onChangeDensity,
  boardStyle,
  onChangeBoardStyle,
  total,
  standalone = false,
}: {
  mediaFilter: MediaFilter;
  onChangeFilter: (f: MediaFilter) => void;
  density: Density;
  onChangeDensity: (d: Density) => void;
  boardStyle: BoardStyle;
  onChangeBoardStyle: (s: BoardStyle) => void;
  total: number;
  standalone?: boolean;
}) {
  return (
    <div
      className={`flex items-center gap-2 text-[11px] ${
        standalone ? 'w-full justify-between' : 'shrink-0'
      }`}
    >
      <span
        className={`${standalone ? 'inline' : 'hidden sm:inline'} tabular-nums`}
        style={{ color: 'var(--text-dim)' }}
      >
        {total} 项
      </span>

      <div className="flex items-center gap-1.5 sm:gap-2">
        <div
          className="flex items-center rounded-full p-0.5 border h-8"
          style={{ background: 'var(--bg-chip)', borderColor: 'var(--border)' }}
        >
          {[
            { id: 'dynamic', label: '展板' },
            { id: 'polaroid', label: '拍立得' },
            { id: 'seamless', label: '无缝' },
          ].map((s) => (
            <button
              key={s.id}
              onClick={() => onChangeBoardStyle(s.id as BoardStyle)}
              className="px-2 sm:px-2.5 h-full rounded-full transition-colors cursor-pointer"
              style={{
                background: boardStyle === s.id ? 'var(--accent-soft)' : 'transparent',
                color: boardStyle === s.id ? 'var(--accent)' : 'var(--text-muted)',
              }}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div
          className="flex items-center rounded-full p-0.5 border h-8"
          style={{ background: 'var(--bg-chip)', borderColor: 'var(--border)' }}
        >
          {[
            { id: 'all', label: '全部' },
            { id: 'image', label: '图' },
            { id: 'video', label: '视频' },
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => onChangeFilter(f.id as MediaFilter)}
              className="px-2.5 h-full rounded-full transition-colors cursor-pointer"
              style={{
                background: mediaFilter === f.id ? 'var(--bg-card)' : 'transparent',
                color: mediaFilter === f.id ? 'var(--text)' : 'var(--text-muted)',
              }}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div
          className="hidden lg:flex items-center rounded-full p-0.5 border h-8"
          style={{ background: 'var(--bg-chip)', borderColor: 'var(--border)' }}
        >
          {[
            { id: 'cozy', label: '宽松' },
            { id: 'normal', label: '适中' },
            { id: 'compact', label: '紧凑' },
          ].map((d) => (
            <button
              key={d.id}
              onClick={() => onChangeDensity(d.id as Density)}
              className="px-2.5 h-full rounded-full transition-colors cursor-pointer"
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
    </div>
  );
}
