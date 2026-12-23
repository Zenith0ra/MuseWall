import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Heart,
  Pause,
  Play,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatBytes, mediaUrl } from '../api';
import type { LibraryInfo, MediaItem } from '../types';

interface LightboxProps {
  items: MediaItem[];
  index: number;
  librariesById: Map<string, LibraryInfo>;
  onChangeIndex: (nextIndex: number) => void;
  onClose: () => void;
  onToggleFavorite: (item: MediaItem) => void;
  onOpenFolderStrip: (libraryId: string, folderPath: string, folderName: string) => void;
}

export function Lightbox({
  items,
  index,
  librariesById,
  onChangeIndex,
  onClose,
  onToggleFavorite,
  onOpenFolderStrip,
}: LightboxProps) {
  const item = items[index];
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showChrome, setShowChrome] = useState(true);
  const [slideshow, setSlideshow] = useState(false);
  const [intervalSec, setIntervalSec] = useState(4);

  const dragRef = useRef<{ active: boolean; x: number; y: number; px: number; py: number }>({
    active: false,
    x: 0,
    y: 0,
    px: 0,
    py: 0,
  });
  const touchStartRef = useRef<{ x: number; y: number; t: number } | null>(null);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [index]);

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  // Preload adjacent images
  useEffect(() => {
    [index - 1, index + 1].forEach((i) => {
      const adj = items[i];
      if (adj && adj.type === 'image') {
        const img = new Image();
        img.src = mediaUrl(adj.id);
      }
    });
  }, [index, items]);

  // Slideshow timer
  useEffect(() => {
    if (!slideshow || items.length <= 1) return;
    if (item?.type === 'video') return;
    const timer = window.setInterval(() => {
      onChangeIndex((index + 1) % items.length);
    }, intervalSec * 1000);
    return () => window.clearInterval(timer);
  }, [slideshow, intervalSec, index, items.length, item?.type, onChangeIndex]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') onChangeIndex(Math.min(items.length - 1, index + 1));
      else if (e.key === 'ArrowLeft') onChangeIndex(Math.max(0, index - 1));
      else if (e.key === ' ') {
        e.preventDefault();
        setSlideshow((s) => !s);
      } else if (e.key === 'f' || e.key === 'F') {
        if (item) onToggleFavorite(item);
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
  }, [index, items.length, item, onChangeIndex, onClose, onToggleFavorite]);

  if (!item) return null;
  const lib = librariesById.get(item.libraryId);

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
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY, t: Date.now() };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current || zoom > 1.05) {
      touchStartRef.current = null;
      return;
    }
    const touch = e.changedTouches[0];
    const dx = touch.clientX - touchStartRef.current.x;
    const dy = touch.clientY - touchStartRef.current.y;
    const dt = Date.now() - touchStartRef.current.t;
    touchStartRef.current = null;

    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4 && dt < 500) {
      if (dx < 0 && index < items.length - 1) onChangeIndex(index + 1);
      else if (dx > 0 && index > 0) onChangeIndex(index - 1);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#050608]/95 backdrop-blur-md text-white flex flex-col select-none"
      onWheel={handleWheel}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >
      {/* Top Bar */}
      <div
        className={`absolute top-0 inset-x-0 z-20 flex items-center justify-between px-3 sm:px-6 h-14 bg-gradient-to-b from-black/75 to-transparent transition-opacity duration-200 safe-pt ${
          showChrome ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-2 text-xs text-white/80 tabular-nums">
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

        <div className="flex items-center gap-1.5">
          {item.type === 'image' && (
            <>
              <button
                onClick={() => setZoom((z) => {
                  const nz = Math.max(1, Number((z - 0.5).toFixed(2)));
                  if (nz === 1) setPan({ x: 0, y: 0 });
                  return nz;
                })}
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

      {/* Main Media Stage */}
      <div
        className="flex-1 flex items-center justify-center relative overflow-hidden p-2 sm:p-10"
        onClick={(e) => {
          if (e.target === e.currentTarget) setShowChrome((s) => !s);
        }}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {item.type === 'video' ? (
          <video
            key={item.id}
            src={mediaUrl(item.id)}
            controls
            autoPlay
            playsInline
            className="max-h-full max-w-full rounded-lg shadow-2xl"
          />
        ) : (
          <img
            key={item.id}
            src={mediaUrl(item.id)}
            alt={item.fileName}
            draggable={false}
            onMouseDown={handleMouseDown}
            onClick={() => setShowChrome((s) => !s)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (zoom > 1) {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              } else {
                setZoom(2);
              }
            }}
            className={`max-h-full max-w-full object-contain rounded-sm shadow-2xl transition-transform duration-150 ${
              zoom > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
            }`}
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            }}
          />
        )}

        {/* Prev / Next Arrows */}
        {index > 0 && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onChangeIndex(index - 1);
            }}
            className={`hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/45 hover:bg-black/75 border border-white/15 backdrop-blur-md items-center justify-center cursor-pointer transition-opacity ${
              showChrome ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
        )}
        {index < items.length - 1 && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onChangeIndex(index + 1);
            }}
            className={`hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/45 hover:bg-black/75 border border-white/15 backdrop-blur-md items-center justify-center cursor-pointer transition-opacity ${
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

            <button
              onClick={() => setSlideshow((s) => !s)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer ${
                slideshow ? 'bg-amber-500 text-black' : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
              title="自动幻灯片 (Space)"
            >
              {slideshow ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{slideshow ? `${intervalSec}s` : '轮播'}</span>
            </button>

            {slideshow && (
              <button
                onClick={() => setIntervalSec((s) => (s === 3 ? 5 : s === 5 ? 8 : 3))}
                className="px-2 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-[11px] tabular-nums cursor-pointer"
              >
                {intervalSec}s
              </button>
            )}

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
