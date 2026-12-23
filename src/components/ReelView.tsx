import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Heart,
  Maximize2,
  Palette,
  Pause,
  Play,
  RotateCw,
  Shuffle,
  X,
} from 'lucide-react';
import { mediaUrl, thumbUrl } from '../api';
import type { LibraryInfo, MediaItem } from '../types';

export type ReelStyleId = 'editorial' | 'polaroid' | 'museum' | 'washi' | 'vinyl' | 'film';

const REEL_STYLES: Array<{
  id: ReelStyleId;
  name: string;
  desc: string;
  swatch: string;
}> = [
  { id: 'editorial', name: '流光画报', desc: '统一海报画幅 + 氛围光晕', swatch: 'linear-gradient(135deg, #312e81, #be185d)' },
  { id: 'polaroid', name: '手账拍立得', desc: '亚麻手账墙 + 和纸胶带', swatch: 'linear-gradient(135deg, #2b231c, #faf6ee)' },
  { id: 'museum', name: '美术馆展墙', desc: '轨道聚光灯 + 铭牌画框', swatch: 'linear-gradient(135deg, #191715, #d4b886)' },
  { id: 'washi', name: '和风画册', desc: '浅色日光桌面 + 棉纸装帧', swatch: 'linear-gradient(135deg, #e8e0d2, #fcfaf5)' },
  { id: 'vinyl', name: '黑胶封套', desc: '方正唱片封套 + 侧露黑胶', swatch: 'linear-gradient(135deg, #111827, #38bdf8)' },
  { id: 'film', name: '胶片暗房', desc: '暖光观片台 + 35mm 齿孔', swatch: 'linear-gradient(135deg, #0b0b0c, #6b532f)' },
];

const AUTO_INTERVALS = [2, 3, 5, 8, 12];

function readSavedStyle(): ReelStyleId {
  const s = localStorage.getItem('musewall_reel_style') as string | null;
  if (s && REEL_STYLES.some((p) => p.id === s)) return s as ReelStyleId;
  return 'editorial';
}

function readSavedTilt(): boolean {
  const s = localStorage.getItem('musewall_reel_tilt');
  return s === null ? true : s === 'true';
}

function readSavedAutoSec(): number {
  const n = Number(localStorage.getItem('musewall_reel_auto_sec'));
  return AUTO_INTERVALS.includes(n) ? n : 3;
}

// Deterministic organic tilt angle in [-2.6°, +2.6°] per item id
function getTiltDeg(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  const norm = ((Math.abs(hash) % 1000) / 1000) * 2 - 1;
  const signed = norm >= 0 ? Math.max(0.8, norm * 2.5) : Math.min(-0.8, norm * 2.5);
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
  const tapTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ t: number; x: number; y: number } | null>(null);
  const burstSeqRef = useRef(0);

  const isLightScene = styleId === 'washi';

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

  const activeItem = items[activeIndex];
  useEffect(() => {
    if (!autoPlay || items.length <= 1) return;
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
  }, [autoPlay, autoSec, activeIndex, items.length, activeItem?.type, scrollToSlide]);

  useEffect(() => {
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
  }, [activeIndex, activeItem, styleMenuOpen, scrollToSlide, onToggleFavorite]);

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

  return (
    <div
      className={`fixed inset-x-0 z-20 overflow-hidden select-none ${
        isLightScene ? 'bg-[#e8e0d2] text-[#2a241d]' : 'bg-[#08090c] text-white'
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
            ? 'bg-gradient-to-b from-[#e8e0d2]/85 via-[#e8e0d2]/30 to-transparent'
            : 'bg-gradient-to-b from-black/65 via-black/20 to-transparent'
        } ${showChrome ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {onBack && (
            <button
              onClick={onBack}
              className={`p-2 rounded-full backdrop-blur-md border cursor-pointer shrink-0 ${
                isLightScene
                  ? 'bg-white/65 hover:bg-white/85 border-black/10 text-[#2a241d]'
                  : 'bg-black/45 hover:bg-black/70 border-white/15 text-white'
              }`}
              aria-label="返回"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold truncate">{title}</p>
            <p className={`text-[10px] tabular-nums ${isLightScene ? 'text-[#5b5145]' : 'text-white/65'}`}>
              {items.length > 0 ? `${activeIndex + 1} / ${items.length}` : '0 / 0'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div
            className={`flex items-center rounded-full backdrop-blur-md border overflow-hidden ${
              isLightScene
                ? 'bg-white/65 border-black/10 text-[#2a241d]'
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
                ? 'bg-white/65 hover:bg-white/85 border-black/10 text-[#2a241d]'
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
          const tilt = tiltEnabled ? getTiltDeg(item.id) : 0;

          return (
            <section
              key={item.id}
              onClick={(e) => handleStageTap(e, item)}
              className="reel-slide relative w-full h-full flex items-center justify-center overflow-hidden px-4 sm:px-10 pt-14 pb-16"
            >
              {/* === Integrated Full-Screen Scene Backdrop === */}
              <SceneBackdrop styleId={styleId} item={item} libAccent={lib?.accent} isNear={isNear} />

              {/* === Unified Fixed-Size Framed Exhibition Canvas === */}
              {isNear && (
                <div
                  className="relative z-10 flex flex-col items-center justify-center transition-transform duration-500 ease-out"
                  style={{
                    transform: tilt !== 0 ? `rotate(${tilt}deg)` : undefined,
                  }}
                >
                  <SceneCanvas
                    styleId={styleId}
                    item={item}
                    libName={lib?.name || ''}
                    libAccent={lib?.accent || '#f59e0b'}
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
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-md border border-white/15 flex items-center justify-center shadow-lg">
              <Heart
                className={`w-5 h-5 transition-colors ${
                  activeItem.isFavorite ? 'fill-rose-500 text-rose-500' : 'text-white'
                }`}
              />
            </div>
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-black/55 backdrop-blur-sm text-white/95 leading-none">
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
                  : 'bg-black/50 hover:bg-black/70 text-white border-white/15'
              }`}
            >
              <Palette className="w-5 h-5" />
            </div>
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-black/55 backdrop-blur-sm text-white/95 leading-none">
              场景
            </span>
          </button>

          <button
            onClick={(e) => {
              e.stopPropagation();
              onOpenLightbox(activeIndex);
            }}
            className="flex flex-col items-center gap-1 cursor-pointer active:scale-90 transition-transform"
          >
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-md border border-white/15 flex items-center justify-center shadow-lg">
              <Maximize2 className="w-5 h-5 text-white" />
            </div>
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-black/55 backdrop-blur-sm text-white/95 leading-none">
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
              <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-md border border-white/15 flex items-center justify-center shadow-lg">
                <BookOpen className="w-5 h-5 text-white" />
              </div>
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-black/55 backdrop-blur-sm text-white/95 leading-none">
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
                isLightScene ? 'text-[#2b251e]' : 'text-white/95 drop-shadow'
              }`}
            >
              {activeLib?.name || activeItem.libraryId}
            </span>
          </div>
          <p
            className={`text-[11px] truncate ${
              isLightScene ? 'text-[#5b5145]' : 'text-white/70 drop-shadow'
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
          <div className="absolute right-3 sm:right-20 bottom-20 sm:bottom-20 z-40 w-[min(300px,calc(100vw-24px))] rounded-2xl border border-white/15 bg-[#12141c]/95 backdrop-blur-xl shadow-2xl p-3.5 space-y-3 animate-dropdown-in text-white">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">完整展陈场景（统一画幅）</span>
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

function SceneBackdrop({
  styleId,
  item,
  libAccent,
  isNear,
}: {
  styleId: ReelStyleId;
  item: MediaItem;
  libAccent?: string;
  isNear: boolean;
}) {
  if (styleId === 'editorial') {
    return (
      <>
        {isNear && item.type === 'image' ? (
          <img
            src={thumbUrl(item.id, 480, item.mtimeMs)}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 w-full h-full object-cover scale-125 blur-3xl opacity-55 brightness-70 saturate-150"
          />
        ) : (
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background: `radial-gradient(circle at 50% 42%, ${libAccent || '#6366f1'}40 0%, #090a0f 75%)`,
            }}
          />
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/35 via-black/10 to-black/55" />
      </>
    );
  }

  if (styleId === 'polaroid') {
    return (
      <>
        <div className="pointer-events-none absolute inset-0 bg-linen-desk" />
        {isNear && item.type === 'image' && (
          <img
            src={thumbUrl(item.id, 480, item.mtimeMs)}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 w-full h-full object-cover scale-125 blur-3xl opacity-[0.16] saturate-125"
          />
        )}
      </>
    );
  }

  if (styleId === 'museum') {
    return <div className="pointer-events-none absolute inset-0 bg-museum-wall" />;
  }

  if (styleId === 'washi') {
    return <div className="pointer-events-none absolute inset-0 bg-washi-desk" />;
  }

  if (styleId === 'vinyl') {
    return (
      <>
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(circle at 24% 26%, ${libAccent || '#38bdf8'}42 0%, transparent 56%), radial-gradient(circle at 78% 76%, #4f46e538 0%, transparent 58%), linear-gradient(165deg, #0b0d14 0%, #11131d 100%)`,
          }}
        />
        {isNear && item.type === 'image' && (
          <img
            src={thumbUrl(item.id, 480, item.mtimeMs)}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 w-full h-full object-cover scale-125 blur-3xl opacity-[0.22]"
          />
        )}
      </>
    );
  }

  // film darkroom light-table
  return (
    <>
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 75% 65% at 50% 48%, rgba(168, 124, 62, 0.2) 0%, #12100d 55%, #060607 100%)',
        }}
      />
      {isNear && item.type === 'image' && (
        <img
          src={thumbUrl(item.id, 480, item.mtimeMs)}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 w-full h-full object-cover scale-125 blur-3xl opacity-[0.14] sepia"
        />
      )}
    </>
  );
}

// Unified-size inner media aperture: blurred photo fill + crisp uncropped foreground
function UnifiedMediaWindow({
  item,
  isCurrent,
  backdropTone = 'dark',
  className = '',
}: {
  item: MediaItem;
  isCurrent: boolean;
  backdropTone?: 'dark' | 'light' | 'warm';
  className?: string;
}) {
  const bgToneClass =
    backdropTone === 'light'
      ? 'bg-[#efe9dc]'
      : backdropTone === 'warm'
      ? 'bg-[#211c17]'
      : 'bg-[#0e1015]';

  return (
    <div className={`relative overflow-hidden ${bgToneClass} ${className}`}>
      {item.type === 'image' && (
        <img
          src={thumbUrl(item.id, 480, item.mtimeMs)}
          alt=""
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 w-full h-full object-cover scale-125 blur-2xl ${
            backdropTone === 'light' ? 'opacity-25 saturate-125' : 'opacity-45 brightness-75 saturate-150'
          }`}
        />
      )}
      <div className="relative z-10 w-full h-full flex items-center justify-center">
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
    </div>
  );
}

function SceneCanvas({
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

  if (styleId === 'polaroid') {
    return (
      <div className="relative">
        {/* Masking tape pinned at top */}
        <div className="washi-tape pointer-events-none absolute -top-3 left-1/2 -translate-x-1/2 w-24 h-6 -rotate-2 z-20 rounded-[2px]" />
        <div className="w-[min(82vw,356px)] sm:w-[min(52vh,400px)] aspect-[3/3.75] bg-[#faf6ee] p-3 pb-11 sm:p-3.5 sm:pb-12 rounded-[5px] shadow-[0_28px_65px_rgba(0,0,0,0.68)] flex flex-col relative">
          <UnifiedMediaWindow item={item} isCurrent={isCurrent} backdropTone="warm" className="flex-1 w-full rounded-[2px]" />
          <div className="absolute inset-x-3.5 bottom-3 flex items-center justify-between text-[#4c4237]">
            <span className="text-[11px] font-serif italic tracking-wide truncate max-w-[72%]">
              {subtitle}
            </span>
            <span className="text-[10px] font-mono opacity-55 tabular-nums">#{num}</span>
          </div>
        </div>
      </div>
    );
  }

  if (styleId === 'museum') {
    return (
      <div className="flex flex-col items-center gap-4">
        <div className="w-[min(82vw,360px)] sm:w-[min(52vh,405px)] aspect-[3/3.85] p-2.5 sm:p-3 bg-gradient-to-br from-[#403428] via-[#282018] to-[#19140f] rounded-[4px] shadow-[0_32px_70px_rgba(0,0,0,0.82)] ring-1 ring-[#d4b886]/50 flex">
          <div className="flex-1 bg-[#f3efe6] p-3.5 sm:p-5 shadow-[inset_0_2px_10px_rgba(0,0,0,0.22)] flex">
            <UnifiedMediaWindow
              item={item}
              isCurrent={isCurrent}
              backdropTone="light"
              className="flex-1 w-full shadow-[0_1px_4px_rgba(0,0,0,0.3)]"
            />
          </div>
        </div>
        {/* Miniature gallery wall placard */}
        <div className="px-3.5 py-1.5 rounded-[3px] bg-[#ece7dc]/95 text-[#2c251d] shadow-[0_6px_18px_rgba(0,0,0,0.5)] border border-[#d6ccbc] text-center max-w-[220px]">
          <p className="text-[10px] font-semibold tracking-wider truncate">{subtitle}</p>
          <p className="text-[9px] font-mono opacity-60 tracking-widest mt-0.5">
            NO. {num} · {libName}
          </p>
        </div>
      </div>
    );
  }

  if (styleId === 'washi') {
    return (
      <div className="w-[min(84vw,365px)] sm:w-[min(54vh,415px)] aspect-[3/4.05] bg-[#fcfaf5] p-3.5 sm:p-4 rounded-[6px] shadow-[0_22px_52px_rgba(88,70,48,0.22)] border border-[#ddd3c2] flex flex-col">
        <div className="flex-1 w-full border border-[#dfd6c6] p-1.5 flex">
          <UnifiedMediaWindow item={item} isCurrent={isCurrent} backdropTone="light" className="flex-1 w-full rounded-[2px]" />
        </div>
        <div className="pt-2.5 px-0.5 flex items-center justify-between text-[#5b5043]">
          <span className="text-[10px] tracking-[0.18em] uppercase font-medium truncate max-w-[66%]">
            {subtitle}
          </span>
          <span className="text-[9px] font-mono tracking-[0.14em] opacity-60">
            VOL.{num}
          </span>
        </div>
      </div>
    );
  }

  if (styleId === 'vinyl') {
    return (
      <div className="relative flex items-center -ml-6 sm:-ml-8">
        {/* Peeking glossy vinyl disc */}
        <div className="vinyl-grooves pointer-events-none w-[min(64vw,290px)] sm:w-[min(44vh,330px)] aspect-square rounded-full shadow-[0_18px_45px_rgba(0,0,0,0.75)] flex items-center justify-center absolute -right-12 sm:-right-16">
          <div
            className="w-[36%] aspect-square rounded-full border-2 border-black/40 flex items-center justify-center shadow-inner"
            style={{ background: libAccent }}
          >
            <div className="w-3 h-3 rounded-full bg-[#0c0d12] ring-2 ring-white/30" />
          </div>
        </div>

        {/* Fixed 1:1 album sleeve */}
        <div className="relative z-10 w-[min(74vw,325px)] sm:w-[min(50vh,380px)] aspect-square rounded-[6px] overflow-hidden shadow-[0_26px_65px_rgba(0,0,0,0.78)] border border-white/15 bg-[#11131a]">
          <UnifiedMediaWindow item={item} isCurrent={isCurrent} backdropTone="dark" className="w-full h-full" />
          {/* Left sleeve spine crease */}
          <div className="pointer-events-none absolute inset-y-0 left-0 w-3 bg-gradient-to-r from-black/45 via-white/10 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 px-3 py-2 bg-gradient-to-t from-black/75 to-transparent flex items-center justify-between text-[9px] font-mono tracking-[0.16em] text-white/80">
            <span className="truncate max-w-[70%]">SIDE A · {subtitle}</span>
            <span>{num}</span>
          </div>
        </div>
      </div>
    );
  }

  if (styleId === 'film') {
    return (
      <div className="w-[min(84vw,365px)] sm:w-[min(54vh,410px)] aspect-[3/4.05] bg-[#121110] rounded-[6px] shadow-[0_28px_68px_rgba(0,0,0,0.85)] border border-white/10 overflow-hidden flex flex-col">
        <div className="h-6 sm:h-7 w-full film-sprockets bg-[#09090a] shrink-0" />
        <div className="flex-1 px-2.5 sm:px-3 py-1.5 flex">
          <UnifiedMediaWindow item={item} isCurrent={isCurrent} backdropTone="dark" className="flex-1 w-full rounded-[2px]" />
        </div>
        <div className="h-6 sm:h-7 w-full film-sprockets bg-[#09090a] shrink-0" />
        <div className="px-3 py-1 bg-[#09090a] flex items-center justify-between text-[9px] font-mono tracking-[0.18em] text-amber-400/80 shrink-0">
          <span>NO. {num}</span>
          <span className="truncate max-w-[55%]">{subtitle}</span>
          <span>400</span>
        </div>
      </div>
    );
  }

  // Default: editorial poster frame (unified 3:4.25 size)
  return (
    <div className="w-[min(84vw,368px)] sm:w-[min(54vh,415px)] aspect-[3/4.25] rounded-2xl overflow-hidden border border-white/20 shadow-[0_30px_75px_rgba(0,0,0,0.72)] bg-black/30 flex flex-col">
      <UnifiedMediaWindow item={item} isCurrent={isCurrent} backdropTone="dark" className="flex-1 w-full" />
      <div className="shrink-0 px-3.5 py-2 bg-black/55 backdrop-blur-md border-t border-white/10 flex items-center justify-between gap-2 text-[10px] tracking-[0.14em] uppercase text-white/80">
        <span className="truncate font-medium">{subtitle}</span>
        <span className="font-mono opacity-70 shrink-0">ISSUE {num}</span>
      </div>
    </div>
  );
}
