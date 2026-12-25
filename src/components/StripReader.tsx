import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Download, Heart, Maximize2, Minimize2, Smartphone } from 'lucide-react';
import { fetchFolderItems, mediaUrl, triggerMediaDownload } from '../api';
import type { MediaItem } from '../types';

interface StripReaderProps {
  libraryId: string;
  folderPath: string;
  folderName: string;
  onClose: () => void;
  onToggleFavorite: (item: MediaItem) => void;
}

type WidthMode = 'narrow' | 'medium' | 'full';

export function StripReader({ libraryId, folderPath, folderName, onClose, onToggleFavorite }: StripReaderProps) {
  const isElectron = Boolean(window.musewallDesktop?.isElectron);
  const [items, setItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [widthMode, setWidthMode] = useState<WidthMode>('medium');
  const [currentIdx, setCurrentIdx] = useState(1);
  const scrollRafRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchFolderItems(libraryId, folderPath)
      .then((res) => {
        if (!cancelled) setItems(res.items);
      })
      .catch(() => {
        if (!cancelled) setItems([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [libraryId, folderPath]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      if (scrollRafRef.current !== null) cancelAnimationFrame(scrollRafRef.current);
    };
  }, [onClose]);

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const max = Math.max(1, el.scrollHeight - el.clientHeight);
      const ratio = el.scrollTop / max;
      const est = Math.min(items.length, Math.max(1, Math.round(ratio * (items.length - 1)) + 1));
      setCurrentIdx((prev) => (prev === est ? prev : est));
    });
  };

  const widthClass =
    widthMode === 'narrow' ? 'max-w-xl' : widthMode === 'full' ? 'max-w-none' : 'max-w-3xl';

  return (
    <div className="fixed inset-0 z-50 bg-[#07080b] text-white flex flex-col">
      {/* Top sticky bar */}
      <header
        style={isElectron ? { paddingRight: 152 } : undefined}
        className={`shrink-0 h-14 px-3 sm:px-5 flex items-center justify-between gap-3 border-b border-white/10 bg-[#0a0b0f]/90 backdrop-blur-lg safe-pt ${
          isElectron ? 'app-drag pr-[152px] sm:pr-[152px]' : ''
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 app-no-drag">
          <button
            onClick={onClose}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs font-medium cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            返回
          </button>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold truncate">{folderName || '整套浏览'}</h2>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 app-no-drag">
          <button
            onClick={() => setWidthMode('narrow')}
            className={`p-1.5 rounded-lg cursor-pointer ${widthMode === 'narrow' ? 'bg-amber-500 text-black' : 'bg-white/10 text-white/80 hover:bg-white/20'}`}
            title="窄幅"
          >
            <Smartphone className="w-4 h-4" />
          </button>
          <button
            onClick={() => setWidthMode('medium')}
            className={`p-1.5 rounded-lg cursor-pointer ${widthMode === 'medium' ? 'bg-amber-500 text-black' : 'bg-white/10 text-white/80 hover:bg-white/20'}`}
            title="适中"
          >
            <Minimize2 className="w-4 h-4" />
          </button>
          <button
            onClick={() => setWidthMode('full')}
            className={`p-1.5 rounded-lg cursor-pointer ${widthMode === 'full' ? 'bg-amber-500 text-black' : 'bg-white/10 text-white/80 hover:bg-white/20'}`}
            title="全宽"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Seamless vertical stream */}
      <div className="flex-1 overflow-y-auto" onScroll={handleScroll}>
        {loading ? (
          <div className="h-full flex items-center justify-center">
            <span className="w-7 h-7 rounded-full border-2 border-amber-400 border-t-transparent animate-spin" />
          </div>
        ) : (
          <div className={`mx-auto ${widthClass} flex flex-col gap-1 sm:gap-2 pb-20`}>
            {items.map((item) => (
              <div key={item.id} className="relative group w-full bg-black">
                {item.type === 'video' ? (
                  <video
                    src={mediaUrl(item.id)}
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full h-auto block"
                  />
                ) : (
                  <img
                    src={mediaUrl(item.id)}
                    alt={item.fileName}
                    loading="lazy"
                    className="w-full h-auto block"
                  />
                )}
                <div className="absolute top-3 right-3 flex items-center gap-2 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                  <button
                    onClick={() => triggerMediaDownload(item)}
                    className="w-9 h-9 rounded-full bg-black/55 hover:bg-black/80 backdrop-blur-md flex items-center justify-center cursor-pointer"
                    title="保存到本地"
                  >
                    <Download className="w-4 h-4 text-white" />
                  </button>
                  <button
                    onClick={() => {
                      onToggleFavorite(item);
                      setItems((prev) =>
                        prev.map((p) => (p.id === item.id ? { ...p, isFavorite: !p.isFavorite } : p))
                      );
                    }}
                    className="w-9 h-9 rounded-full bg-black/55 hover:bg-black/80 backdrop-blur-md flex items-center justify-center cursor-pointer"
                    title={item.isFavorite ? '取消收藏' : '收藏'}
                  >
                    <Heart className={`w-4 h-4 ${item.isFavorite ? 'fill-rose-500 text-rose-500' : 'text-white'}`} />
                  </button>
                </div>
              </div>
            ))}
            {items.length === 0 && (
              <div className="py-24 text-center text-white/50 text-sm">此目录没有可展示的图片</div>
            )}
          </div>
        )}
      </div>

      {/* Floating progress pill */}
      {items.length > 0 && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-black/75 backdrop-blur-md border border-white/15 text-xs font-medium tabular-nums shadow-lg">
          {currentIdx} / {items.length}
        </div>
      )}
    </div>
  );
}
