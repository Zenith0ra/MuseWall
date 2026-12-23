import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Heart, Play } from 'lucide-react';
import { mediaUrl, thumbUrl } from '../api';
import type { BoardStyle, Density, LibraryInfo, MediaItem } from '../types';

interface MasonryGridProps {
  items: MediaItem[];
  librariesById: Map<string, LibraryInfo>;
  density: Density;
  boardStyle: BoardStyle;
  indexOffset?: number;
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

// Deterministic organic micro-tilt per item id
function getCardTilt(id: string, maxDeg: number): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  const norm = ((Math.abs(hash) % 1000) / 1000) * 2 - 1;
  return Math.round(norm * maxDeg * 100) / 100;
}

// Subtle staggered top offsets per column so dynamic wall never feels like a spreadsheet
const STAGGER_OFFSETS = [0, 22, 8, 30, 14, 24];

export function MasonryGrid({
  items,
  librariesById,
  density,
  boardStyle,
  indexOffset = 0,
  hasMore,
  loading,
  onLoadMore,
  onSelectItem,
  onToggleFavorite,
  onOpenFolderStrip,
}: MasonryGridProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(() =>
    getColumnCount(typeof window !== 'undefined' ? window.innerWidth : 1280, density)
  );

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

  const columns = useMemo(() => {
    const colItems: Array<Array<{ item: MediaItem; index: number }>> = Array.from(
      { length: cols },
      () => []
    );
    const colHeights = new Array<number>(cols).fill(0);

    items.forEach((item, localIdx) => {
      let best = 0;
      for (let i = 1; i < cols; i += 1) {
        if (colHeights[i] < colHeights[best]) best = i;
      }
      const w = item.width > 0 ? item.width : 4;
      const h = item.height > 0 ? item.height : 3;
      const ratio = h / w;
      colItems[best].push({ item, index: localIdx + indexOffset });
      colHeights[best] += ratio + (boardStyle === 'polaroid' ? 0.22 : 0.05);
    });

    return colItems;
  }, [items, cols, indexOffset, boardStyle]);

  const gapClass =
    boardStyle === 'seamless'
      ? 'gap-1'
      : boardStyle === 'polaroid'
      ? density === 'compact'
        ? 'gap-3 sm:gap-4'
        : 'gap-4 sm:gap-6'
      : density === 'compact'
      ? 'gap-2.5 sm:gap-3'
      : density === 'cozy'
      ? 'gap-4 sm:gap-6'
      : 'gap-3 sm:gap-4';

  return (
    <div ref={containerRef} className="w-full">
      <div
        className={`grid ${gapClass} items-start`}
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
      >
        {columns.map((col, colIdx) => {
          const staggerPx =
            boardStyle === 'seamless' || cols <= 1
              ? 0
              : cols === 2
              ? colIdx === 1
                ? 18
                : 0
              : STAGGER_OFFSETS[colIdx % STAGGER_OFFSETS.length];

          return (
            <div
              key={colIdx}
              className={`flex flex-col ${gapClass}`}
              style={staggerPx > 0 ? { paddingTop: `${staggerPx}px` } : undefined}
            >
              {col.map(({ item, index }) => {
                const lib = librariesById.get(item.libraryId);
                const exactAspect =
                  item.width > 0 && item.height > 0 ? `${item.width} / ${item.height}` : undefined;
                const accent = lib?.accent || '#f59e0b';

                if (boardStyle === 'polaroid') {
                  const tilt = getCardTilt(item.id, 2.4);
                  const hasTape = index % 3 === 0;
                  return (
                    <article
                      key={item.id}
                      onClick={() => onSelectItem(item, index)}
                      className="dynamic-card group relative bg-[#faf6ee] p-1.5 pb-6 sm:p-2 sm:pb-7 rounded-[4px] shadow-[0_12px_28px_rgba(0,0,0,0.34)] border border-[#e6dcc8] cursor-pointer select-none animate-card-in"
                      style={{
                        ['--card-tilt' as string]: `${tilt}deg`,
                        ['--card-glow' as string]: `${accent}55`,
                      }}
                    >
                      {hasTape && (
                        <div className="washi-tape-sage pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 w-10 h-3.5 -rotate-2 rounded-[1px] opacity-85 z-10" />
                      )}
                      <div
                        className="relative w-full overflow-hidden rounded-[2px] bg-[#1e1b18]"
                        style={exactAspect ? { aspectRatio: exactAspect } : undefined}
                      >
                        {item.type === 'video' ? (
                          <video
                            src={`${mediaUrl(item.id)}#t=0.5`}
                            preload="metadata"
                            muted
                            playsInline
                            className="w-full h-auto block object-contain"
                          />
                        ) : (
                          <img
                            src={thumbUrl(item.id, density === 'cozy' ? 900 : 520, item.mtimeMs)}
                            alt={item.fileName}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-auto block object-contain transition-transform duration-500 group-hover:scale-[1.03]"
                          />
                        )}
                        {item.type === 'video' && (
                          <div className="absolute top-1.5 left-1.5 flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-black/65 text-white text-[10px]">
                            <Play className="w-2.5 h-2.5 fill-white" />
                          </div>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleFavorite(item);
                          }}
                          className={`absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/50 backdrop-blur-sm flex items-center justify-center cursor-pointer transition-opacity ${
                            item.isFavorite ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                          }`}
                        >
                          <Heart
                            className={`w-3 h-3 ${
                              item.isFavorite ? 'fill-rose-500 text-rose-500' : 'text-white'
                            }`}
                          />
                        </button>
                      </div>
                      <div className="absolute inset-x-2 bottom-1.5 flex items-center justify-between text-[#52463a]">
                        <span className="text-[10px] font-serif italic truncate max-w-[78%] pr-1.5 leading-snug">
                          {item.folderPath ? item.folderName : lib?.name || ''}
                        </span>
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ background: accent }}
                        />
                      </div>
                    </article>
                  );
                }

                // Dynamic (lively staggered + micro-tilt + colored glow) OR Seamless
                const tilt = boardStyle === 'dynamic' ? getCardTilt(item.id, 0.9) : 0;
                const radiusCls = boardStyle === 'seamless' ? 'rounded-[4px]' : 'rounded-2xl';

                return (
                  <article
                    key={item.id}
                    onClick={() => onSelectItem(item, index)}
                    className={`${
                      boardStyle === 'dynamic' ? 'dynamic-card ring-1 ring-white/10' : ''
                    } group relative overflow-hidden ${radiusCls} cursor-pointer select-none animate-card-in`}
                    style={{
                      background: 'var(--bg-card)',
                      ...(exactAspect ? { aspectRatio: exactAspect } : undefined),
                      ...(boardStyle === 'dynamic'
                        ? {
                            ['--card-tilt' as string]: `${tilt}deg`,
                            ['--card-glow' as string]: `${accent}66`,
                          }
                        : undefined),
                    }}
                  >
                    {item.type === 'video' ? (
                      <video
                        src={`${mediaUrl(item.id)}#t=0.5`}
                        preload="metadata"
                        muted
                        playsInline
                        className="w-full h-auto block object-contain transition-transform duration-500 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <img
                        src={thumbUrl(item.id, density === 'cozy' ? 900 : 520, item.mtimeMs)}
                        alt={item.fileName}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-auto block object-contain transition-transform duration-500 group-hover:scale-[1.03]"
                      />
                    )}

                    {/* Subtle warm top glint on dynamic cards */}
                    {boardStyle === 'dynamic' && (
                      <div className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-inset ring-white/12" />
                    )}

                    {/* Video badge */}
                    {item.type === 'video' && (
                      <div className="absolute top-2 left-2 flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/65 backdrop-blur-md text-white text-[11px] font-medium">
                        <Play className="w-3 h-3 fill-white" />
                        视频
                      </div>
                    )}

                    {/* Favorite indicator */}
                    {item.isFavorite && (
                      <div className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/55 backdrop-blur-md flex items-center justify-center sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                        <Heart className="w-3.5 h-3.5 fill-rose-500 text-rose-500" />
                      </div>
                    )}

                    {/* Hover Overlay */}
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-black/25 opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex flex-col justify-between p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="pointer-events-auto truncate max-w-[70%] text-[10px] font-medium px-2 py-0.5 rounded-full backdrop-blur-md text-white border border-white/15"
                          style={{ background: `${accent}55` }}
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
                            className={`w-3.5 h-3.5 ${
                              item.isFavorite ? 'fill-rose-500 text-rose-500' : 'text-white'
                            }`}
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
          );
        })}
      </div>

      {/* Sentinel & footer status */}
      <div
        ref={sentinelRef}
        className="w-full py-10 flex flex-col items-center justify-center gap-2 text-xs"
        style={{ color: 'var(--text-dim)' }}
      >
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
