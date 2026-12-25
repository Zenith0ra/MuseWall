import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  Download,
  Heart,
  Maximize2,
  Palette,
  Pause,
  Play,
  RotateCw,
  Shuffle,
  X,
} from 'lucide-react';
import { mediaUrl, thumbUrl, triggerMediaDownload } from '../api';
import type { LibraryInfo, MediaItem } from '../types';

export type ReelStyleId = 'scrapbook' | 'vinyl' | 'magazine' | 'polaroid' | 'film' | 'gallery';

const REEL_STYLES: Array<{
  id: ReelStyleId;
  name: string;
  desc: string;
  swatch: string;
  isLight: boolean;
}> = [
  { id: 'scrapbook', name: '少女手账', desc: '点阵本页 + 牛皮纸拼贴邮票', swatch: 'linear-gradient(135deg, #f5ede0, #9ab898)', isLight: true },
  { id: 'vinyl', name: '黑胶唱机', desc: '暖木台面 + 旋转黑胶唱臂', swatch: 'linear-gradient(135deg, #dfd4c3, #111114)', isLight: true },
  { id: 'magazine', name: '时尚刊物', desc: '衬线刊头 + 封面条形码', swatch: 'linear-gradient(135deg, #faf8f3, #181614)', isLight: true },
  { id: 'polaroid', name: '百叶窗拍立得', desc: '午夜斜影光 + 实体 SX-70', swatch: 'linear-gradient(135deg, #1b2025, #f8f5ee)', isLight: false },
  { id: 'film', name: '富士胶片', desc: '35mm 竖齿孔 + 橙红日期码', swatch: 'linear-gradient(135deg, #121214, #f59e0b)', isLight: false },
  { id: 'gallery', name: '东京白墙', desc: '浅橡木框 + 天光白墙展签', swatch: 'linear-gradient(135deg, #eceae4, #c7a77c)', isLight: true },
];

const AUTO_INTERVALS = [2, 3, 5, 8, 12];

function readSavedStyle(): ReelStyleId {
  const s = localStorage.getItem('musewall_reel_style');
  if (s && REEL_STYLES.some((p) => p.id === s)) return s as ReelStyleId;
  return 'scrapbook';
}

function readSavedTilt(): boolean {
  const s = localStorage.getItem('musewall_reel_tilt');
  return s === null ? true : s === 'true';
}

function readSavedAutoSec(): number {
  const n = Number(localStorage.getItem('musewall_reel_auto_sec'));
  return AUTO_INTERVALS.includes(n) ? n : 3;
}

import { getNormalizedTilt } from '../utils/media';

// Deterministic organic tilt angle in [-2.6°, +2.6°] per item id
function getTiltDeg(id: string): number {
  const norm = getNormalizedTilt(id);
  const signed = norm >= 0 ? Math.max(0.85, norm * 2.6) : Math.min(-0.85, norm * 2.6);
  return Math.round(signed * 10) / 10;
}

interface HeartBurstItem {
  id: number;
  x: number;
  y: number;
}

interface ReelViewProps {
  items: MediaItem[];
  librariesById: Map<string, LibraryInfo>;
  title: string;
  hasMore: boolean;
  loading: boolean;
  fullOverlay?: boolean;
  paused?: boolean;
  onLoadMore: () => void;
  onShuffle: () => void;
  onToggleFavorite: (item: MediaItem) => void;
  onOpenLightbox: (index: number) => void;
  onOpenFolderStrip: (libraryId: string, folderPath: string, folderName: string) => void;
  onBack?: () => void;
}

export function ReelView({
  items,
  librariesById,
  title,
  hasMore,
  loading,
  fullOverlay = false,
  paused = false,
  onLoadMore,
  onShuffle,
  onToggleFavorite,
  onOpenLightbox,
  onOpenFolderStrip,
  onBack,
}: ReelViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [styleId, setStyleId] = useState<ReelStyleId>(() => readSavedStyle());
  const [tiltEnabled, setTiltEnabled] = useState<boolean>(() => readSavedTilt());
  const [styleMenuOpen, setStyleMenuOpen] = useState(false);
  const [showChrome, setShowChrome] = useState(true);
  const [autoPlay, setAutoPlay] = useState(false);
  const [autoSec, setAutoSec] = useState<number>(() => readSavedAutoSec());
  const [bursts, setBursts] = useState<HeartBurstItem[]>([]);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const tapTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ t: number; x: number; y: number } | null>(null);
  const burstSeqRef = useRef(0);

  const activeStyle = REEL_STYLES.find((s) => s.id === styleId) || REEL_STYLES[0];
  const isLightScene = activeStyle.isLight;

  useEffect(() => {
    localStorage.setItem('musewall_reel_style', styleId);
  }, [styleId]);

  useEffect(() => {
    localStorage.setItem('musewall_reel_tilt', String(tiltEnabled));
  }, [tiltEnabled]);

  useEffect(() => {
    localStorage.setItem('musewall_reel_auto_sec', String(autoSec));
  }, [autoSec]);

  const firstId = items[0]?.id;
  useEffect(() => {
    if (scrollRef.current && firstId) {
      scrollRef.current.scrollTo({ top: 0 });
      setActiveIndex(0);
    }
  }, [firstId]);

  useEffect(() => {
    if (items.length === 0) {
      setActiveIndex(0);
    } else if (activeIndex >= items.length) {
      setActiveIndex(items.length - 1);
    }
  }, [items.length, activeIndex]);

  useEffect(() => {
    if (hasMore && !loading && activeIndex >= items.length - 6) {
      onLoadMore();
    }
  }, [activeIndex, items.length, hasMore, loading, onLoadMore]);

  const scrollToSlide = useCallback(
    (idx: number) => {
      const el = scrollRef.current;
      if (!el) return;
      const clamped = Math.max(0, Math.min(items.length - 1, idx));
      el.scrollTo({ top: clamped * el.clientHeight, behavior: 'smooth' });
    },
    [items.length]
  );

  useEffect(() => {
    if (!paused) return;
    scrollRef.current?.querySelectorAll('video').forEach((v) => {
      try {
        v.pause();
      } catch {
        // ignore
      }
    });
  }, [paused]);

  const activeItem = items[activeIndex];
  useEffect(() => {
    if (!autoPlay || paused || items.length <= 1) return;
    if (activeItem?.type === 'video') return;
    const timer = window.setInterval(() => {
      const next = activeIndex + 1;
      if (next < items.length) {
        scrollToSlide(next);
      } else {
        setAutoPlay(false);
      }
    }, autoSec * 1000);
    return () => window.clearInterval(timer);
  }, [autoPlay, paused, autoSec, activeIndex, items.length, activeItem?.type, scrollToSlide]);

  useEffect(() => {
    if (paused) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        scrollToSlide(activeIndex + 1);
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        scrollToSlide(activeIndex - 1);
      } else if (e.key === ' ') {
        e.preventDefault();
        setAutoPlay((p) => !p);
      } else if (e.key === 'f' || e.key === 'F') {
        if (activeItem) onToggleFavorite(activeItem);
      } else if (e.key === 'Escape' && styleMenuOpen) {
        setStyleMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [paused, activeIndex, activeItem, styleMenuOpen, scrollToSlide, onToggleFavorite]);

  useEffect(() => {
    return () => {
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    };
  }, []);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el || el.clientHeight === 0) return;
    const idx = Math.round(el.scrollTop / el.clientHeight);
    if (idx !== activeIndex && idx >= 0 && idx < items.length) {
      setActiveIndex(idx);
    }
  };

  const triggerHeartBurst = (clientX: number, clientY: number, item: MediaItem) => {
    if (!item.isFavorite) {
      onToggleFavorite(item);
    }
    const id = ++burstSeqRef.current;
    setBursts((prev) => [...prev, { id, x: clientX, y: clientY }]);
    window.setTimeout(() => {
      setBursts((prev) => prev.filter((b) => b.id !== id));
    }, 780);
  };

  const handleStageTap = (e: React.MouseEvent<HTMLElement>, item: MediaItem) => {
    const now = Date.now();
    const last = lastTapRef.current;
    if (last && now - last.t < 280 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 42) {
      if (tapTimerRef.current) {
        window.clearTimeout(tapTimerRef.current);
        tapTimerRef.current = null;
      }
      lastTapRef.current = null;
      triggerHeartBurst(e.clientX, e.clientY, item);
      return;
    }

    lastTapRef.current = { t: now, x: e.clientX, y: e.clientY };
    if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    tapTimerRef.current = window.setTimeout(() => {
      setStyleMenuOpen(false);
      setShowChrome((c) => !c);
      tapTimerRef.current = null;
    }, 240);
  };

  const cycleAutoInterval = () => {
    setAutoSec((s) => {
      const idx = AUTO_INTERVALS.indexOf(s);
      return AUTO_INTERVALS[(idx + 1) % AUTO_INTERVALS.length];
    });
  };

  const activeLib = activeItem ? librariesById.get(activeItem.libraryId) : null;
  const dockPillCls = isLightScene
    ? 'bg-[#2a231c]/75 hover:bg-[#1e1812]/90 border-white/20 text-white'
    : 'bg-black/50 hover:bg-black/75 border-white/15 text-white';

  return (
    <div
      className={`fixed inset-x-0 z-20 overflow-hidden select-none ${
        isLightScene ? 'text-[#241e18]' : 'text-white'
      } ${fullOverlay ? 'inset-y-0 z-40' : 'top-0 md:top-14 bottom-14 md:bottom-0'}`}
    >
      {/* Top Auto-Play Progress Bar */}
      {autoPlay && activeItem && activeItem.type !== 'video' && (
        <div className={`absolute top-0 inset-x-0 h-[2px] z-30 ${isLightScene ? 'bg-black/10' : 'bg-white/10'}`}>
          <div
            key={`${activeIndex}-${autoSec}-${autoPlay}`}
            className="h-full bg-amber-500 animate-slide-progress"
            style={{ animationDuration: `${autoSec}s` }}
          />
        </div>
      )}

      {/* Top Translucent Header */}
      <div
        className={`absolute top-0 inset-x-0 z-30 px-3 sm:px-5 pt-2.5 pb-6 flex items-center justify-between gap-2 transition-opacity duration-200 safe-pt ${
          isLightScene
            ? 'bg-gradient-to-b from-black/10 via-black/[0.03] to-transparent'
            : 'bg-gradient-to-b from-black/60 via-black/20 to-transparent'
        } ${showChrome ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {onBack && (
            <button
              onClick={onBack}
              className={`p-2 rounded-full backdrop-blur-md border cursor-pointer shrink-0 ${
                isLightScene
                  ? 'bg-white/75 hover:bg-white border-black/10 text-[#241e18]'
                  : 'bg-black/45 hover:bg-black/70 border-white/15 text-white'
              }`}
              aria-label="返回"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div
            className={`px-3 py-1 rounded-full backdrop-blur-md border min-w-0 ${
              isLightScene
                ? 'bg-white/70 border-black/10 text-[#241e18]'
                : 'bg-black/35 border-white/15 text-white'
            }`}
          >
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold truncate">{title}</span>
              <span className={`text-[10px] tabular-nums shrink-0 ${isLightScene ? 'text-[#6c5f50]' : 'text-white/65'}`}>
                {items.length > 0 ? `${activeIndex + 1}/${items.length}` : '0/0'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div
            className={`flex items-center rounded-full backdrop-blur-md border overflow-hidden ${
              isLightScene
                ? 'bg-white/75 border-black/10 text-[#241e18]'
                : 'bg-black/45 border-white/15 text-white'
            }`}
          >
            <button
              onClick={() => setAutoPlay((p) => !p)}
              className={`flex items-center gap-1 pl-2.5 pr-2 py-1.5 text-[11px] font-medium cursor-pointer transition-colors ${
                autoPlay
                  ? 'bg-amber-500 text-black'
                  : isLightScene
                  ? 'hover:bg-black/5'
                  : 'hover:bg-white/10'
              }`}
              title="自动翻页 (Space)"
            >
              {autoPlay ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
            <button
              onClick={cycleAutoInterval}
              className={`px-2 py-1.5 text-[11px] tabular-nums font-medium cursor-pointer border-l transition-colors ${
                autoPlay
                  ? 'bg-amber-500/85 border-black/15 text-black hover:bg-amber-400'
                  : isLightScene
                  ? 'border-black/10 text-[#4a4136] hover:bg-black/5'
                  : 'border-white/15 text-white/85 hover:bg-white/10'
              }`}
              title="切换间隔 (2→3→5→8→12秒)"
            >
              {autoSec}s
            </button>
          </div>

          <button
            onClick={onShuffle}
            className={`p-2 rounded-full backdrop-blur-md border cursor-pointer ${
              isLightScene
                ? 'bg-white/75 hover:bg-white border-black/10 text-[#241e18]'
                : 'bg-black/45 hover:bg-black/70 border-white/15 text-white'
            }`}
            title="换一批"
          >
            <Shuffle className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Vertical Snap Scroll Feed */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="w-full h-full overflow-y-auto no-scrollbar reel-scroll"
      >
        {items.length === 0 && !loading && (
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 opacity-60 text-sm">
            <p>暂无可漫游的图片或视频</p>
          </div>
        )}

        {items.map((item, idx) => {
          const isNear = Math.abs(idx - activeIndex) <= 2;
          const isCurrent = idx === activeIndex;
          const lib = librariesById.get(item.libraryId);
          // Keep Vinyl tilt gentle so the turntable tonearm aligns crisply with the disc
          const rawTilt = tiltEnabled ? getTiltDeg(item.id) : 0;
          const tilt = styleId === 'vinyl' ? Math.round(rawTilt * 0.35 * 10) / 10 : rawTilt;

          return (
            <section
              key={item.id}
              onClick={(e) => handleStageTap(e, item)}
              className={`reel-slide relative w-full h-full flex items-center justify-center overflow-hidden px-4 sm:px-10 pt-14 pb-16 ${
                styleId === 'scrapbook'
                  ? 'bg-scrapbook-paper'
                  : styleId === 'vinyl'
                  ? 'bg-vinyl-deck'
                  : styleId === 'magazine'
                  ? 'bg-magazine-studio'
                  : styleId === 'polaroid'
                  ? 'bg-polaroid-blinds'
                  : styleId === 'film'
                  ? 'bg-film-lighttable'
                  : 'bg-tokyo-gallery'
              }`}
            >
              {/* Scene-specific environmental detail */}
              {styleId === 'scrapbook' && (
                <div className="pointer-events-none absolute inset-y-0 left-1 w-5 notebook-holes opacity-85" />
              )}

              {/* Unified Fixed-Size Framed Composition */}
              {isNear && (
                <div
                  className="relative z-10 flex flex-col items-center justify-center transition-transform duration-500 ease-out"
                  style={{
                    transform: tilt !== 0 ? `rotate(${tilt}deg)` : undefined,
                  }}
                >
                  <ExhibitionScene
                    styleId={styleId}
                    item={item}
                    libName={lib?.name || ''}
                    libAccent={lib?.accent || '#f472b6'}
                    index={idx}
                    isCurrent={isCurrent}
                  />
                </div>
              )}
            </section>
          );
        })}

        {loading && items.length === 0 && (
          <div className="w-full h-full flex items-center justify-center">
            <span className="w-7 h-7 rounded-full border-2 border-amber-500 border-t-transparent animate-spin" />
          </div>
        )}
      </div>

      {/* Right-Side Douyin-style Action Dock */}
      {activeItem && (
        <div
          className={`absolute right-2.5 sm:right-5 bottom-16 sm:bottom-12 z-30 flex flex-col items-center gap-3 transition-opacity duration-200 ${
            showChrome ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <button
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(activeItem);
            }}
            className="flex flex-col items-center gap-1 cursor-pointer active:scale-90 transition-transform"
          >
            <div className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full backdrop-blur-md border flex items-center justify-center shadow-lg ${dockPillCls}`}>
              <Heart
                className={`w-5 h-5 transition-colors ${
                  activeItem.isFavorite ? 'fill-rose-500 text-rose-500' : 'text-white'
                }`}
              />
            </div>
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-black/60 backdrop-blur-sm text-white leading-none">
              {activeItem.isFavorite ? '已赞' : '收藏'}
            </span>
          </button>

          <button
            onClick={(e) => {
              e.stopPropagation();
              setStyleMenuOpen((o) => !o);
            }}
            className="flex flex-col items-center gap-1 cursor-pointer active:scale-90 transition-transform"
          >
            <div
              className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full backdrop-blur-md border flex items-center justify-center shadow-lg transition-colors ${
                styleMenuOpen
                  ? 'bg-amber-500 text-black border-amber-300'
                  : dockPillCls
              }`}
            >
              <Palette className="w-5 h-5" />
            </div>
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-black/60 backdrop-blur-sm text-white leading-none">
              场景
            </span>
          </button>

          <button
            onClick={(e) => {
              e.stopPropagation();
              triggerMediaDownload(activeItem);
              setSavedFeedback(true);
              window.setTimeout(() => setSavedFeedback(false), 1600);
            }}
            className="flex flex-col items-center gap-1 cursor-pointer active:scale-90 transition-transform"
          >
            <div className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full backdrop-blur-md border flex items-center justify-center shadow-lg ${dockPillCls}`}>
              {savedFeedback ? (
                <Check className="w-5 h-5 text-emerald-400" />
              ) : (
                <Download className="w-5 h-5 text-white" />
              )}
            </div>
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-black/60 backdrop-blur-sm text-white leading-none">
              {savedFeedback ? '下载中' : '保存'}
            </span>
          </button>

          <button
            onClick={(e) => {
              e.stopPropagation();
              onOpenLightbox(activeIndex);
            }}
            className="flex flex-col items-center gap-1 cursor-pointer active:scale-90 transition-transform"
          >
            <div className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full backdrop-blur-md border flex items-center justify-center shadow-lg ${dockPillCls}`}>
              <Maximize2 className="w-5 h-5 text-white" />
            </div>
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-black/60 backdrop-blur-sm text-white leading-none">
              原图
            </span>
          </button>

          {activeItem.folderPath && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onOpenFolderStrip(activeItem.libraryId, activeItem.folderPath, activeItem.folderName);
              }}
              className="flex flex-col items-center gap-1 cursor-pointer active:scale-90 transition-transform"
            >
              <div className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full backdrop-blur-md border flex items-center justify-center shadow-lg ${dockPillCls}`}>
                <BookOpen className="w-5 h-5 text-white" />
              </div>
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-black/60 backdrop-blur-sm text-white leading-none">
                整套
              </span>
            </button>
          )}
        </div>
      )}

      {/* Bottom-Left Subtle Caption */}
      {activeItem && (
        <div
          className={`pointer-events-none absolute left-3.5 sm:left-6 right-16 sm:right-24 bottom-3.5 sm:bottom-6 z-20 transition-opacity duration-200 ${
            showChrome ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <div className="flex items-center gap-1.5 mb-0.5">
            {activeLib && (
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: activeLib.accent }} />
            )}
            <span
              className={`text-xs font-semibold truncate ${
                isLightScene ? 'text-[#2b241d]' : 'text-white/95 drop-shadow'
              }`}
            >
              {activeLib?.name || activeItem.libraryId}
            </span>
          </div>
          <p
            className={`text-[11px] truncate ${
              isLightScene ? 'text-[#655849]' : 'text-white/70 drop-shadow'
            }`}
          >
            {activeItem.folderPath ? `${activeItem.folderName} · ` : ''}
            {activeItem.fileName}
          </p>
        </div>
      )}

      {/* Scene & Tilt Picker Popover */}
      {styleMenuOpen && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setStyleMenuOpen(false)} />
          <div className="absolute right-3 sm:right-20 bottom-20 sm:bottom-20 z-40 w-[min(312px,calc(100vw-24px))] rounded-2xl border border-white/15 bg-[#12141c]/95 backdrop-blur-xl shadow-2xl p-3.5 space-y-3 animate-dropdown-in text-white">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">切换展陈场景</span>
              <button
                onClick={() => setStyleMenuOpen(false)}
                className="p-1 rounded-full hover:bg-white/10 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {REEL_STYLES.map((preset) => {
                const active = styleId === preset.id;
                return (
                  <button
                    key={preset.id}
                    onClick={() => setStyleId(preset.id)}
                    className={`text-left p-2 rounded-xl border transition-all cursor-pointer ${
                      active
                        ? 'border-amber-400 bg-amber-500/15'
                        : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.09]'
                    }`}
                  >
                    <div
                      className="h-7 w-full rounded-lg mb-1.5 border border-white/15"
                      style={{ background: preset.swatch }}
                    />
                    <p className="text-[11px] font-semibold leading-tight">{preset.name}</p>
                    <p className="text-[10px] text-white/55 truncate mt-0.5">{preset.desc}</p>
                  </button>
                );
              })}
            </div>

            <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white/[0.05] border border-white/10 cursor-pointer">
              <div className="flex items-center gap-2">
                <RotateCw className="w-3.5 h-3.5 text-amber-400" />
                <div>
                  <p className="text-xs font-medium">灵动微倾</p>
                  <p className="text-[10px] text-white/50">每张随机微斜，像手摆画作</p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={tiltEnabled}
                onChange={(e) => setTiltEnabled(e.target.checked)}
                className="accent-amber-400 w-4 h-4"
              />
            </label>
          </div>
        </>
      )}

      {/* Double-Tap Heart Burst Particles */}
      {bursts.map((b) => (
        <div
          key={b.id}
          className="pointer-events-none fixed z-50 animate-heart-burst"
          style={{ left: b.x, top: b.y }}
        >
          <Heart className="w-20 h-20 fill-rose-500 text-rose-400 drop-shadow-[0_0_18px_rgba(244,63,94,0.85)]" />
        </div>
      ))}
    </div>
  );
}

// Crisp uncropped photo inside a clean solid matte surface (zero muddy blur!)
function ArtAperture({
  item,
  isCurrent,
  matteClass = 'bg-[#f3ede2]',
  className = '',
}: {
  item: MediaItem;
  isCurrent: boolean;
  matteClass?: string;
  className?: string;
}) {
  return (
    <div className={`relative overflow-hidden flex items-center justify-center ${matteClass} ${className}`}>
      {item.type === 'video' ? (
        <video
          src={isCurrent ? mediaUrl(item.id) : `${mediaUrl(item.id)}#t=0.5`}
          controls={isCurrent}
          autoPlay={isCurrent}
          loop
          playsInline
          preload={isCurrent ? 'auto' : 'metadata'}
          className="w-full h-full object-contain"
        />
      ) : (
        <img
          src={isCurrent ? mediaUrl(item.id) : thumbUrl(item.id, 900, item.mtimeMs)}
          alt={item.fileName}
          draggable={false}
          className="w-full h-full object-contain"
        />
      )}
    </div>
  );
}

function ExhibitionScene({
  styleId,
  item,
  libName,
  libAccent,
  index,
  isCurrent,
}: {
  styleId: ReelStyleId;
  item: MediaItem;
  libName: string;
  libAccent: string;
  index: number;
  isCurrent: boolean;
}) {
  const num = String(index + 1).padStart(3, '0');
  const subtitle = item.folderPath ? item.folderName : libName;

  /* === 1. 少女手账：点阵本 + 拼贴牛皮纸 + 双色和纸胶带 + 邮票邮戳 === */
  if (styleId === 'scrapbook') {
    return (
      <div className="relative w-[min(82vw,356px)] sm:w-[min(52vh,400px)] aspect-[3/3.9] flex items-center justify-center">
        {/* Background kraft paper scrap */}
        <div
          className="pointer-events-none absolute -inset-x-1.5 inset-y-2 rounded-[3px] bg-[#d6be9c] shadow-[0_12px_28px_rgba(68,52,34,0.22)]"
          style={{ transform: 'rotate(-4deg)' }}
        />
        {/* Secondary cream memo note peeking out */}
        <div
          className="pointer-events-none absolute top-1 -right-2.5 w-32 h-36 bg-[#ebe3d4] border border-[#d4c8b4] shadow-md rounded-[2px]"
          style={{
            transform: 'rotate(5deg)',
            backgroundImage: 'repeating-linear-gradient(0deg, transparent 0 11px, rgba(145,126,98,0.2) 11px 12px)',
          }}
        />

        {/* Main cardstock print */}
        <div className="relative z-10 w-full h-full bg-[#fffdf8] p-3 pb-10 sm:p-3.5 sm:pb-11 rounded-[4px] shadow-[0_16px_38px_rgba(66,50,34,0.25)] border border-[#e7decd] flex flex-col">
          {/* Top-left sage striped washi tape */}
          <div className="washi-tape-sage pointer-events-none absolute -top-3 -left-3 w-20 h-6 -rotate-12 z-20 rounded-[1px]" />
          {/* Bottom-right rose striped washi tape */}
          <div className="washi-tape-rose pointer-events-none absolute -bottom-2.5 -right-3 w-20 h-6 -rotate-12 z-20 rounded-[1px]" />

          {/* Miniature postage stamp & postmark at top-right */}
          <div className="pointer-events-none absolute -top-4 -right-3 z-20 flex items-center">
            <svg width="58" height="44" viewBox="0 0 58 44" className="drop-shadow-sm">
              {/* Circular postmark cancel */}
              <g transform="translate(18, 22) rotate(-14)" opacity="0.55">
                <circle cx="0" cy="0" r="14" fill="none" stroke="#6c5a47" strokeWidth="1.2" />
                <circle cx="0" cy="0" r="10.5" fill="none" stroke="#6c5a47" strokeWidth="0.7" />
                <text x="0" y="2.5" textAnchor="middle" fontSize="5.5" fill="#6c5a47" fontFamily="monospace">{new Date(item.mtimeMs || Date.now()).getFullYear()}</text>
              </g>
              {/* Postage stamp */}
              <g transform="translate(26, 4) rotate(7)">
                <rect x="0" y="0" width="28" height="34" rx="1.5" fill="#faf4e8" stroke="#c8b89e" strokeWidth="1" strokeDasharray="2 1.5" />
                <rect x="3" y="3" width="22" height="22" fill={libAccent} opacity="0.78" />
                <text x="14" y="17" textAnchor="middle" fontSize="8" fill="#fff" fontFamily="serif" fontWeight="bold">M</text>
                <text x="14" y="30.5" textAnchor="middle" fontSize="4.6" fill="#6c5a47" fontFamily="monospace">MUSE 26</text>
              </g>
            </svg>
          </div>

          <ArtAperture
            item={item}
            isCurrent={isCurrent}
            matteClass="bg-[#f3ede2]"
            className="flex-1 w-full rounded-[2px] p-1"
          />

          <div className="absolute inset-x-3.5 bottom-2.5 flex items-center justify-between text-[#5b4d3e]">
            <span className="text-[11px] font-serif italic tracking-wide truncate max-w-[72%] pr-1.5 leading-snug">
              ✦ {subtitle}
            </span>
            <span className="text-[10px] font-mono opacity-65 tabular-nums">No.{num}</span>
          </div>
        </div>
      </div>
    );
  }

  /* === 2. 黑胶唱机：暖木唱机台 + 高反差旋转黑胶唱片 + 金属唱臂 === */
  if (styleId === 'vinyl') {
    return (
      <div className="flex flex-col items-center gap-5 -ml-4 sm:-ml-6">
        <div className="relative flex items-center">
          {/* Spinning 12-inch LP vinyl record peeking 42% out to the right */}
          <div
            className={`vinyl-disc pointer-events-none absolute -right-16 sm:-right-20 w-[min(60vw,268px)] sm:w-[min(42vh,316px)] aspect-square rounded-full flex items-center justify-center ${
              isCurrent ? 'animate-vinyl-spin' : ''
            }`}
          >
            {/* Center vinyl label tinted by library accent */}
            <div
              className="w-[37%] aspect-square rounded-full border-2 border-[#111] flex flex-col items-center justify-center shadow-inner text-white"
              style={{ background: libAccent }}
            >
              <span className="text-[7px] font-mono tracking-[0.2em] opacity-85 uppercase mb-1">SIDE A</span>
              <div className="w-3.5 h-3.5 rounded-full bg-[#dfd4c3] ring-2 ring-black/40 shadow-inner" />
              <span className="text-[7px] font-mono tracking-[0.14em] opacity-85 mt-1">33⅓ RPM</span>
            </div>
          </div>

          {/* Metallic turntable tonearm resting over the vinyl */}
          <svg
            viewBox="0 0 80 140"
            className="pointer-events-none absolute -top-6 -right-24 sm:-right-28 w-16 sm:w-20 h-28 sm:h-36 z-20 drop-shadow-md"
          >
            {/* Pivot base */}
            <circle cx="52" cy="18" r="13" fill="#463f38" stroke="#c8beb2" strokeWidth="1.8" />
            <circle cx="52" cy="18" r="6" fill="#9c9388" />
            {/* Counterweight */}
            <rect x="47" y="2" width="10" height="8" rx="2" fill="#2e2924" />
            {/* Tonearm shaft */}
            <path d="M52 18 L48 72 L30 112" fill="none" stroke="#d9d2c7" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M52 18 L48 72 L30 112" fill="none" stroke="#6d665f" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" />
            {/* Headshell cartridge */}
            <g transform="translate(27, 112) rotate(24)">
              <rect x="-5" y="0" width="10" height="16" rx="1.5" fill="#24201c" stroke="#a69c90" strokeWidth="0.9" />
              <rect x="-2" y="13" width="4" height="3" fill="#f59e0b" />
            </g>
          </svg>

          {/* Square cardstock Album Sleeve */}
          <div className="relative z-10 w-[min(66vw,292px)] sm:w-[min(46vh,342px)] aspect-square rounded-[5px] overflow-hidden shadow-[0_22px_50px_rgba(32,24,14,0.42)] border border-[#c9bda8] bg-[#1b1a18] p-2">
            <ArtAperture
              item={item}
              isCurrent={isCurrent}
              matteClass="bg-[#181715]"
              className="w-full h-full rounded-[2px]"
            />
            {/* Left sleeve spine crease shadow */}
            <div className="pointer-events-none absolute inset-y-0 left-0 w-3.5 bg-gradient-to-r from-black/50 via-white/10 to-transparent" />
            <div className="pointer-events-none absolute top-3 left-3.5 px-1.5 py-0.5 rounded-[2px] bg-black/55 text-[8px] font-mono tracking-[0.18em] text-white/85">
              STEREO · HI-FI
            </div>
          </div>
        </div>

        {/* Clean hi-fi track placard */}
        <div className="ml-4 sm:ml-6 px-4 py-1.5 rounded-full bg-[#efe7da]/85 border border-[#cfc2ae] shadow-sm flex items-center gap-2 text-[#2d241c] max-w-[280px]">
          <span className="text-[10px] font-mono font-semibold text-amber-700 shrink-0">#{num}</span>
          <span className="w-1 h-1 rounded-full bg-[#a89882] shrink-0" />
          <span className="text-[11px] font-medium truncate">{subtitle}</span>
        </div>
      </div>
    );
  }

  /* === 3. 时尚刊物：VOGUE / Kinfolk 杂志封面 + 条形码 === */
  if (styleId === 'magazine') {
    return (
      <div className="relative w-[min(82vw,364px)] sm:w-[min(53vh,410px)] aspect-[3/4.2] bg-[#faf8f3] rounded-[3px] shadow-[0_24px_55px_rgba(40,34,26,0.28)] border border-[#dfd8cb] flex flex-col overflow-hidden">
        {/* Left magazine spine fold */}
        <div className="pointer-events-none absolute inset-y-0 left-0 w-2.5 bg-gradient-to-r from-black/14 to-transparent z-20" />

        {/* Masthead */}
        <div className="px-4 pt-3 pb-2 text-center border-b border-[#1d1a16]/15 shrink-0">
          <div className="flex items-center justify-between text-[8px] font-mono tracking-[0.18em] text-[#6d6458] mb-0.5">
            <span>VOL. {new Date(item.mtimeMs || Date.now()).getFullYear()}</span>
            <span>ARCHIVE</span>
            <span>NO. {num}</span>
          </div>
          <h2 className="font-serif text-[22px] sm:text-[26px] font-bold tracking-[0.26em] text-[#181614] leading-none pl-[0.26em]">
            MUSEWALL
          </h2>
        </div>

        {/* Unified Center Art Plate */}
        <div className="flex-1 px-4 py-3 flex">
          <ArtAperture
            item={item}
            isCurrent={isCurrent}
            matteClass="bg-[#efebe2]"
            className="flex-1 w-full p-1.5 shadow-[inset_0_0_0_1px_rgba(24,22,20,0.08)]"
          />
        </div>

        {/* Bottom Swiss Editorial Footer with SVG barcode */}
        <div className="px-4 pb-3 pt-2 border-t border-[#1d1a16]/15 flex items-end justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <p className="text-[8px] font-mono tracking-[0.2em] uppercase text-[#7a6f60] mb-0.5">
              {libName}
            </p>
            <p className="font-serif text-sm font-semibold text-[#1d1a16] truncate leading-tight">
              {subtitle}
            </p>
          </div>

          <svg width="56" height="28" viewBox="0 0 56 28" className="shrink-0 opacity-85" aria-hidden="true">
            {[0, 3, 5, 9, 11, 14, 18, 20, 23, 27, 29, 32, 35, 39, 41, 45, 48, 51, 54].map((x, i) => (
              <rect key={x} x={x} y="1" width={i % 3 === 0 ? 2 : 1.1} height="20" fill="#1b1815" />
            ))}
            <text x="28" y="27" textAnchor="middle" fontSize="5.2" fontFamily="monospace" fill="#1b1815" letterSpacing="0.8">
              9 77{new Date(item.mtimeMs || Date.now()).getFullYear()} {num}
            </text>
          </svg>
        </div>
      </div>
    );
  }

  /* === 4. 百叶窗拍立得：午夜光影斜线 + 实体 Polaroid SX-70 === */
  if (styleId === 'polaroid') {
    return (
      <div className="w-[min(80vw,348px)] sm:w-[min(50vh,392px)] aspect-[3/3.65] bg-[#f8f5ee] p-3 pb-12 sm:p-3.5 sm:pb-14 rounded-[4px] shadow-[0_32px_72px_rgba(0,0,0,0.75)] flex flex-col relative">
        <div className="relative flex-1 w-full overflow-hidden rounded-[2px] bg-[#131518] shadow-[inset_0_2px_8px_rgba(0,0,0,0.45)]">
          <ArtAperture item={item} isCurrent={isCurrent} matteClass="bg-[#15171b]" className="w-full h-full" />
          {/* Subtle glossy instant-film reflection streak */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-transparent via-white/[0.06] to-white/[0.12]" />
        </div>
        <div className="absolute inset-x-4 bottom-3.5 flex items-baseline justify-between text-[#3a342e]">
          <span className="text-xs font-serif italic truncate max-w-[70%] pr-1.5 leading-snug">{subtitle}</span>
          <span className="text-[9px] font-mono tracking-[0.16em] text-[#7a7168] shrink-0">
            SX-70 · {num}
          </span>
        </div>
      </div>
    );
  }

  /* === 5. 富士胶片：35mm 竖向齿孔胶片 + 橙红日期码 === */
  if (styleId === 'film') {
    return (
      <div className="w-[min(84vw,366px)] sm:w-[min(54vh,410px)] aspect-[3/4.0] bg-[#151517] rounded-[6px] shadow-[0_28px_72px_rgba(0,0,0,0.86)] border border-white/10 flex overflow-hidden">
        {/* Left sprocket rail */}
        <div className="w-7 sm:w-8 bg-[#0e0e10] film-sprockets-v shrink-0" />

        {/* Center film gate */}
        <div className="flex-1 flex flex-col py-2.5 px-1.5 min-w-0">
          <div className="flex items-center justify-between text-[8px] font-mono tracking-[0.2em] text-amber-500/85 pb-1.5 px-1">
            <span>FUJIFILM 400</span>
            <span>▸ {num}A</span>
          </div>

          <div className="relative flex-1 w-full rounded-[2px] overflow-hidden border border-white/15 bg-black">
            <ArtAperture item={item} isCurrent={isCurrent} matteClass="bg-[#09090b]" className="w-full h-full" />
            {/* Classic glowing quartz camera date stamp */}
            <span className="pointer-events-none absolute bottom-2 right-2.5 text-[10px] font-mono font-bold tracking-[0.16em] text-orange-400/90 drop-shadow-[0_0_6px_rgba(251,146,60,0.75)]">
              &apos;{new Date(item.mtimeMs || Date.now()).toISOString().slice(2, 10).replace(/-/g, ' ')}
            </span>
          </div>

          <div className="flex items-center justify-between text-[8px] font-mono tracking-[0.14em] text-amber-500/70 pt-1.5 px-1">
            <span className="truncate max-w-[75%]">{subtitle}</span>
            <span>PRO</span>
          </div>
        </div>

        {/* Right sprocket rail */}
        <div className="w-7 sm:w-8 bg-[#0e0e10] film-sprockets-v shrink-0" />
      </div>
    );
  }

  /* === 6. 东京白墙：浅橡木画框 + 天光白墙 + 墙面展签 === */
  return (
    <div className="flex flex-col items-end gap-3.5">
      <div className="w-[min(82vw,360px)] sm:w-[min(52vh,404px)] aspect-[3/3.8] p-2.5 sm:p-3 bg-gradient-to-br from-[#d6b990] via-[#c4a274] to-[#ab895e] rounded-[2px] shadow-[0_24px_52px_rgba(68,56,42,0.28),inset_0_1px_0_rgba(255,255,255,0.45)] flex">
        <div className="flex-1 bg-[#fcfbf8] p-4 sm:p-5 shadow-[inset_0_2px_6px_rgba(0,0,0,0.12)] flex">
          <ArtAperture
            item={item}
            isCurrent={isCurrent}
            matteClass="bg-[#f4f1ea]"
            className="flex-1 w-full shadow-[0_1px_3px_rgba(0,0,0,0.18)]"
          />
        </div>
      </div>

      {/* Minimalist wall exhibition placard */}
      <div className="px-3 py-1.5 bg-white/90 border border-[#dad5ca] shadow-[0_4px_12px_rgba(0,0,0,0.08)] rounded-[2px] max-w-[200px] text-left">
        <p className="text-[10px] font-medium text-[#2c2721] truncate">{subtitle}</p>
        <p className="text-[8px] font-mono tracking-[0.14em] text-[#7a7165] mt-0.5">
          FIG.{num} · {libName}
        </p>
      </div>
    </div>
  );
}
