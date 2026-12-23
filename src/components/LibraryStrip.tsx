import { ArrowRight, Shuffle } from 'lucide-react';
import { thumbUrl } from '../api';
import type { LibraryInfo } from '../types';

interface LibraryStripProps {
  libraries: LibraryInfo[];
  onSelectLibrary: (id: string) => void;
  onOpenHub: () => void;
}

export function LibraryStrip({ libraries, onSelectLibrary, onOpenHub }: LibraryStripProps) {
  const nonEmpty = libraries.filter((l) => l.itemCount > 0);
  return (
    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
      {nonEmpty.map((lib) => {
        const cover = lib.coverIds[0];
        return (
          <button
            key={lib.id}
            onClick={() => onSelectLibrary(lib.id)}
            className="group shrink-0 flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full border transition-all cursor-pointer hover:scale-[1.02]"
            style={{
              background: 'var(--bg-chip)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
            title={`${lib.name}（${lib.itemCount} 项，首页权重 ${lib.effectivePercent}%）`}
          >
            <div className="w-7 h-7 rounded-full overflow-hidden shrink-0 bg-black/30 ring-1 ring-white/10">
              {cover ? (
                <img
                  src={thumbUrl(cover, 480)}
                  alt={lib.name}
                  className="w-full h-full object-cover"
                  loading="lazy"
                />
              ) : (
                <div className="w-full h-full" style={{ background: lib.accent }} />
              )}
            </div>
            <span className="text-xs font-medium whitespace-nowrap">{lib.name}</span>
            <span
              className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full tabular-nums"
              style={{
                background: lib.effectivePercent > 0 ? `${lib.accent}24` : 'var(--bg-chip-hover)',
                color: lib.effectivePercent > 0 ? lib.accent : 'var(--text-dim)',
              }}
            >
              {lib.effectivePercent > 0 ? `${lib.effectivePercent}%` : '隐藏'}
            </span>
          </button>
        );
      })}
      <button
        onClick={onOpenHub}
        className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
        style={{
          borderColor: 'var(--border-strong)',
          color: 'var(--text-muted)',
          background: 'transparent',
        }}
      >
        <Shuffle className="w-3.5 h-3.5" />
        全部图库
        <ArrowRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
