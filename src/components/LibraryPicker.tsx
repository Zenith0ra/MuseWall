import { useEffect, useRef } from 'react';
import { ArrowRight, ChevronDown, ChevronRight, Layers } from 'lucide-react';
import { thumbUrl } from '../api';
import type { LibraryInfo } from '../types';

interface LibraryPickerProps {
  libraries: LibraryInfo[];
  open: boolean;
  onOpenChange: (nextOpen: boolean) => void;
  onSelectLibrary: (id: string) => void;
  onOpenHub: () => void;
}

export function LibraryPicker({
  libraries,
  open,
  onOpenChange,
  onSelectLibrary,
  onOpenHub,
}: LibraryPickerProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const nonEmpty = libraries.filter((l) => l.itemCount > 0);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        onClick={() => onOpenChange(!open)}
        className="flex items-center gap-1.5 px-3 h-8 rounded-full border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap hover:bg-white/10"
        style={{
          background: open ? 'var(--accent-soft)' : 'var(--bg-chip)',
          borderColor: open ? 'var(--accent)' : 'var(--border)',
          color: open ? 'var(--accent)' : 'var(--text)',
        }}
        title="切换或进入图库"
      >
        <Layers className="w-3.5 h-3.5" />
        <span>图库</span>
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <>
          {/* Click-outside backdrop */}
          <div
            className="fixed inset-0 z-40 bg-black/25 sm:bg-transparent"
            onClick={() => onOpenChange(false)}
          />

          {/* Anchored dropdown extending directly from the button */}
          <div
            className="absolute left-0 top-[calc(100%+8px)] z-50 w-[min(280px,calc(100vw-24px))] max-h-[68dvh] rounded-2xl border flex flex-col overflow-hidden shadow-2xl glass-panel animate-dropdown-in"
            style={{ background: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
          >
            <div className="overflow-y-auto flex-1 p-1.5 space-y-0.5">
              {nonEmpty.map((lib) => {
                const cover = lib.coverIds[0];
                return (
                  <button
                    key={lib.id}
                    onClick={() => onSelectLibrary(lib.id)}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer hover:bg-white/[0.08] active:bg-white/[0.14]"
                    style={{ color: 'var(--text)' }}
                  >
                    <div className="w-9 h-9 rounded-lg overflow-hidden shrink-0 bg-black/30 ring-1 ring-white/10">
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

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: lib.accent }} />
                        <span className="text-[13px] font-medium truncate">{lib.name}</span>
                      </div>
                      <p className="text-[11px] tabular-nums mt-0.5" style={{ color: 'var(--text-dim)' }}>
                        {lib.itemCount} 项{lib.folderCount > 0 ? ` · ${lib.folderCount} 文件夹` : ''}
                      </p>
                    </div>

                    <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-35" />
                  </button>
                );
              })}
            </div>

            <div className="p-1.5 shrink-0" style={{ borderTop: '1px solid var(--border)' }}>
              <button
                onClick={onOpenHub}
                className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer hover:opacity-90"
                style={{ color: 'var(--accent)', background: 'var(--accent-soft)' }}
              >
                查看图库展厅
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
