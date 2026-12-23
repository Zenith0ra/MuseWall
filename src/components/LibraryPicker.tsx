import { useEffect, useRef } from 'react';
import { ArrowRight, ChevronDown, ChevronRight, Layers, X } from 'lucide-react';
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
    const onClickOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        if (window.innerWidth >= 640) onOpenChange(false);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, [open, onOpenChange]);

  const handlePick = (id: string) => {
    onSelectLibrary(id);
  };

  const handleOpenHub = () => {
    onOpenHub();
  };

  const renderList = () => (
    <div className="flex flex-col">
      <div className="p-2 space-y-1">
        {nonEmpty.map((lib) => {
          const cover = lib.coverIds[0];
          return (
            <button
              key={lib.id}
              onClick={() => handlePick(lib.id)}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors cursor-pointer hover:bg-white/[0.08] active:bg-white/[0.12]"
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

              <ChevronRight className="w-4 h-4 shrink-0 opacity-35" />
            </button>
          );
        })}
      </div>

      <div className="px-2 pb-2 pt-1 shrink-0">
        <button
          onClick={handleOpenHub}
          className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-medium transition-colors cursor-pointer hover:opacity-90"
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
          {/* Desktop Popover */}
          <div
            className="hidden sm:flex flex-col absolute left-0 top-10 z-40 w-80 max-h-[70vh] rounded-2xl border overflow-hidden shadow-2xl glass-panel"
            style={{ background: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
          >
            <div className="shrink-0 px-4 py-2.5 flex items-center justify-between" style={{ borderBottom: '1px solid var(--border)' }}>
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
              if (e.target === e.currentTarget) onOpenChange(false);
            }}
          >
            <div
              className="w-full max-h-[75vh] rounded-t-3xl border-t flex flex-col overflow-hidden shadow-2xl safe-pb"
              style={{ background: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
            >
              <div className="shrink-0 px-4 py-3 flex items-center justify-between" style={{ borderBottom: '1px solid var(--border)' }}>
                <span className="text-sm font-semibold">选择图库（{nonEmpty.length}）</span>
                <button
                  onClick={() => onOpenChange(false)}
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
