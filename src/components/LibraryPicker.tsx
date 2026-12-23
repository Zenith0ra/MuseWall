import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronDown, Layers, X } from 'lucide-react';
import { thumbUrl } from '../api';
import type { LibraryInfo } from '../types';

interface LibraryPickerProps {
  libraries: LibraryInfo[];
  onSelectLibrary: (id: string) => void;
  onOpenHub: () => void;
}

export function LibraryPicker({ libraries, onSelectLibrary, onOpenHub }: LibraryPickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const nonEmpty = libraries.filter((l) => l.itemCount > 0);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onClickOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        // On mobile the bottom sheet backdrop handles closing
        if (window.innerWidth >= 640) setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, [open]);

  const handlePick = (id: string) => {
    setOpen(false);
    onSelectLibrary(id);
  };

  const handleOpenHub = () => {
    setOpen(false);
    onOpenHub();
  };

  const renderList = () => (
    <div className="flex flex-col">
      <div className="divide-y" style={{ borderColor: 'var(--border)' }}>
        {nonEmpty.map((lib) => {
          const cover = lib.coverIds[0];
          return (
            <button
              key={lib.id}
              onClick={() => handlePick(lib.id)}
              className="w-full flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-white/10 transition-colors cursor-pointer"
              style={{ color: 'var(--text)' }}
            >
              <div className="w-9 h-9 rounded-xl overflow-hidden shrink-0 bg-black/30 ring-1 ring-white/10">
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
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: lib.accent }} />
                  <span className="text-sm font-medium truncate">{lib.name}</span>
                </div>
                <p className="text-[11px] tabular-nums mt-0.5" style={{ color: 'var(--text-dim)' }}>
                  {lib.itemCount} 项{lib.folderCount > 0 ? ` · ${lib.folderCount} 文件夹` : ''}
                </p>
              </div>

              <span
                className="shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded-full tabular-nums"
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
      </div>

      <div className="p-2 border-t shrink-0" style={{ borderColor: 'var(--border)' }}>
        <button
          onClick={handleOpenHub}
          className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-medium hover:bg-white/10 transition-colors cursor-pointer"
          style={{ color: 'var(--accent)', background: 'var(--accent-soft)' }}
        >
          查看图库展厅
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        onClick={() => setOpen((o) => !o)}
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
          {/* Desktop Popover */}
          <div
            className="hidden sm:flex flex-col absolute left-0 top-10 z-40 w-80 max-h-[70vh] rounded-2xl border overflow-hidden shadow-2xl glass-panel"
            style={{ background: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
          >
            <div className="shrink-0 px-3.5 py-2.5 border-b flex items-center justify-between" style={{ borderColor: 'var(--border)' }}>
              <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                选择图库（{nonEmpty.length}）
              </span>
            </div>
            <div className="overflow-y-auto flex-1">{renderList()}</div>
          </div>

          {/* Mobile Bottom Sheet */}
          <div
            className="sm:hidden fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-end justify-center"
            onClick={(e) => {
              if (e.target === e.currentTarget) setOpen(false);
            }}
          >
            <div
              className="w-full max-h-[75vh] rounded-t-3xl border-t flex flex-col overflow-hidden shadow-2xl safe-pb"
              style={{ background: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
            >
              <div className="shrink-0 px-4 py-3 border-b flex items-center justify-between" style={{ borderColor: 'var(--border)' }}>
                <span className="text-sm font-semibold">选择图库（{nonEmpty.length}）</span>
                <button
                  onClick={() => setOpen(false)}
                  className="p-1.5 rounded-full hover:bg-white/10 cursor-pointer"
                  aria-label="关闭"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="overflow-y-auto flex-1">{renderList()}</div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
