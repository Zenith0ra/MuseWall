import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronRight,
  FolderOpen,
  FolderPlus,
  ImagePlus,
  Loader2,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { fetchLibraryFolders, formatBytes, triggerRescan } from '../api';
import type { FolderCard, LibraryInfo } from '../types';

type ItemStatus = 'pending' | 'uploading' | 'done' | 'error';

interface QueueItem {
  uid: string;
  file: File;
  status: ItemStatus;
  loaded: number;
  errorMsg?: string;
}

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

const CONCURRENCY = 2;
const MAX_RETRIES = 2;

function uploadSingleFile(
  file: File,
  libraryId: string,
  subPath: string,
  newFolder: string,
  onProgress: (loaded: number) => void
): Promise<{ savedFile: string; targetSubPath: string }> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('libraryId', libraryId);
    if (subPath) form.append('subPath', subPath);
    if (newFolder) form.append('newFolder', newFolder);
    form.append('skipRescan', '1');
    form.append('fileNames', JSON.stringify([file.name]));
    form.append('files', file, file.name);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload');
    xhr.timeout = 120000; // 2 min per individual file
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded);
    };
    xhr.onload = () => {
      let data: any = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        // ignore
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.ok) {
        resolve({
          savedFile: data.savedFiles?.[0] || file.name,
          targetSubPath: data.targetSubPath || '',
        });
      } else {
        const err = new Error(data?.error || `上传失败 (${xhr.status})`) as Error & { retryable?: boolean };
        err.retryable = xhr.status === 0 || xhr.status >= 500 || xhr.status === 408;
        reject(err);
      }
    };
    xhr.onerror = () => {
      const err = new Error('网络波动') as Error & { retryable?: boolean };
      err.retryable = true;
      reject(err);
    };
    xhr.ontimeout = () => {
      const err = new Error('单文件超时') as Error & { retryable?: boolean };
      err.retryable = true;
      reject(err);
    };
    xhr.send(form);
  });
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

  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const [resultMsg, setResultMsg] = useState('');

  const inputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const uidSeqRef = useRef(0);

  const selectedLib = useMemo(
    () => libraries.find((l) => l.id === selectedLibId) || null,
    [libraries, selectedLibId]
  );

  // Manage preview ObjectURLs incrementally so adding/removing one file never flickers others
  const previewCacheRef = useRef<Map<string, string>>(new Map());
  const previews = useMemo(() => {
    const cache = previewCacheRef.current;
    const activeIds = new Set(queue.slice(0, 30).map((q) => q.uid));
    for (const [uid, url] of cache) {
      if (!activeIds.has(uid)) {
        URL.revokeObjectURL(url);
        cache.delete(uid);
      }
    }
    queue.slice(0, 30).forEach((q) => {
      const isImg =
        q.file.type.startsWith('image/') ||
        /\.(jpg|jpeg|png|webp|gif|avif|bmp)$/i.test(q.file.name);
      if (isImg && !cache.has(q.uid)) {
        cache.set(q.uid, URL.createObjectURL(q.file));
      }
    });
    return new Map(cache);
  }, [queue]);

  useEffect(() => {
    const cache = previewCacheRef.current;
    return () => {
      cache.forEach((url) => URL.revokeObjectURL(url));
      cache.clear();
    };
  }, []);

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

  const stats = useMemo(() => {
    let totalSize = 0;
    let loadedSize = 0;
    let doneCount = 0;
    let errorCount = 0;
    let pendingCount = 0;
    for (const q of queue) {
      totalSize += q.file.size;
      if (q.status === 'done') {
        loadedSize += q.file.size;
        doneCount += 1;
      } else if (q.status === 'uploading') {
        loadedSize += Math.min(q.file.size, q.loaded);
      } else if (q.status === 'error') {
        errorCount += 1;
      } else {
        pendingCount += 1;
      }
    }
    const pct = totalSize > 0 ? Math.min(100, Math.round((loadedSize / totalSize) * 100)) : 0;
    return { totalSize, loadedSize, doneCount, errorCount, pendingCount, pct };
  }, [queue]);

  const addFiles = (incoming: FileList | File[]) => {
    const arr = Array.from(incoming).filter(
      (f) =>
        f.type.startsWith('image/') ||
        f.type.startsWith('video/') ||
        /\.(jpg|jpeg|png|webp|gif|avif|bmp|mp4|webm|mov)$/i.test(f.name)
    );
    if (arr.length === 0) {
      setError('请选择图片或视频文件');
      return;
    }
    setError('');
    setResultMsg('');
    setQueue((prev) => {
      const additions: QueueItem[] = arr.map((file) => ({
        uid: `u-${++uidSeqRef.current}`,
        file,
        status: 'pending',
        loaded: 0,
      }));
      const combined = [...prev, ...additions];
      if (combined.length > 100) {
        setError(`单次队列上限 100 个文件，已自动截断多余的 ${combined.length - 100} 个`);
        return combined.slice(0, 100);
      }
      return combined;
    });
  };

  const removeItem = (uid: string) => {
    setQueue((prev) => prev.filter((q) => q.uid !== uid));
  };

  const runQueue = async (onlyErrors = false) => {
    if (!selectedLibId) {
      setError('请先选择目标图库');
      return;
    }
    const targets = queue.filter((q) => (onlyErrors ? q.status === 'error' : q.status !== 'done'));
    if (targets.length === 0) return;

    setUploading(true);
    setError('');
    setResultMsg('');

    const targetFolder = newFolder.trim();
    const targetIds = new Set(targets.map((t) => t.uid));

    setQueue((prev) =>
      prev.map((q) => (targetIds.has(q.uid) ? { ...q, status: 'pending', loaded: 0, errorMsg: undefined } : q))
    );

    let cursor = 0;
    let succeeded = 0;
    let failed = 0;
    let finalSubPath = subPath;

    const worker = async () => {
      while (true) {
        const idx = cursor;
        cursor += 1;
        if (idx >= targets.length) break;
        const item = targets[idx];

        setQueue((prev) =>
          prev.map((q) => (q.uid === item.uid ? { ...q, status: 'uploading', loaded: 0 } : q))
        );

        let uploaded = false;
        let lastErrMsg = '上传失败';

        for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
          try {
            const res = await uploadSingleFile(
              item.file,
              selectedLibId,
              subPath,
              targetFolder,
              (loaded) => {
                setQueue((prev) =>
                  prev.map((q) => (q.uid === item.uid ? { ...q, loaded } : q))
                );
              }
            );
            finalSubPath = res.targetSubPath || finalSubPath;
            uploaded = true;
            break;
          } catch (err) {
            const e = err as Error & { retryable?: boolean };
            lastErrMsg = e.message || '网络中断';
            if (!e.retryable || attempt === MAX_RETRIES) break;
            await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
          }
        }

        if (uploaded) {
          succeeded += 1;
          setQueue((prev) =>
            prev.map((q) =>
              q.uid === item.uid ? { ...q, status: 'done', loaded: q.file.size, errorMsg: undefined } : q
            )
          );
        } else {
          failed += 1;
          setQueue((prev) =>
            prev.map((q) =>
              q.uid === item.uid ? { ...q, status: 'error', loaded: 0, errorMsg: lastErrMsg } : q
            )
          );
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targets.length) }, () => worker()));

    if (succeeded > 0) {
      setScanning(true);
      try {
        const rescan = await triggerRescan();
        onUploaded({
          libraries: rescan.libraries,
          totalItems: rescan.totalItems,
          uploadedCount: succeeded,
          libraryId: selectedLibId,
          targetSubPath: finalSubPath,
        });
      } catch {
        // watcher will still catch it
      } finally {
        setScanning(false);
      }
    }

    setUploading(false);
    const destLabel = [selectedLib?.name || selectedLibId, finalSubPath].filter(Boolean).join(' / ');
    if (failed === 0) {
      setResultMsg(`✓ 全部 ${succeeded} 个文件已上传到「${destLabel}」`);
    } else if (succeeded > 0) {
      setError(`已成功 ${succeeded} 个，失败 ${failed} 个。点击下方「重试失败项」可继续传完剩余文件。`);
    } else {
      setError(`上传失败（${failed} 个），请检查网络后点击重试。`);
    }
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
                  disabled={uploading}
                  onClick={() => setSubPath('')}
                  className="text-[11px] cursor-pointer hover:underline disabled:opacity-50"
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
                <div className="flex flex-wrap items-center gap-1 text-[11px]">
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => setSubPath('')}
                    className="px-2 py-0.5 rounded hover:bg-white/10 cursor-pointer font-medium disabled:opacity-50"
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
                          disabled={uploading}
                          onClick={() => setSubPath(p)}
                          className="px-2 py-0.5 rounded hover:bg-white/10 cursor-pointer disabled:opacity-50"
                        >
                          {seg}
                        </button>
                      </div>
                    );
                  })}
                </div>

                {foldersLoading ? (
                  <p className="text-[11px] opacity-60 py-1">加载子文件夹…</p>
                ) : folders.length > 0 ? (
                  <div className="max-h-32 overflow-y-auto flex flex-wrap gap-1.5">
                    {folders.map((f) => (
                      <button
                        key={f.path}
                        type="button"
                        disabled={uploading}
                        onClick={() => setSubPath(f.path)}
                        className="text-[11px] px-2.5 py-1 rounded-lg border hover:bg-white/10 cursor-pointer disabled:opacity-50"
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
                {queue.length > 0 ? '点击继续添加文件（保留原文件名）' : '点击从文件管理器选择（保留原文件名）'}
              </p>
              <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-dim)' }}>
                逐张小包队列上传 · 断线自动重试 · 同名不覆盖原图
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

          {/* Selected files preview with per-file upload status */}
          {queue.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span style={{ color: 'var(--text-muted)' }} className="tabular-nums">
                  {queue.length} 个文件（{formatBytes(stats.totalSize)}）
                  {stats.doneCount > 0 && ` · 已完成 ${stats.doneCount}`}
                  {stats.errorCount > 0 && ` · 失败 ${stats.errorCount}`}
                </span>
                {!uploading && (
                  <button
                    type="button"
                    onClick={() => {
                      setQueue([]);
                      setResultMsg('');
                      setError('');
                    }}
                    className="text-[11px] text-rose-400 hover:underline cursor-pointer"
                  >
                    清空
                  </button>
                )}
              </div>

              <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-48 overflow-y-auto pr-1">
                {queue.slice(0, 30).map((q) => {
                  const previewUrl = previews.get(q.uid);
                  return (
                    <div
                      key={q.uid}
                      title={q.errorMsg ? `${q.file.name} (${q.errorMsg})` : q.file.name}
                      className="relative aspect-square rounded-lg overflow-hidden border bg-black/30"
                      style={{
                        borderColor:
                          q.status === 'done'
                            ? '#34d399'
                            : q.status === 'error'
                            ? '#fb7185'
                            : 'var(--border)',
                      }}
                    >
                      {previewUrl ? (
                        <img src={previewUrl} alt={q.file.name} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center p-1 text-[9px] text-center opacity-75">
                          {q.file.name}
                        </div>
                      )}

                      {/* Status overlay */}
                      {q.status === 'uploading' && (
                        <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
                          <Loader2 className="w-4 h-4 text-amber-400 animate-spin" />
                        </div>
                      )}
                      {q.status === 'done' && (
                        <div className="absolute top-1 left-1 w-4 h-4 rounded-full bg-emerald-500 text-black flex items-center justify-center">
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        </div>
                      )}
                      {q.status === 'error' && (
                        <div className="absolute inset-0 bg-rose-950/60 flex items-center justify-center">
                          <AlertCircle className="w-5 h-5 text-rose-400" />
                        </div>
                      )}

                      <div className="pointer-events-none absolute inset-x-0 bottom-0 px-1 py-0.5 bg-black/65 text-[8px] text-white/95 truncate">
                        {q.file.name}
                      </div>

                      {!uploading && q.status !== 'uploading' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeItem(q.uid);
                          }}
                          className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                          aria-label="移除"
                        >
                          <Trash2 className="w-2.5 h-2.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              {queue.length > 30 && (
                <p className="text-[10px]" style={{ color: 'var(--text-dim)' }}>
                  还有 {queue.length - 30} 个文件在队列中，上传时会全部提交。
                </p>
              )}
            </div>
          )}

          {/* Upload progress bar */}
          {(uploading || scanning) && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs tabular-nums">
                <span style={{ color: 'var(--accent)' }}>
                  {scanning
                    ? '上传完成，正在更新图库索引…'
                    : `已完成 ${stats.doneCount} / ${queue.length} · ${stats.pct}%`}
                </span>
                <span style={{ color: 'var(--text-dim)' }}>
                  {formatBytes(stats.loadedSize)} / {formatBytes(stats.totalSize)}
                </span>
              </div>
              <div className="h-2 w-full rounded-full overflow-hidden bg-white/10">
                <div
                  className="h-full bg-amber-500 transition-all duration-150"
                  style={{ width: `${scanning ? 100 : stats.pct}%` }}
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
            {resultMsg && stats.errorCount === 0 ? '完成' : '取消'}
          </button>

          {stats.errorCount > 0 && !uploading && (
            <button
              type="button"
              onClick={() => void runQueue(true)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-rose-500 hover:bg-rose-400 text-white transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              重试失败项（{stats.errorCount}）
            </button>
          )}

          {stats.pendingCount > 0 && (
            <button
              type="button"
              disabled={uploading}
              onClick={() => void runQueue(false)}
              className="px-5 py-2 rounded-xl text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-black transition-colors cursor-pointer disabled:opacity-50"
            >
              {uploading ? `上传中 ${stats.pct}%` : `开始上传（${stats.pendingCount}）`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
