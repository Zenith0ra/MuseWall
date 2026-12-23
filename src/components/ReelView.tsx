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

export type ReelStyleId = 'ambient' | 'polaroid' | 'museum' | 'film' | 'prism' | 'pure';

const REEL_STYLES: Array<{
  id: ReelStyleId;
  name: string;
  desc: string;
  swatch: string;
}> = [
  { id: 'ambient', name: '流光氛围', desc: '模糊原图光晕', swatch: 'linear-gradient(135deg, #4338ca, #db2777)' },
  { id: 'polaroid', name: '拍立得', desc: '复古白边相纸', swatch: 'linear-gradient(135deg, #27221d, #f7f3ea)' },
  { id: 'museum', name: '美术馆画框', desc: '聚光灯双衬框', swatch: 'linear-gradient(135deg, #1b1815, #d4b886)' },
  { id: 'film', name: '胶片暗房', desc: '35mm 齿孔胶片', swatch: 'linear-gradient(135deg, #0b0b0c, #52422b)' },
  { id: 'prism', name: '梦幻渐变', desc: '主题色极光背景', swatch: 'linear-gradient(135deg, #312e81, #0ea5e9)' },
  { id: 'pure', name: '极简纯黑', desc: '纯净无干扰全黑', swatch: 'linear-gradient(135deg, #000000, #18181b)' },
];

const AUTO_INTERVALS = [2, 3, 5, 8, 12];

function readSavedStyle(): ReelStyleId {
  const s = localStorage.getItem('musewall_reel_style') as ReelStyleId;
  return REEL_STYLES.some((p) => p.id === s) ? s : 'ambient';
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
  const norm = ((Math.abs(hash) % 1000) / 1000) * 2 - 1; // [-1, 1]
  // Avoid near-zero flat angle so the playful tilt feels intentional
  const signed = norm >= 0 ? Math.max(0.75, norm * 2.6) : Math.min(-0.75, norm * 2.6);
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
  const [autoSec, setAutoSec] = useState<number>(() => {
    const saved = Number(localStorage.getItem('musewall_reel_auto_sec'));
    return AUTO_INTERVALS.includes(saved) ? saved : readSavedAutoSec();
  });
  const [bursts, setBursts] = useState<HeartBurstItem[]>([]);
  const tapTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ t: number; x: number; y: number } | null>(null);
  const burstSeqRef = useRef(0);

  useEffect(() => {
    localStorage.setItem('musewall_reel_style', styleId);
  }, [styleId]);

  useEffect(() => {
    localStorage.setItem('musewall_reel_tilt', String(tiltEnabled));
  }, [tiltEnabled]);

  useEffect(() => {
    localStorage.setItem('musewall_reel_auto_sec', String(autoSec));
  }, [autoSec]);

  // Reset scroll to top when items list is freshly shuffled (first item changes)
  const firstId = items[0]?.id;
  useEffect(() => {
    if (scrollRef.current && firstId) {
      scrollRef.current.scrollTo({ top: 0 });
      setActiveIndex(0);
    }
  }, [firstId]);

  // Infinite load more when approaching end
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

  // Auto-play vertical reel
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

  // Keyboard shortcuts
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
      className={`fixed inset-x-0 z-20 bg-[#050608] text-white overflow-hidden select-none ${
        fullOverlay ? 'inset-y-0 z-40' : 'top-0 md:top-14 bottom-14 md:bottom-0'
      }`}
    >
      {/* Top Auto-Play Progress Bar */}
      {autoPlay && activeItem && activeItem.type !== 'video' && (
        <div className="absolute top-0 inset-x-0 h-[2px] z-30 bg-white/10">
          <div
            key={`${activeIndex}-${autoSec}-${autoPlay}`}
            className="h-full bg-amber-400 animate-slide-progress"
            style={{ animationDuration: `${autoSec}s` }}
          />
        </div>
      )}

      {/* Top Translucent Header */}
      <div
        className={`absolute top-0 inset-x-0 z-30 px-3 sm:px-5 pt-2.5 pb-6 bg-gradient-to-b from-black/70 via-black/25 to-transparent flex items-center justify-between gap-2 transition-opacity duration-200 safe-pt ${
          showChrome ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {onBack && (
            <button
              onClick={onBack}
              className="p-2 rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md border border-white/15 cursor-pointer shrink-0"
              aria-label="返回"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-semibold truncate drop-shadow">{title}</p>
            <p className="text-[10px] text-white/65 tabular-nums">
              {items.length > 0 ? `${activeIndex + 1} / ${items.length}` : '0 / 0'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center rounded-full bg-black/45 backdrop-blur-md border border-white/15 overflow-hidden">
            <button
              onClick={() => setAutoPlay((p) => !p)}
              className={`flex items-center gap-1 pl-2.5 pr-2 py-1.5 text-[11px] font-medium cursor-pointer transition-colors ${
                autoPlay ? 'bg-amber-500 text-black' : 'text-white hover:bg-white/10'
              }`}
              title="自动翻页 (Space)"
            >
              {autoPlay ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>
            <button
              onClick={cycleAutoInterval}
              className={`px-2 py-1.5 text-[11px] tabular-nums font-medium cursor-pointer border-l transition-colors ${
                autoPlay
                  ? 'bg-amber-500/85 border-black/15 text-black'
                  : 'border-white/15 text-white/85 hover:bg-white/10'
              }`}
              title="切换间隔 (2→3→5→8→12秒)"
            >
              {autoSec}s
            </button>
          </div>

          <button
            onClick={onShuffle}
            className="p-2 rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md border border-white/15 cursor-pointer"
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
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 text-white/60 text-sm">
            <p>暂无可漫游的图片或视频</p>
          </div>
        )}

        {items.map((item, idx) => {
          const isNear = Math.abs(idx - activeIndex) <= 2;
          const isCurrent = idx === activeIndex;
          const lib = librariesById.get(item.libraryId);
          const tilt = tiltEnabled && styleId !== 'pure' ? getTiltDeg(item.id) : 0;

          return (
            <section
              key={item.id}
              onClick={(e) => handleStageTap(e, item)}
              className="reel-slide relative w-full h-full flex items-center justify-center overflow-hidden px-4 sm:px-10 pt-16 pb-20"
            >
              {/* === Background Layer per Preset === */}
              {isNear && styleId === 'ambient' && item.type === 'image' && (
                <>
                  <img
                    src={thumbUrl(item.id, 480, item.mtimeMs)}
                    alt=""
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 w-full h-full object-cover scale-125 blur-3xl opacity-55 brightness-75 saturate-150"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-black/55" />
                </>
              )}

              {styleId === 'ambient' && item.type === 'video' && (
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background: `radial-gradient(circle at 50% 45%, ${lib?.accent || '#6366f1'}38 0%, #090a0f 75%)`,
                  }}
                />
              )}

              {styleId === 'polaroid' && (
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background: 'radial-gradient(circle at 50% 40%, #3a322a 0%, #1c1815 62%, #110e0c 100%)',
                  }}
                />
              )}

              {styleId === 'museum' && (
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background: 'radial-gradient(ellipse 75% 65% at 50% 25%, #3d362e 0%, #1d1a17 55%, #0e0d0c 100%)',
                  }}
                />
              )}

              {styleId === 'film' && (
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background: 'radial-gradient(circle at 50% 50%, #1d1915 0%, #0c0c0e 70%, #050506 100%)',
                  }}
                />
              )}

              {styleId === 'prism' && (
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background: `radial-gradient(circle at 20% 20%, ${lib?.accent || '#a78bfa'}55 0%, transparent 55%), radial-gradient(circle at 80% 78%, #38bdf844 0%, transparent 55%), linear-gradient(160deg, #0b0d17 0%, #111322 100%)`,
                  }}
                />
              )}

              {styleId === 'pure' && <div className="pointer-events-none absolute inset-0 bg-black" />}

              {/* === Framed Media Card === */}
              {isNear && (
                <div
                  className="relative z-10 flex items-center justify-center max-w-full max-h-full transition-transform duration-500 ease-out"
                  style={{
                    transform: tilt !== 0 ? `rotate(${tilt}deg)` : undefined,
                  }}
                >
                  <ReelFrame
                    styleId={styleId}
                    item={item}
                    libName={lib?.name || ''}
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
            <span className="w-7 h-7 rounded-full border-2 border-amber-400 border-t-transparent animate-spin" />
          </div>
        )}
      </div>

      {/* Right-Side Douyin-style Action Dock */}
      {activeItem && (
        <div
          className={`absolute right-3 sm:right-5 bottom-20 sm:bottom-12 z-30 flex flex-col items-center gap-3.5 transition-opacity duration-200 ${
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
            <div className="w-11 h-11 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-md border border-white/15 flex items-center justify-center shadow-lg">
              <Heart
                className={`w-5 h-5 transition-colors ${
                  activeItem.isFavorite ? 'fill-rose-500 text-rose-500' : 'text-white'
                }`}
              />
            </div>
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-black/50 backdrop-blur-sm text-white/95 leading-none">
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
              className={`w-11 h-11 rounded-full backdrop-blur-md border flex items-center justify-center shadow-lg transition-colors ${
                styleMenuOpen
                  ? 'bg-amber-500 text-black border-amber-300'
                  : 'bg-black/45 hover:bg-black/65 text-white border-white/15'
              }`}
            >
              <Palette className="w-5 h-5" />
            </div>
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-black/50 backdrop-blur-sm text-white/95 leading-none">画框</span>
          </button>

          <button
            onClick={(e) => {
              e.stopPropagation();
              onOpenLightbox(activeIndex);
            }}
            className="flex flex-col items-center gap-1 cursor-pointer active:scale-90 transition-transform"
          >
            <div className="w-11 h-11 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-md border border-white/15 flex items-center justify-center shadow-lg">
              <Maximize2 className="w-5 h-5 text-white" />
            </div>
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-black/50 backdrop-blur-sm text-white/95 leading-none">原图</span>
          </button>

          {activeItem.folderPath && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onOpenFolderStrip(activeItem.libraryId, activeItem.folderPath, activeItem.folderName);
              }}
              className="flex flex-col items-center gap-1 cursor-pointer active:scale-90 transition-transform"
            >
              <div className="w-11 h-11 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-md border border-white/15 flex items-center justify-center shadow-lg">
                <BookOpen className="w-5 h-5 text-white" />
              </div>
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-black/50 backdrop-blur-sm text-white/95 leading-none">整套</span>
            </button>
          )}
        </div>
      )}

      {/* Bottom-Left Subtle Caption */}
      {activeItem && (
        <div
          className={`pointer-events-none absolute left-3.5 sm:left-6 right-16 sm:right-24 bottom-4 sm:bottom-6 z-20 transition-opacity duration-200 ${
            showChrome ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <div className="flex items-center gap-1.5 mb-0.5">
            {activeLib && (
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ background: activeLib.accent }}
              />
            )}
            <span className="text-xs font-semibold text-white/95 drop-shadow truncate">
              {activeLib?.name || activeItem.libraryId}
            </span>
          </div>
          <p className="text-[11px] text-white/70 truncate drop-shadow">
            {activeItem.folderPath ? `${activeItem.folderName} · ` : ''}
            {activeItem.fileName}
          </p>
        </div>
      )}

      {/* Style & Tilt Picker Popover */}
      {styleMenuOpen && (
        <>
          <div
            className="fixed inset-0 z-30"
            onClick={() => setStyleMenuOpen(false)}
          />
          <div className="absolute right-3 sm:right-20 bottom-24 sm:bottom-20 z-40 w-72 rounded-2xl border border-white/15 bg-[#12141c]/95 backdrop-blur-xl shadow-2xl p-3.5 space-y-3 animate-dropdown-in">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-white">展框与背景风格</span>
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
                    <p className="text-[11px] font-semibold text-white leading-tight">{preset.name}</p>
                    <p className="text-[10px] text-white/55 truncate">{preset.desc}</p>
                  </button>
                );
              })}
            </div>

            <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white/[0.05] border border-white/10 cursor-pointer">
              <div className="flex items-center gap-2">
                <RotateCw className="w-3.5 h-3.5 text-amber-400" />
                <div>
                  <p className="text-xs font-medium text-white">灵动微倾</p>
                  <p className="text-[10px] text-white/50">每张随机微斜，像手摆相片</p>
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

function ReelFrame({
  styleId,
  item,
  libName,
  index,
  isCurrent,
}: {
  styleId: ReelStyleId;
  item: MediaItem;
  libName: string;
  index: number;
  isCurrent: boolean;
}) {
  const mediaEl = (extraClass = '') =>
    item.type === 'video' ? (
      <video
        src={isCurrent ? mediaUrl(item.id) : `${mediaUrl(item.id)}#t=0.5`}
        controls={isCurrent}
        autoPlay={isCurrent}
        loop
        playsInline
        preload={isCurrent ? 'auto' : 'metadata'}
        className={`block object-contain ${extraClass}`}
      />
    ) : (
      <img
        src={isCurrent ? mediaUrl(item.id) : thumbUrl(item.id, 900, item.mtimeMs)}
        alt={item.fileName}
        draggable={false}
        className={`block object-contain ${extraClass}`}
      />
    );

  if (styleId === 'polaroid') {
    return (
      <div className="bg-[#faf7f0] p-2.5 sm:p-3.5 pb-10 sm:pb-12 rounded-[6px] shadow-[0_28px_65px_rgba(0,0,0,0.68)] max-w-[90vw] sm:max-w-[78vw] relative">
        <div className="overflow-hidden bg-[#1b1917] rounded-[2px]">
          {mediaEl('max-h-[58dvh] sm:max-h-[62dvh] max-w-[82vw] sm:max-w-[68vw] w-auto h-auto')}
        </div>
        <div className="absolute inset-x-3 sm:inset-x-4 bottom-2.5 sm:bottom-3.5 flex items-center justify-between text-[#4a433b]">
          <span className="text-[11px] font-serif italic tracking-wide truncate max-w-[72%]">
            {item.folderPath ? item.folderName : libName}
          </span>
          <span className="text-[10px] font-mono opacity-55 tabular-nums">
            #{String(index + 1).padStart(3, '0')}
          </span>
        </div>
      </div>
    );
  }

  if (styleId === 'museum') {
    return (
      <div className="p-2.5 sm:p-3.5 bg-gradient-to-br from-[#3b3126] via-[#272019] to-[#1a1510] rounded-[4px] shadow-[0_32px_70px_rgba(0,0,0,0.78)] ring-1 ring-[#d4b886]/45">
        <div className="p-3 sm:p-5 bg-[#f2efe8] shadow-[inset_0_2px_10px_rgba(0,0,0,0.22)]">
          <div className="shadow-[0_1px_5px_rgba(0,0,0,0.35)] overflow-hidden bg-black">
            {mediaEl('max-h-[56dvh] sm:max-h-[60dvh] max-w-[76vw] sm:max-w-[64vw] w-auto h-auto')}
          </div>
        </div>
      </div>
    );
  }

  if (styleId === 'film') {
    return (
      <div className="bg-[#121214] rounded-[6px] shadow-[0_28px_68px_rgba(0,0,0,0.82)] border border-white/10 overflow-hidden flex flex-col">
        <div className="h-6 sm:h-7 w-full film-sprockets bg-[#0b0b0c]" />
        <div className="px-2 sm:px-3 py-1 bg-[#121214]">
          <div className="overflow-hidden rounded-[2px] bg-black">
            {mediaEl('max-h-[58dvh] sm:max-h-[62dvh] max-w-[84vw] sm:max-w-[72vw] w-auto h-auto')}
          </div>
        </div>
        <div className="h-6 sm:h-7 w-full film-sprockets bg-[#0b0b0c]" />
        <div className="px-3 py-1 bg-[#0b0b0c] flex items-center justify-between text-[9px] font-mono tracking-[0.18em] text-amber-400/75">
          <span>NO. {String(index + 1).padStart(3, '0')}</span>
          <span>MUSEWALL 400</span>
        </div>
      </div>
    );
  }

  if (styleId === 'prism') {
    return (
      <div className="p-1.5 sm:p-2 rounded-2xl bg-white/10 backdrop-blur-xl border border-white/25 shadow-[0_26px_65px_rgba(0,0,0,0.62)] overflow-hidden">
        <div className="overflow-hidden rounded-xl bg-black/20">
          {mediaEl('max-h-[64dvh] sm:max-h-[68dvh] max-w-[86vw] sm:max-w-[74vw] w-auto h-auto')}
        </div>
      </div>
    );
  }

  if (styleId === 'pure') {
    return (
      <div className="overflow-hidden">
        {mediaEl('max-h-[76dvh] sm:max-h-[78dvh] max-w-[92vw] sm:max-w-[84vw] w-auto h-auto rounded-sm')}
      </div>
    );
  }

  // Default: ambient
  return (
    <div className="rounded-2xl overflow-hidden border border-white/15 shadow-[0_28px_70px_rgba(0,0,0,0.68)] bg-black/25">
      {mediaEl('max-h-[66dvh] sm:max-h-[70dvh] max-w-[88vw] sm:max-w-[76vw] w-auto h-auto')}
    </div>
  );
}
