import { useEffect, useState } from 'react';
import { BookOpen, ChevronRight, FolderOpen } from 'lucide-react';
import { fetchLibraryFolders, mediaUrl, thumbUrl } from '../api';
import type { FolderCard, MediaItem } from '../types';

interface FolderShelfProps {
  libraryId: string;
  libraryName: string;
  accent: string;
  prefix: string;
  onChangePrefix: (nextPrefix: string) => void;
  onOpenStripReader: (folderPath: string, folderName: string) => void;
  onSelectDirectItem: (item: MediaItem, list: MediaItem[], idx: number) => void;
}

export function FolderShelf({
  libraryId,
  libraryName,
  accent,
  prefix,
  onChangePrefix,
  onOpenStripReader,
  onSelectDirectItem,
}: FolderShelfProps) {
  const [folders, setFolders] = useState<FolderCard[]>([]);
  const [directItems, setDirectItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    fetchLibraryFolders(libraryId, prefix)
      .then((res) => {
        if (cancelled) return;
        setFolders(res.folders);
        setDirectItems(res.directItems);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '加载失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [libraryId, prefix]);

  const segments = prefix ? prefix.split('/').filter(Boolean) : [];

  return (
    <div className="space-y-4">
      {/* Breadcrumbs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 text-xs sm:text-sm">
          <button
            onClick={() => onChangePrefix('')}
            className="px-2 py-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer font-medium"
            style={{ color: segments.length === 0 ? 'var(--text)' : 'var(--text-muted)' }}
          >
            {libraryName}
          </button>
          {segments.map((seg, i) => {
            const path = segments.slice(0, i + 1).join('/');
            const isLast = i === segments.length - 1;
            return (
              <div key={path} className="flex items-center gap-1">
                <ChevronRight className="w-3.5 h-3.5" style={{ color: 'var(--text-dim)' }} />
                <button
                  onClick={() => onChangePrefix(path)}
                  className="px-2 py-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer font-medium"
                  style={{ color: isLast ? 'var(--text)' : 'var(--text-muted)' }}
                >
                  {seg}
                </button>
              </div>
            );
          })}
        </div>

        {directItems.length > 0 && (
          <button
            onClick={() => onOpenStripReader(prefix, segments[segments.length - 1] || libraryName)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-white cursor-pointer transition-transform active:scale-95"
            style={{ background: accent }}
          >
            <BookOpen className="w-3.5 h-3.5" />
            写真长图模式 ({directItems.length})
          </button>
        )}
      </div>

      {loading ? (
        <div className="py-16 flex justify-center">
          <span className="w-6 h-6 rounded-full border-2 border-amber-400 border-t-transparent animate-spin" />
        </div>
      ) : error ? (
        <div className="py-16 text-center text-sm text-rose-400">{error}</div>
      ) : (
        <>
          {folders.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
              {folders.map((folder) => {
                const c0 = folder.coverIds[0];
                const c1 = folder.coverIds[1];
                const c2 = folder.coverIds[2];
                return (
                  <button
                    key={folder.path}
                    onClick={() => onChangePrefix(folder.path)}
                    className="group text-left rounded-2xl overflow-hidden border transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl cursor-pointer"
                    style={{
                      background: 'var(--bg-card)',
                      borderColor: 'var(--border)',
                    }}
                  >
                    <div className="relative aspect-[4/3] w-full bg-black/30 overflow-hidden grid grid-cols-3 gap-0.5">
                      {c0 ? (
                        <div className={`${c1 ? 'col-span-2' : 'col-span-3'} h-full overflow-hidden`}>
                          <img
                            src={thumbUrl(c0, 480)}
                            alt={folder.name}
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
                      <span className="absolute bottom-2 right-2 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-black/65 backdrop-blur-md text-white tabular-nums">
                        {folder.itemCount} 项
                      </span>
                    </div>
                    <div className="p-2.5 sm:p-3">
                      <p className="text-xs sm:text-sm font-medium truncate" style={{ color: 'var(--text)' }}>
                        {folder.name}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {directItems.length > 0 && (
            <div className="pt-2">
              <div className="columns-2 sm:columns-3 md:columns-4 lg:columns-5 gap-2.5 sm:gap-3 space-y-2.5 sm:space-y-3">
                {directItems.map((item, idx) => (
                  <div
                    key={item.id}
                    onClick={() => onSelectDirectItem(item, directItems, idx)}
                    className="group relative break-inside-avoid rounded-xl overflow-hidden cursor-pointer border"
                    style={{ background: 'var(--bg-card)', borderColor: 'var(--border)' }}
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
                        src={thumbUrl(item.id, 520, item.mtimeMs)}
                        alt={item.fileName}
                        loading="lazy"
                        className="w-full h-auto block object-contain transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    )}
                    <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/75 to-transparent opacity-0 group-hover:opacity-100 transition-opacity">
                      <p className="text-[10px] text-white truncate">{item.fileName}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {folders.length === 0 && directItems.length === 0 && (
            <div className="py-16 text-center text-sm" style={{ color: 'var(--text-dim)' }}>
              此目录下暂无媒体文件
            </div>
          )}
        </>
      )}
    </div>
  );
}
