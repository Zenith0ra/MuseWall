import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Heart, Play } from 'lucide-react';
import { mediaUrl, thumbUrl } from '../api';
import type { Density, LibraryInfo, MediaItem } from '../types';

interface MasonryGridProps {
  items: MediaItem[];
  librariesById: Map<string, LibraryInfo>;
  density: Density;
  hasMore: boolean;
  loading: boolean;
  onLoadMore: () => void;
  onSelectItem: (item: MediaItem, index: number) => void;
  onToggleFavorite: (item: MediaItem) => void;
  onOpenFolderStrip: (libraryId: string, folderPath: string, folderName: string) => void;
}

function getColumnCount(width: number, density: Density): number {
  if (width < 640) return density === 'compact' ? 3 : 2;
  if (width < 1024) return density === 'cozy' ? 2 : density === 'compact' ? 4 : 3;
  if (width < 1440) return density === 'cozy' ? 3 : density === 'compact' ? 5 : 4;
  return density === 'cozy' ? 4 : density === 'compact' ? 6 : 5;
}

export function MasonryGrid({
  items,
  librariesById,
  density,
  hasMore,
  loading,
  onLoadMore,
  onSelectItem,
  onToggleFavorite,
  onOpenFolderStrip,
}: MasonryGridProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(() => getColumnCount(typeof window !== 'undefined' ? window.innerWidth : 1280, density));

  useEffect(() => {
    const updateCols = () => {
      const w = containerRef.current?.clientWidth || window.innerWidth;
      setCols(getColumnCount(w, density));
    };
    updateCols();
    const ro = new ResizeObserver(updateCols);
    if (containerRef.current) ro.observe(containerRef.current);
    window.addEventListener('resize', updateCols);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateCols);
    };
  }, [density]);

  // Infinite scroll sentinel
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || loading) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          onLoadMore();
        }
      },
      { rootMargin: '600px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMore, loading, onLoadMore]);

  // Shortest-column balanced placement using exact aspect ratios
  const columns = useMemo(() => {
    const colItems: Array<Array<{ item: MediaItem; index: number }>> = Array.from({ length: cols }, () => []);
    const colHeights = new Array<number>(cols).fill(0);

    items.forEach((item, index) => {
      let best = 0;
      for (let i = 1; i < cols; i += 1) {
        if (colHeights[i] < colHeights[best]) best = i;
      }
      const w = item.width > 0 ? item.width : 4;
      const h = item.height > 0 ? item.height : 3;
      const ratio = Math.max(0.45, Math.min(2.4, h / w));
      colItems[best].push({ item, index });
      colHeights[best] += ratio + 0.04;
    });

    return colItems;
  }, [items, cols]);

  const gapClass = density === 'compact' ? 'gap-2 sm:gap-2.5' : density === 'cozy' ? 'gap-4 sm:gap-5' : 'gap-2.5 sm:gap-3.5';

  return (
    <div ref={containerRef} className="w-full">
      <div className={`grid ${gapClass}`} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {columns.map((col, colIdx) => (
          <div key={colIdx} className={`flex flex-col ${gapClass}`}>
            {col.map(({ item, index }) => {
              const lib = librariesById.get(item.libraryId);
              const w = item.width > 0 ? item.width : 4;
              const h = item.height > 0 ? item.height : 3;
              const clampedRatio = Math.max(0.45, Math.min(2.3, h / w));

              return (
                <article
                  key={item.id}
                  onClick={() => onSelectItem(item, index)}
                  className="group relative overflow-hidden rounded-xl sm:rounded-2xl cursor-pointer select-none animate-card-in border transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl"
                  style={{
                    background: 'var(--bg-card)',
                    borderColor: 'var(--border)',
                    aspectRatio: `1 / ${clampedRatio}`,
                  }}
                >
                  {item.type === 'video' ? (
                    <video
                      src={`${mediaUrl(item.id)}#t=0.5`}
                      preload="metadata"
                      muted
                      playsInline
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <img
                      src={thumbUrl(item.id, density === 'cozy' ? 900 : 520, item.mtimeMs)}
                      alt={item.fileName}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                    />
                  )}

                  {/* Video badge */}
                  {item.type === 'video' && (
                    <div className="absolute top-2 left-2 flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/65 backdrop-blur-md text-white text-[11px] font-medium">
                      <Play className="w-3 h-3 fill-white" />
                      视频
                    </div>
                  )}

                  {/* Always-visible favorite indicator on mobile if favorited */}
                  {item.isFavorite && (
                    <div className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/55 backdrop-blur-md flex items-center justify-center sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                      <Heart className="w-3.5 h-3.5 fill-rose-500 text-rose-500" />
                    </div>
                  )}

                  {/* Desktop Hover Overlay */}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-black/25 opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex flex-col justify-between p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="pointer-events-auto truncate max-w-[70%] text-[10px] font-medium px-2 py-0.5 rounded-full backdrop-blur-md text-white border border-white/15"
                        style={{ background: lib ? `${lib.accent}44` : 'rgba(0,0,0,0.45)' }}
                      >
                        {lib?.name || item.libraryId}
                      </span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFavorite(item);
                        }}
                        className="pointer-events-auto w-7 h-7 rounded-full bg-black/55 hover:bg-black/80 backdrop-blur-md flex items-center justify-center text-white transition-transform active:scale-90 cursor-pointer"
                        title={item.isFavorite ? '取消收藏' : '收藏'}
                      >
                        <Heart
                          className={`w-3.5 h-3.5 ${item.isFavorite ? 'fill-rose-500 text-rose-500' : 'text-white'}`}
                        />
                      </button>
                    </div>

                    <div className="flex items-end justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium text-white truncate drop-shadow">
                          {item.folderPath ? item.folderName : item.fileName}
                        </p>
                      </div>
                      {item.folderPath && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenFolderStrip(item.libraryId, item.folderPath, item.folderName);
                          }}
                          className="pointer-events-auto shrink-0 flex items-center gap-1 px-2 py-1 rounded-full bg-white/15 hover:bg-white/30 backdrop-blur-md text-[10px] text-white font-medium cursor-pointer transition-colors"
                          title="长图下拉浏览整套图"
                        >
                          <BookOpen className="w-3 h-3" />
                          整套
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ))}
      </div>

      {/* Sentinel & footer status */}
      <div ref={sentinelRef} className="w-full py-10 flex flex-col items-center justify-center gap-2 text-xs" style={{ color: 'var(--text-dim)' }}>
        {loading && (
          <div className="flex items-center gap-2">
            <span className="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin" />
            <span>正在铺展更多画面…</span>
          </div>
        )}
        {!loading && !hasMore && items.length > 0 && <span>已展示全部 {items.length} 项内容</span>}
      </div>
    </div>
  );
}
