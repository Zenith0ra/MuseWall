import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  FolderPlus,
  FolderOpen,
  ImagePlus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { fetchLibraryFolders, formatBytes } from '../api';
import type { FolderCard, LibraryInfo } from '../types';

interface UploadModalProps {
  libraries: LibraryInfo[];
  initialLibraryId?: string | null;
  initialSubPath?: string;
  onClose: () => void;
  onUploaded: (res: {
    libraries: LibraryInfo[];
    totalItems: number;
    uploadedCount: number;
    libraryId: string;
    targetSubPath: string;
  }) => void;
}

export function UploadModal({
  libraries,
  initialLibraryId,
  initialSubPath = '',
  onClose,
  onUploaded,
}: UploadModalProps) {
  const defaultLibId =
    (initialLibraryId && libraries.some((l) => l.id === initialLibraryId)
      ? initialLibraryId
      : libraries[0]?.id) || '';

  const [selectedLibId, setSelectedLibId] = useState(defaultLibId);
  const [subPath, setSubPath] = useState(initialSubPath);
  const [showFolderPicker, setShowFolderPicker] = useState(Boolean(initialSubPath));
  const [folders, setFolders] = useState<FolderCard[]>([]);
  const [foldersLoading, setFoldersLoading] = useState(false);
  const [newFolder, setNewFolder] = useState('');

  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [progressBytes, setProgressBytes] = useState({ loaded: 0, total: 0 });
  const [error, setError] = useState('');
  const [resultMsg, setResultMsg] = useState('');

  const inputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const selectedLib = useMemo(
    () => libraries.find((l) => l.id === selectedLibId) || null,
    [libraries, selectedLibId]
  );

  // Build preview URLs for selected image files
  const previews = useMemo(() => {
    return files.slice(0, 24).map((file) => ({
      file,
      url: file.type.startsWith('image/') ? URL.createObjectURL(file) : '',
    }));
  }, [files]);

  useEffect(() => {
    return () => {
      previews.forEach((p) => {
        if (p.url) URL.revokeObjectURL(p.url);
      });
    };
  }, [previews]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !uploading) onClose();
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [onClose, uploading]);

  // Load subfolders when folder picker is open
  useEffect(() => {
    if (!showFolderPicker || !selectedLibId) return;
    let cancelled = false;
    setFoldersLoading(true);
    fetchLibraryFolders(selectedLibId, subPath)
      .then((res) => {
        if (!cancelled) setFolders(res.folders);
      })
      .catch(() => {
        if (!cancelled) setFolders([]);
      })
      .finally(() => {
        if (!cancelled) setFoldersLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showFolderPicker, selectedLibId, subPath]);

  const totalSize = useMemo(
    () => files.reduce((sum, f) => sum + f.size, 0),
    [files]
  );

  const addFiles = (incoming: FileList | File[]) => {
    const arr = Array.from(incoming).filter(
      (f) => f.type.startsWith('image/') || f.type.startsWith('video/') || /\.(jpg|jpeg|png|webp|gif|avif|bmp|mp4|webm|mov)$/i.test(f.name)
    );
    if (arr.length === 0) {
      setError('请选择图片或视频文件');
      return;
    }
    setError('');
    setResultMsg('');
    setFiles((prev) => [...prev, ...arr].slice(0, 100));
  };

  const removeFile = (idx: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleUpload = () => {
    if (files.length === 0 || !selectedLibId) {
      setError('请先选择目标图库和图片');
      return;
    }
    setUploading(true);
    setError('');
    setResultMsg('');
    setProgressPct(0);
    setProgressBytes({ loaded: 0, total: totalSize });

    const form = new FormData();
    form.append('libraryId', selectedLibId);
    if (subPath) form.append('subPath', subPath);
    if (newFolder.trim()) form.append('newFolder', newFolder.trim());
    form.append('fileNames', JSON.stringify(files.map((f) => f.name)));
    files.forEach((f) => form.append('files', f, f.name));

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) {
        setProgressBytes({ loaded: e.loaded, total: e.total });
        setProgressPct(Math.round((e.loaded / e.total) * 100));
      }
    };
    xhr.onload = () => {
      setUploading(false);
      let data: any = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        // ignore
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.ok) {
        const destLabel = [selectedLib?.name || selectedLibId, data.targetSubPath]
          .filter(Boolean)
          .join(' / ');
        setResultMsg(
          `✓ 已成功上传 ${data.uploadedCount} 个文件到「${destLabel}」${
            data.skippedCount > 0 ? `（跳过 ${data.skippedCount} 个非媒体文件）` : ''
          }`
        );
        setFiles([]);
        setNewFolder('');
        onUploaded({
          libraries: data.libraries,
          totalItems: data.totalItems,
          uploadedCount: data.uploadedCount,
          libraryId: data.libraryId,
          targetSubPath: data.targetSubPath,
        });
      } else {
        setError(data?.error || `上传失败 (${xhr.status})`);
      }
    };
    xhr.onerror = () => {
      setUploading(false);
      setError('网络中断，上传失败');
    };
    xhr.send(form);
  };

  const segments = subPath ? subPath.split('/').filter(Boolean) : [];
  const destPreview = [selectedLib?.name || '', ...segments, newFolder.trim()]
    .filter(Boolean)
    .join(' / ');

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !uploading) onClose();
      }}
    >
      <div
        className="w-full sm:max-w-xl max-h-[90vh] sm:max-h-[86vh] rounded-t-3xl sm:rounded-3xl border flex flex-col overflow-hidden shadow-2xl"
        style={{ background: 'var(--bg-card)', borderColor: 'var(--border-strong)', color: 'var(--text)' }}
      >
        {/* Header */}
        <div
          className="shrink-0 px-5 py-4 border-b flex items-center justify-between"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-2.5">
            <div
              className="w-8 h-8 rounded-xl flex items-center justify-center"
              style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              <Upload className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold">上传图片 / 视频</h2>
              <p className="text-[11px] truncate max-w-[230px] sm:max-w-xs" style={{ color: 'var(--text-dim)' }}>
                目标：{destPreview || '请选择图库'}
              </p>
            </div>
          </div>
          <button
            onClick={() => !uploading && onClose()}
            className="p-2 rounded-full hover:bg-white/10 cursor-pointer disabled:opacity-40"
            disabled={uploading}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* 1. Target Library Chips */}
          <div className="space-y-2">
            <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              1. 选择目标图库（默认放该图库根目录）
            </p>
            <div className="flex flex-wrap gap-1.5">
              {libraries.map((lib) => {
                const active = lib.id === selectedLibId;
                return (
                  <button
                    key={lib.id}
                    type="button"
                    disabled={uploading}
                    onClick={() => {
                      setSelectedLibId(lib.id);
                      setSubPath('');
                      setResultMsg('');
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-all cursor-pointer"
                    style={{
                      borderColor: active ? lib.accent : 'var(--border)',
                      background: active ? `${lib.accent}24` : 'var(--bg-chip)',
                      color: active ? lib.accent : 'var(--text-muted)',
                    }}
                  >
                    <span className="w-2 h-2 rounded-full" style={{ background: lib.accent }} />
                    {lib.name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Optional Subfolder Selection / Creation */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setShowFolderPicker((o) => !o)}
                className="flex items-center gap-1.5 text-xs font-medium cursor-pointer hover:opacity-80"
                style={{ color: 'var(--text-muted)' }}
              >
                <FolderOpen className="w-3.5 h-3.5" />
                {showFolderPicker ? '收起子文件夹选择' : '自选子文件夹 / 新建文件夹（可选）'}
                <ChevronRight
                  className={`w-3.5 h-3.5 transition-transform ${showFolderPicker ? 'rotate-90' : ''}`}
                />
              </button>
              {subPath && (
                <button
                  type="button"
                  onClick={() => setSubPath('')}
                  className="text-[11px] cursor-pointer hover:underline"
                  style={{ color: 'var(--accent)' }}
                >
                  回到根目录
                </button>
              )}
            </div>

            {showFolderPicker && (
              <div
                className="p-3 rounded-2xl border space-y-2.5"
                style={{ background: 'var(--bg-chip)', borderColor: 'var(--border)' }}
              >
                {/* Breadcrumbs */}
                <div className="flex flex-wrap items-center gap-1 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setSubPath('')}
                    className="px-2 py-0.5 rounded hover:bg-white/10 cursor-pointer font-medium"
                  >
                    根目录
                  </button>
                  {segments.map((seg, i) => {
                    const p = segments.slice(0, i + 1).join('/');
                    return (
                      <div key={p} className="flex items-center gap-0.5">
                        <ChevronRight className="w-3 h-3 opacity-40" />
                        <button
                          type="button"
                          onClick={() => setSubPath(p)}
                          className="px-2 py-0.5 rounded hover:bg-white/10 cursor-pointer"
                        >
                          {seg}
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Subfolder list */}
                {foldersLoading ? (
                  <p className="text-[11px] opacity-60 py-1">加载子文件夹…</p>
                ) : folders.length > 0 ? (
                  <div className="max-h-32 overflow-y-auto flex flex-wrap gap-1.5">
                    {folders.map((f) => (
                      <button
                        key={f.path}
                        type="button"
                        onClick={() => setSubPath(f.path)}
                        className="text-[11px] px-2.5 py-1 rounded-lg border hover:bg-white/10 cursor-pointer"
                        style={{ background: 'var(--bg-card)', borderColor: 'var(--border)' }}
                      >
                        📁 {f.name}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px]" style={{ color: 'var(--text-dim)' }}>
                    当前目录下暂无子文件夹，将直接上传到此目录。
                  </p>
                )}

                {/* New subfolder input */}
                <div className="flex items-center gap-2 pt-1">
                  <FolderPlus className="w-3.5 h-3.5 shrink-0 opacity-60" />
                  <input
                    value={newFolder}
                    onChange={(e) => setNewFolder(e.target.value)}
                    placeholder="可选：新建子文件夹名（例如：某次漫展套图）"
                    disabled={uploading}
                    className="flex-1 text-xs px-2.5 py-1.5 rounded-lg border outline-none"
                    style={{ background: 'var(--bg-card)', borderColor: 'var(--border)', color: 'var(--text)' }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* 3. File Picker / Drop Zone (no accept attr so Android keeps original filenames!) */}
          <div className="space-y-2">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                if (e.dataTransfer.files) addFiles(e.dataTransfer.files);
              }}
              onClick={() => !uploading && inputRef.current?.click()}
              className="rounded-2xl border-2 border-dashed p-5 text-center cursor-pointer transition-colors"
              style={{
                borderColor: dragging ? 'var(--accent)' : 'var(--border-strong)',
                background: dragging ? 'var(--accent-soft)' : 'var(--bg-chip)',
              }}
            >
              <input
                ref={inputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) addFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={galleryInputRef}
                type="file"
                multiple
                accept="image/*,video/*"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) addFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <ImagePlus className="w-7 h-7 mx-auto mb-1.5 opacity-70" />
              <p className="text-xs font-medium">
                {files.length > 0 ? '点击继续选择文件（保留原文件名）' : '点击从文件管理器选择（保留原文件名）'}
              </p>
              <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-dim)' }}>
                最多 100 个文件 · 同名自动加后缀不覆盖原图
              </p>
            </div>

            <div className="flex justify-center">
              <button
                type="button"
                disabled={uploading}
                onClick={() => galleryInputRef.current?.click()}
                className="text-[11px] underline underline-offset-2 opacity-70 hover:opacity-100 cursor-pointer disabled:opacity-40"
                style={{ color: 'var(--text-muted)' }}
              >
                或从系统相册勾选（部分安卓相册会把文件名改成数字）
              </button>
            </div>
          </div>

          {/* Selected files preview */}
          {files.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span style={{ color: 'var(--text-muted)' }}>
                  已选 {files.length} 个文件（{formatBytes(totalSize)}）
                </span>
                {!uploading && (
                  <button
                    type="button"
                    onClick={() => setFiles([])}
                    className="text-[11px] text-rose-400 hover:underline cursor-pointer"
                  >
                    清空
                  </button>
                )}
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-44 overflow-y-auto pr-1">
                {previews.map((p, idx) => (
                  <div
                    key={`${p.file.name}-${idx}`}
                    title={p.file.name}
                    className="relative aspect-square rounded-lg overflow-hidden border bg-black/30"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    {p.url ? (
                      <img src={p.url} alt={p.file.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center p-1 text-[9px] text-center opacity-75">
                        {p.file.name}
                      </div>
                    )}
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 px-1 py-0.5 bg-black/65 text-[8px] text-white/95 truncate">
                      {p.file.name}
                    </div>
                    {!uploading && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeFile(idx);
                        }}
                        className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                        aria-label="移除"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {files.length > previews.length && (
                <p className="text-[10px]" style={{ color: 'var(--text-dim)' }}>
                  还有 {files.length - previews.length} 个文件未展开缩略图预览，上传时会全部提交。
                </p>
              )}
            </div>
          )}

          {/* Upload progress bar */}
          {uploading && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs tabular-nums">
                <span style={{ color: 'var(--accent)' }}>正在上传并索引… {progressPct}%</span>
                <span style={{ color: 'var(--text-dim)' }}>
                  {formatBytes(progressBytes.loaded)} / {formatBytes(progressBytes.total)}
                </span>
              </div>
              <div className="h-2 w-full rounded-full overflow-hidden bg-white/10">
                <div
                  className="h-full bg-amber-500 transition-all duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {error && <p className="text-xs text-rose-400">{error}</p>}
          {resultMsg && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{resultMsg}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="shrink-0 px-5 py-3.5 border-t flex items-center justify-end gap-2.5 safe-pb"
          style={{ borderColor: 'var(--border)' }}
        >
          <button
            type="button"
            disabled={uploading}
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-medium hover:bg-white/10 cursor-pointer disabled:opacity-40"
            style={{ color: 'var(--text-muted)' }}
          >
            {resultMsg ? '完成' : '取消'}
          </button>
          <button
            type="button"
            disabled={uploading || files.length === 0}
            onClick={handleUpload}
            className="px-5 py-2 rounded-xl text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-black transition-colors cursor-pointer disabled:opacity-50"
          >
            {uploading ? `上传中 ${progressPct}%` : `开始上传（${files.length}）`}
          </button>
        </div>
      </div>
    </div>
  );
}
