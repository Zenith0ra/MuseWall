import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Heart,
  Pause,
  Play,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatBytes, mediaUrl, triggerMediaDownload } from '../api';
import type { LibraryInfo, MediaItem } from '../types';

const SLIDESHOW_INTERVALS = [2, 3, 5, 8, 12];
const SLIDE_GAP = 24;

function readSavedInterval(): number {
  const saved = Number(localStorage.getItem('musewall_slideshow_sec'));
  return SLIDESHOW_INTERVALS.includes(saved) ? saved : 3;
}

interface LightboxProps {
  items: MediaItem[];
  index: number;
  librariesById: Map<string, LibraryInfo>;
  onChangeIndex: (nextIndex: number) => void;
  onClose: () => void;
  onToggleFavorite: (item: MediaItem) => void;
  onOpenFolderStrip: (libraryId: string, folderPath: string, folderName: string) => void;
  onLoadMore?: () => void;
}

export function Lightbox({
  items,
  index,
  librariesById,
  onChangeIndex,
  onClose,
  onToggleFavorite,
  onOpenFolderStrip,
  onLoadMore,
}: LightboxProps) {
  const item = items[index];
  const isElectron = Boolean(window.musewallDesktop?.isElectron);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showChrome, setShowChrome] = useState(true);
  const [slideshow, setSlideshow] = useState(false);
  const [intervalSec, setIntervalSec] = useState<number>(() => readSavedInterval());
  const [savedFeedback, setSavedFeedback] = useState(false);

  const handleDownload = useCallback(() => {
    if (!item) return;
    triggerMediaDownload(item);
    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 1600);
  }, [item]);

  // 3-slide smooth horizontal swipe state
  const stageRef = useRef<HTMLDivElement>(null);
  const [offsetX, setOffsetX] = useState(0);
  const [animating, setAnimating] = useState(false);
  const isTransitioningRef = useRef(false);
  const commitTimerRef = useRef<number | null>(null);

  const dragRef = useRef<{ active: boolean; x: number; y: number; px: number; py: number }>({
    active: false,
    x: 0,
    y: 0,
    px: 0,
    py: 0,
  });

  const touchRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    locked: 'none' | 'h' | 'v';
    dx: number;
  } | null>(null);

  useEffect(() => {
    localStorage.setItem('musewall_slideshow_sec', String(intervalSec));
  }, [intervalSec]);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [index]);

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
      if (commitTimerRef.current) window.clearTimeout(commitTimerRef.current);
    };
  }, []);

  // Trigger infinite scroll load when approaching end
  useEffect(() => {
    if (onLoadMore && index >= items.length - 5) {
      onLoadMore();
    }
  }, [index, items.length, onLoadMore]);

  // Preload immediately adjacent images
  useEffect(() => {
    const imgs: HTMLImageElement[] = [];
    [index - 1, index + 1].forEach((i) => {
      const adj = items[i];
      if (adj && adj.type === 'image') {
        const img = new Image();
        img.src = mediaUrl(adj.id);
        imgs.push(img);
      }
    });
    return () => {
      imgs.forEach((img) => {
        img.src = '';
      });
    };
  }, [index, items]);

  const animateToIndex = useCallback(
    (targetIdx: number) => {
      if (isTransitioningRef.current) return;
      if (targetIdx < 0 || targetIdx >= items.length || targetIdx === index) return;

      const dir = targetIdx > index ? -1 : 1;
      const stageW = stageRef.current?.clientWidth || window.innerWidth;
      isTransitioningRef.current = true;
      setAnimating(true);
      setOffsetX(dir * (stageW + SLIDE_GAP));

      if (commitTimerRef.current) window.clearTimeout(commitTimerRef.current);
      commitTimerRef.current = window.setTimeout(() => {
        setAnimating(false);
        setOffsetX(0);
        onChangeIndex(targetIdx);
        isTransitioningRef.current = false;
      }, 260);
    },
    [index, items.length, onChangeIndex]
  );

  // Slideshow timer
  useEffect(() => {
    if (!slideshow || items.length <= 1) return;
    if (item?.type === 'video') return;
    const timer = window.setInterval(() => {
      const next = (index + 1) % items.length;
      if (next === 0) {
        onChangeIndex(0);
      } else {
        animateToIndex(next);
      }
    }, intervalSec * 1000);
    return () => window.clearInterval(timer);
  }, [slideshow, intervalSec, index, items.length, item?.type, animateToIndex, onChangeIndex]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') animateToIndex(index + 1);
      else if (e.key === 'ArrowLeft') animateToIndex(index - 1);
      else if (e.key === ' ') {
        e.preventDefault();
        setSlideshow((s) => !s);
      } else if (e.key === 'f' || e.key === 'F') {
        if (item) onToggleFavorite(item);
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        handleDownload();
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(4, Number((z + 0.35).toFixed(2))));
      } else if (e.key === '-') {
        setZoom((z) => {
          const nz = Math.max(1, Number((z - 0.35).toFixed(2)));
          if (nz === 1) setPan({ x: 0, y: 0 });
          return nz;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, item, animateToIndex, onClose, onToggleFavorite, handleDownload]);

  if (!item) return null;
  const lib = librariesById.get(item.libraryId);
  const prevItem = index > 0 ? items[index - 1] : null;
  const nextItem = index < items.length - 1 ? items[index + 1] : null;

  const cycleInterval = () => {
    setIntervalSec((s) => {
      const idx = SLIDESHOW_INTERVALS.indexOf(s);
      return SLIDESHOW_INTERVALS[(idx + 1) % SLIDESHOW_INTERVALS.length];
    });
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (item.type === 'video') return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.25 : -0.25;
    setZoom((z) => {
      const next = Math.max(1, Math.min(4, Number((z + delta).toFixed(2))));
      if (next === 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (zoom <= 1) return;
    dragRef.current = { active: true, x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragRef.current.active) return;
    setPan({
      x: dragRef.current.px + (e.clientX - dragRef.current.x),
      y: dragRef.current.py + (e.clientY - dragRef.current.y),
    });
  };

  const handleMouseUp = () => {
    dragRef.current.active = false;
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1 || zoom > 1.02 || isTransitioningRef.current) return;
    const t = e.touches[0];
    setAnimating(false);
    touchRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      startTime: Date.now(),
      locked: 'none',
      dx: 0,
    };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const tr = touchRef.current;
    if (!tr || e.touches.length !== 1 || zoom > 1.02) return;
    const t = e.touches[0];
    const dx = t.clientX - tr.startX;
    const dy = t.clientY - tr.startY;

    if (tr.locked === 'none') {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        tr.locked = 'h';
      } else if (Math.abs(dy) > 10) {
        tr.locked = 'v';
      }
    }

    if (tr.locked === 'h') {
      let applied = dx;
      if ((dx > 0 && !prevItem) || (dx < 0 && !nextItem)) {
        applied = dx * 0.28; // rubber-band damping at boundaries
      }
      tr.dx = applied;
      setOffsetX(applied);
    }
  };

  const handleTouchEnd = () => {
    const tr = touchRef.current;
    touchRef.current = null;
    if (!tr || tr.locked !== 'h') return;

    const stageW = stageRef.current?.clientWidth || window.innerWidth;
    const dt = Math.max(1, Date.now() - tr.startTime);
    const velocity = tr.dx / dt; // px/ms
    const threshold = stageW * 0.2;

    if (tr.dx < -threshold || velocity < -0.35) {
      if (nextItem) {
        animateToIndex(index + 1);
        return;
      }
    } else if (tr.dx > threshold || velocity > 0.35) {
      if (prevItem) {
        animateToIndex(index - 1);
        return;
      }
    }

    // Spring back to center
    setAnimating(true);
    setOffsetX(0);
    if (commitTimerRef.current) window.clearTimeout(commitTimerRef.current);
    commitTimerRef.current = window.setTimeout(() => setAnimating(false), 260);
  };

  const renderSlideMedia = (slideItem: MediaItem, isCurrent: boolean) => (
    <div className="w-full h-full flex items-center justify-center px-2 pt-14 pb-16 sm:px-10 sm:pt-16 sm:pb-20">
      {slideItem.type === 'video' ? (
        isCurrent ? (
          <video
            key={slideItem.id}
            src={mediaUrl(slideItem.id)}
            controls
            autoPlay
            playsInline
            className="max-h-full max-w-full rounded-lg shadow-2xl"
          />
        ) : (
          <video
            key={slideItem.id}
            src={`${mediaUrl(slideItem.id)}#t=0.5`}
            preload="metadata"
            muted
            playsInline
            className="max-h-full max-w-full rounded-lg shadow-2xl opacity-90"
          />
        )
      ) : (
        <img
          key={slideItem.id}
          src={mediaUrl(slideItem.id)}
          alt={slideItem.fileName}
          draggable={false}
          onMouseDown={isCurrent ? handleMouseDown : undefined}
          onClick={isCurrent ? () => setShowChrome((s) => !s) : undefined}
          onDoubleClick={
            isCurrent
              ? (e) => {
                  e.stopPropagation();
                  if (zoom > 1) {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  } else {
                    setZoom(2);
                  }
                }
              : undefined
          }
          className={`max-h-full max-w-full object-contain rounded-sm shadow-2xl ${
            isCurrent
              ? zoom > 1
                ? 'cursor-grab active:cursor-grabbing'
                : 'cursor-zoom-in'
              : 'pointer-events-none'
          }`}
          style={
            isCurrent
              ? {
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                  transition: dragRef.current.active ? 'none' : 'transform 160ms ease-out',
                }
              : undefined
          }
        />
      )}
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-[#050608]/97 backdrop-blur-md text-white flex flex-col select-none overflow-hidden"
      onWheel={handleWheel}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >
      {/* Top Slideshow Progress Bar */}
      {slideshow && item.type !== 'video' && (
        <div className="absolute top-0 inset-x-0 h-[2px] z-30 bg-white/10">
          <div
            key={`${index}-${intervalSec}-${slideshow}`}
            className="h-full bg-amber-400 animate-slide-progress"
            style={{ animationDuration: `${intervalSec}s` }}
          />
        </div>
      )}

      {/* Top Bar */}
      <div
        style={isElectron ? { paddingRight: 152 } : undefined}
        className={`absolute top-0 inset-x-0 z-20 flex items-center justify-between px-3 sm:px-6 h-14 bg-gradient-to-b from-black/75 to-transparent transition-opacity duration-200 safe-pt ${
          isElectron ? 'app-drag pr-[152px] sm:pr-[152px]' : ''
        } ${
          showChrome ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-2 text-xs text-white/80 tabular-nums app-no-drag">
          <span className="px-2.5 py-1 rounded-full bg-white/10 backdrop-blur-md">
            {index + 1} / {items.length}
          </span>
          {lib && (
            <span
              className="hidden sm:inline px-2.5 py-1 rounded-full font-medium"
              style={{ background: `${lib.accent}33`, color: lib.accent }}
            >
              {lib.name}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 app-no-drag">
          {item.type === 'image' && (
            <>
              <button
                onClick={() =>
                  setZoom((z) => {
                    const nz = Math.max(1, Number((z - 0.5).toFixed(2)));
                    if (nz === 1) setPan({ x: 0, y: 0 });
                    return nz;
                  })
                }
                className="p-2 rounded-full bg-white/10 hover:bg-white/20 cursor-pointer"
                title="缩小 (-)"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                onClick={() => setZoom((z) => Math.min(4, Number((z + 0.5).toFixed(2))))}
                className="p-2 rounded-full bg-white/10 hover:bg-white/20 cursor-pointer"
                title="放大 (+)"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </>
          )}
          <button
            onClick={onClose}
            className="p-2 rounded-full bg-white/10 hover:bg-white/25 cursor-pointer"
            title="关闭 (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main 3-Slide Swipe Stage */}
      <div
        ref={stageRef}
        className="flex-1 relative overflow-hidden touch-pan-y"
        onClick={(e) => {
          if (e.target === e.currentTarget) setShowChrome((s) => !s);
        }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
      >
        <div
          className="absolute inset-0 will-change-transform"
          style={{
            transform: `translate3d(${offsetX}px, 0, 0)`,
            transition: animating ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
          }}
        >
          {prevItem && (
            <div
              className="absolute inset-0"
              style={{ transform: `translate3d(calc(-100% - ${SLIDE_GAP}px), 0, 0)` }}
            >
              {renderSlideMedia(prevItem, false)}
            </div>
          )}

          <div className="absolute inset-0">{renderSlideMedia(item, true)}</div>

          {nextItem && (
            <div
              className="absolute inset-0"
              style={{ transform: `translate3d(calc(100% + ${SLIDE_GAP}px), 0, 0)` }}
            >
              {renderSlideMedia(nextItem, false)}
            </div>
          )}
        </div>

        {/* Desktop Prev / Next Arrows */}
        {prevItem && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              animateToIndex(index - 1);
            }}
            className={`hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full bg-black/45 hover:bg-black/75 border border-white/15 backdrop-blur-md items-center justify-center cursor-pointer transition-opacity ${
              showChrome ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
        )}
        {nextItem && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              animateToIndex(index + 1);
            }}
            className={`hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full bg-black/45 hover:bg-black/75 border border-white/15 backdrop-blur-md items-center justify-center cursor-pointer transition-opacity ${
              showChrome ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        )}
      </div>

      {/* Bottom Metadata & Action Bar */}
      <div
        className={`absolute bottom-0 inset-x-0 z-20 px-3 sm:px-6 py-3 sm:py-4 bg-gradient-to-t from-black/85 via-black/45 to-transparent transition-opacity duration-200 safe-pb ${
          showChrome ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-xs sm:text-sm font-medium truncate">{item.fileName}</p>
            <p className="text-[11px] text-white/60 truncate">
              {item.folderPath || lib?.name || ''} · {item.width}×{item.height} · {formatBytes(item.size)}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {item.folderPath && (
              <button
                onClick={() => onOpenFolderStrip(item.libraryId, item.folderPath, item.folderName)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-xs font-medium cursor-pointer"
                title="长图下拉看整套"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">看整套</span>
              </button>
            )}

            <div className="flex items-center rounded-full bg-white/15 backdrop-blur-md overflow-hidden">
              <button
                onClick={() => setSlideshow((s) => !s)}
                className={`flex items-center gap-1.5 pl-3 pr-2.5 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                  slideshow ? 'bg-amber-500 text-black' : 'hover:bg-white/10 text-white'
                }`}
                title="自动轮播 (Space)"
              >
                {slideshow ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{slideshow ? '轮播中' : '轮播'}</span>
              </button>
              <button
                onClick={cycleInterval}
                className={`px-2.5 py-1.5 text-[11px] tabular-nums font-medium cursor-pointer border-l transition-colors ${
                  slideshow
                    ? 'bg-amber-500/85 border-black/15 text-black hover:bg-amber-400'
                    : 'border-white/15 text-white/85 hover:bg-white/10'
                }`}
                title="切换轮播间隔 (2→3→5→8→12秒)"
              >
                {intervalSec}s
              </button>
            </div>

            <button
              onClick={handleDownload}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-xs font-medium cursor-pointer"
              title="保存到本地 (S)"
            >
              {savedFeedback ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Download className="w-3.5 h-3.5 text-white" />
              )}
              <span className="hidden sm:inline">{savedFeedback ? '已开始下载' : '保存'}</span>
            </button>

            <button
              onClick={() => onToggleFavorite(item)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-xs font-medium cursor-pointer"
              title="收藏 (F)"
            >
              <Heart className={`w-3.5 h-3.5 ${item.isFavorite ? 'fill-rose-500 text-rose-500' : 'text-white'}`} />
              <span className="hidden sm:inline">{item.isFavorite ? '已收藏' : '收藏'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
