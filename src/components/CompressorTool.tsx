import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowRight,
  CheckCircle2,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  Minimize2,
  Trash2,
} from 'lucide-react';
import type {
  CompressionPreset,
  ImageOutputFormat,
  PdfCompressionMode,
  ToolWorkspaceProps,
} from '../types';
import {
  computeSavingsPercent,
  createUid,
  downloadAsZip,
  downloadBlob,
  formatBytes,
  replaceExtension,
} from '../utils/format';
import { compressImageFile } from '../utils/imageProcessing';
import {
  compressPdfLossless,
  compressPdfSmart,
  renderPdfInfoAndThumbnail,
} from '../utils/pdf';
import { DropZone } from './DropZone';
import { ToolLayout } from './ToolLayout';

interface CompressItem {
  id: string;
  file: File;
  kind: 'image' | 'pdf';
  origPreviewUrl: string | null;
  pageCount?: number;
  status: 'pending' | 'processing' | 'done' | 'error';
  progressText?: string;
  compressedBlob: Blob | null;
  compressedName: string;
  compressedPreviewUrl: string | null;
  errorMsg?: string;
}

const PRESET_VALUES: Record<
  Exclude<CompressionPreset, 'custom'>,
  { imgQuality: number; maxDim: number; pdfDpi: number; pdfQuality: number }
> = {
  balanced: { imgQuality: 0.78, maxDim: 1920, pdfDpi: 130, pdfQuality: 0.72 },
  max: { imgQuality: 0.55, maxDim: 1280, pdfDpi: 96, pdfQuality: 0.55 },
  high: { imgQuality: 0.9, maxDim: 0, pdfDpi: 180, pdfQuality: 0.85 },
};

export const CompressorTool: React.FC<ToolWorkspaceProps> = ({
  initialFiles,
  onConsumeInitialFiles,
  onBackHome,
  onOpenCommandPalette,
  onNotify,
}) => {
  const [items, setItems] = useState<CompressItem[]>([]);
  const [preset, setPreset] = useState<CompressionPreset>('balanced');
  const [imgQuality, setImgQuality] = useState(PRESET_VALUES.balanced.imgQuality);
  const [maxDimension, setMaxDimension] = useState(PRESET_VALUES.balanced.maxDim);
  const [outputFormat, setOutputFormat] = useState<ImageOutputFormat>('original');
  const [pdfMode, setPdfMode] = useState<PdfCompressionMode>('smart');
  const [pdfDpi, setPdfDpi] = useState(PRESET_VALUES.balanced.pdfDpi);
  const [pdfQuality, setPdfQuality] = useState(PRESET_VALUES.balanced.pdfQuality);

  const [isRunning, setIsRunning] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [inspectId, setInspectId] = useState<string | null>(null);

  const urlsRef = useRef<Set<string>>(new Set());
  const consumedFilesRef = useRef<File[] | null>(null);

  useEffect(() => {
    const urls = urlsRef.current;
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
    };
  }, []);

  const addFiles = async (files: File[], notifyLoaded = false) => {
    setErrorBanner(null);
    const added: CompressItem[] = [];
    const skipped: string[] = [];

    for (const file of files) {
      const isPdf =
        file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      const isImage =
        file.type.startsWith('image/') ||
        /\.(png|jpe?g|webp|bmp|gif|avif)$/i.test(file.name);

      if (!isPdf && !isImage) {
        skipped.push(file.name);
        continue;
      }

      if (isImage) {
        const previewUrl = URL.createObjectURL(file);
        urlsRef.current.add(previewUrl);
        added.push({
          id: createUid(),
          file,
          kind: 'image',
          origPreviewUrl: previewUrl,
          status: 'pending',
          compressedBlob: null,
          compressedName: file.name,
          compressedPreviewUrl: null,
        });
      } else {
        let thumb: string | null = null;
        let pageCount: number | undefined;
        try {
          const info = await renderPdfInfoAndThumbnail(file);
          thumb = info.thumbnailUrl;
          pageCount = info.pageCount;
        } catch {
          // Thumbnail optional if PDF is unusual
        }
        added.push({
          id: createUid(),
          file,
          kind: 'pdf',
          origPreviewUrl: thumb,
          pageCount,
          status: 'pending',
          compressedBlob: null,
          compressedName: replaceExtension(file.name, '-compressed.pdf'),
          compressedPreviewUrl: null,
        });
      }
    }

    if (skipped.length > 0) {
      const msg = `Skipped unsupported file(s): ${skipped.join(', ')}. Drop images or PDF files.`;
      setErrorBanner(msg);
      onNotify(msg, 'error');
    }

    if (added.length > 0) {
      setItems((prev) => [...prev, ...added]);
      setInspectId((prev) => prev ?? added[0].id);
      if (notifyLoaded) {
        onNotify(
          `Queued ${added.length} file${added.length === 1 ? '' : 's'} for compression.`,
          'info',
        );
      }
    }
  };

  useEffect(() => {
    if (!initialFiles || initialFiles.length === 0) return;
    if (consumedFilesRef.current === initialFiles) return;
    consumedFilesRef.current = initialFiles;
    onConsumeInitialFiles?.();
    void addFiles(initialFiles, true);
  }, [initialFiles, onConsumeInitialFiles]);

  const selectPreset = (next: Exclude<CompressionPreset, 'custom'>) => {
    setPreset(next);
    const vals = PRESET_VALUES[next];
    setImgQuality(vals.imgQuality);
    setMaxDimension(vals.maxDim);
    setPdfDpi(vals.pdfDpi);
    setPdfQuality(vals.pdfQuality);
  };

  const compressSingleItem = async (
    item: CompressItem,
    notifyIndividual = false,
  ): Promise<'done' | 'error'> => {
    setItems((prev) =>
      prev.map((q) =>
        q.id === item.id
          ? { ...q, status: 'processing', progressText: 'Starting...', errorMsg: undefined }
          : q,
      ),
    );

    try {
      if (item.kind === 'image') {
        const res = await compressImageFile(item.file, {
          quality: imgQuality,
          maxDimension,
          outputFormat,
        });
        urlsRef.current.add(res.previewUrl);

        const extMap: Record<string, string> = {
          'image/jpeg': '.jpg',
          'image/webp': '.webp',
          'image/png': '.png',
        };
        const outName = replaceExtension(
          item.file.name,
          `-min${extMap[res.mimeType] || '.jpg'}`,
        );

        setItems((prev) =>
          prev.map((q) => {
            if (q.id !== item.id) return q;
            if (q.compressedPreviewUrl) {
              URL.revokeObjectURL(q.compressedPreviewUrl);
              urlsRef.current.delete(q.compressedPreviewUrl);
            }
            return {
              ...q,
              status: 'done',
              progressText: undefined,
              compressedBlob: res.blob,
              compressedName: outName,
              compressedPreviewUrl: res.previewUrl,
            };
          }),
        );
        if (notifyIndividual) {
          onNotify(
            `Compressed ${item.file.name} (${formatBytes(item.file.size)} → ${formatBytes(res.blob.size)})`,
            'success',
          );
        }
        return 'done';
      } else {
        const result =
          pdfMode === 'lossless'
            ? await compressPdfLossless(item.file)
            : await compressPdfSmart(item.file, {
                dpi: pdfDpi,
                quality: pdfQuality,
                onProgress: (p, t) => {
                  setItems((prev) =>
                    prev.map((q) =>
                      q.id === item.id
                        ? { ...q, progressText: `Page ${p}/${t}` }
                        : q,
                    ),
                  );
                },
              });

        const blob = new Blob([result.bytes], { type: 'application/pdf' });
        const compressedFile = new File([blob], item.compressedName, {
          type: 'application/pdf',
        });
        let compThumb: string | null = null;
        try {
          const info = await renderPdfInfoAndThumbnail(compressedFile);
          compThumb = info.thumbnailUrl;
        } catch {
          compThumb = item.origPreviewUrl;
        }

        setItems((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: 'done',
                  progressText: undefined,
                  compressedBlob: blob,
                  compressedPreviewUrl: compThumb,
                }
              : q,
          ),
        );
        if (notifyIndividual) {
          onNotify(
            `Compressed ${item.file.name} (${formatBytes(item.file.size)} → ${formatBytes(blob.size)})`,
            'success',
          );
        }
        return 'done';
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Compression failed';
      setItems((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? {
                ...q,
                status: 'error',
                progressText: undefined,
                errorMsg: msg,
              }
            : q,
        ),
      );
      if (notifyIndividual) {
        onNotify(`${item.file.name}: ${msg}`, 'error');
      }
      return 'error';
    }
  };

  const handleCompressAll = async () => {
    if (items.length === 0) return;
    setIsRunning(true);
    let succeeded = 0;
    let failed = 0;
    try {
      for (const item of items) {
        const status = await compressSingleItem(item);
        if (status === 'done') succeeded += 1;
        else failed += 1;
      }
      if (failed === 0) {
        onNotify(
          `Compressed ${succeeded} file${succeeded === 1 ? '' : 's'} successfully.`,
          'success',
        );
      } else if (succeeded === 0) {
        onNotify('Compression failed for all queued files.', 'error');
      } else {
        onNotify(`Compressed ${succeeded} file(s); ${failed} failed.`, 'info');
      }
    } finally {
      setIsRunning(false);
    }
  };

  const removeItem = (id: string) => {
    setItems((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) {
        if (target.origPreviewUrl?.startsWith('blob:')) {
          URL.revokeObjectURL(target.origPreviewUrl);
          urlsRef.current.delete(target.origPreviewUrl);
        }
        if (target.compressedPreviewUrl?.startsWith('blob:')) {
          URL.revokeObjectURL(target.compressedPreviewUrl);
          urlsRef.current.delete(target.compressedPreviewUrl);
        }
      }
      const next = prev.filter((i) => i.id !== id);
      if (inspectId === id) setInspectId(next[0]?.id ?? null);
      return next;
    });
  };

  const clearAll = () => {
    items.forEach((i) => {
      if (i.origPreviewUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(i.origPreviewUrl);
        urlsRef.current.delete(i.origPreviewUrl);
      }
      if (i.compressedPreviewUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(i.compressedPreviewUrl);
        urlsRef.current.delete(i.compressedPreviewUrl);
      }
    });
    setItems([]);
    setInspectId(null);
  };

  const doneItems = items.filter((i) => i.status === 'done' && i.compressedBlob);
  const totalOrigBytes = doneItems.reduce((acc, i) => acc + i.file.size, 0);
  const totalCompBytes = doneItems.reduce(
    (acc, i) => acc + (i.compressedBlob?.size ?? 0),
    0,
  );
  const totalSavingsPct = computeSavingsPercent(totalOrigBytes, totalCompBytes);

  const hasImages = items.some((i) => i.kind === 'image');
  const hasPdfs = items.some((i) => i.kind === 'pdf');
  const inspectedItem = items.find((i) => i.id === inspectId) ?? items[0] ?? null;

  const presetLabel =
    preset === 'max'
      ? 'Max Space'
      : preset === 'high'
        ? 'High Quality'
        : preset === 'custom'
          ? 'Custom'
          : 'Balanced';

  const inspectorContent = (
    <>
      {/* Presets */}
      <div className="space-y-1.5">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
          Preset
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'balanced', label: 'Balanced' },
              { id: 'max', label: 'Max Space' },
              { id: 'high', label: 'High Quality' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => selectPreset(p.id)}
              className={[
                'rounded-xl py-2 text-xs font-semibold border transition-colors cursor-pointer',
                preset === p.id
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800',
              ].join(' ')}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Image Options */}
      {(hasImages || !hasPdfs) && (
        <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80 space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <ImageIcon className="w-3.5 h-3.5 text-blue-500" />
            Image Options
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">Quality</span>
              <span className="font-semibold">{Math.round(imgQuality * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.2}
              max={1}
              step={0.02}
              value={imgQuality}
              onChange={(e) => {
                setPreset('custom');
                setImgQuality(Number(e.target.value));
              }}
              className="w-full accent-blue-600"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Max Width / Height
            </span>
            <select
              value={maxDimension}
              onChange={(e) => {
                setPreset('custom');
                setMaxDimension(Number(e.target.value));
              }}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium"
            >
              <option value={0}>Keep original dimensions</option>
              <option value={2560}>2560 px</option>
              <option value={1920}>1920 px (Full HD)</option>
              <option value={1280}>1280 px (Web)</option>
              <option value={800}>800 px (Compact)</option>
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Output Format
            </span>
            <select
              value={outputFormat}
              onChange={(e) => setOutputFormat(e.target.value as ImageOutputFormat)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium"
            >
              <option value="original">Keep original format</option>
              <option value="image/jpeg">JPEG (best for photos)</option>
              <option value="image/webp">WebP (modern smallest)</option>
              <option value="image/png">PNG (lossless)</option>
            </select>
          </label>
        </div>
      )}

      {/* PDF Options */}
      {(hasPdfs || !hasImages) && (
        <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80 space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <FileText className="w-3.5 h-3.5 text-blue-500" />
            PDF Options
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setPdfMode('smart')}
              className={[
                'rounded-xl p-2 text-left border transition-colors cursor-pointer',
                pdfMode === 'smart'
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800',
              ].join(' ')}
            >
              <p className="text-xs font-semibold">Smart Recompress</p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                Max size savings (rasterizes pages)
              </p>
            </button>

            <button
              type="button"
              onClick={() => setPdfMode('lossless')}
              className={[
                'rounded-xl p-2 text-left border transition-colors cursor-pointer',
                pdfMode === 'lossless'
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800',
              ].join(' ')}
            >
              <p className="text-xs font-semibold">Lossless Optimize</p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                Keeps selectable text & vectors
              </p>
            </button>
          </div>

          {pdfMode === 'smart' && (
            <>
              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400">
                    Render Resolution
                  </span>
                  <span className="font-semibold">{pdfDpi} DPI</span>
                </div>
                <input
                  type="range"
                  min={72}
                  max={220}
                  step={6}
                  value={pdfDpi}
                  onChange={(e) => {
                    setPreset('custom');
                    setPdfDpi(Number(e.target.value));
                  }}
                  className="w-full accent-blue-600"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400">
                    Page Image Quality
                  </span>
                  <span className="font-semibold">
                    {Math.round(pdfQuality * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.25}
                  max={0.95}
                  step={0.05}
                  value={pdfQuality}
                  onChange={(e) => {
                    setPreset('custom');
                    setPdfQuality(Number(e.target.value));
                  }}
                  className="w-full accent-blue-600"
                />
              </label>
            </>
          )}
        </div>
      )}
    </>
  );

  const handleDownloadAllZip = async () => {
    if (doneItems.length < 2) return;
    try {
      await downloadAsZip(
        doneItems.map((d) => ({
          name: d.compressedName,
          blob: d.compressedBlob!,
        })),
        'localdoc-compressed.zip',
      );
      onNotify(`Downloaded ${doneItems.length} compressed files as ZIP`, 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to package ZIP archive.',
        'error',
      );
    }
  };

  const inspectorFooter = (
    <div className="space-y-2">
      <button
        type="button"
        disabled={items.length === 0 || isRunning}
        onClick={handleCompressAll}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {isRunning ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            Compressing...
          </>
        ) : (
          <>
            <Minimize2 className="w-4 h-4" />
            Compress All ({items.length})
          </>
        )}
      </button>

      <button
        type="button"
        disabled={isRunning || doneItems.length < 2}
        onClick={() => void handleDownloadAllZip()}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
      >
        <Archive className="w-4 h-4" />
        Download All as ZIP{doneItems.length > 1 ? ` (${doneItems.length})` : ''}
      </button>
    </div>
  );

  return (
    <ToolLayout
      toolId="compress"
      onBackHome={onBackHome}
      onOpenCommandPalette={onOpenCommandPalette}
      inspectorTitle="Compression Settings"
      inspectorSummary={
        items.length > 0
          ? `${presetLabel} • ${items.length} file${items.length === 1 ? '' : 's'}`
          : presetLabel
      }
      inspector={inspectorContent}
      inspectorFooter={inspectorFooter}
    >
      <div className="space-y-5">
        <DropZone
          accept="image/png,image/jpeg,image/webp,image/bmp,image/gif,application/pdf,.pdf"
          multiple
          compact={items.length > 0}
          onFiles={(files) => void addFiles(files)}
          title={
            items.length > 0
              ? 'Drop more images or PDFs to compress'
              : 'Drop images or PDFs here to shrink file size'
          }
          subtitle="Compress PNG, JPEG, WebP images and PDF files locally with quality presets and before/after previews."
        />

        {errorBanner && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs font-medium text-amber-800 dark:text-amber-200">
            {errorBanner}
          </div>
        )}

        {doneItems.length > 0 && (
          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-100">
                  {totalSavingsPct > 0
                    ? `Saved ${formatBytes(totalOrigBytes - totalCompBytes)} (${totalSavingsPct}% smaller)`
                    : 'Compression complete'}
                </p>
                <p className="text-xs text-emerald-700 dark:text-emerald-300">
                  {formatBytes(totalOrigBytes)} → {formatBytes(totalCompBytes)} (
                  {totalSavingsPct > 0 ? `-${totalSavingsPct}%` : '0%'}) across{' '}
                  {doneItems.length} file{doneItems.length === 1 ? '' : 's'}
                </p>
              </div>
            </div>
          </div>
        )}

        {items.length > 0 && (
          <div className="space-y-5">
            <div className="rounded-2xl ld-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Files ({items.length})</h3>
                <button
                  type="button"
                  onClick={clearAll}
                  className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                >
                  Clear all
                </button>
              </div>

              <div className="space-y-2.5">
                {items.map((item) => {
                  const savedPct = item.compressedBlob
                    ? computeSavingsPercent(item.file.size, item.compressedBlob.size)
                    : null;
                  const isSelected = inspectedItem?.id === item.id;

                  return (
                    <div
                      key={item.id}
                      onClick={() => setInspectId(item.id)}
                      className={[
                        'flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 rounded-xl border p-3 transition-all cursor-pointer',
                        isSelected
                          ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/25'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40',
                      ].join(' ')}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-12 h-12 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 overflow-hidden shrink-0 flex items-center justify-center">
                          {item.origPreviewUrl ? (
                            <img
                              src={item.origPreviewUrl}
                              alt=""
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <FileText className="w-5 h-5 text-slate-400" />
                          )}
                        </div>

                        <div className="min-w-0">
                          <p className="text-sm font-semibold truncate">{item.file.name}</p>
                          <div className="flex flex-wrap items-center gap-2 mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            <span className="uppercase font-medium">
                              {item.kind}
                              {item.pageCount ? ` • ${item.pageCount}p` : ''}
                            </span>
                            <span>{formatBytes(item.file.size)}</span>
                            {item.compressedBlob && (
                              <>
                                <ArrowRight className="w-3 h-3" />
                                <span className="font-semibold text-slate-800 dark:text-slate-100">
                                  {formatBytes(item.compressedBlob.size)}
                                </span>
                                <span
                                  className={[
                                    'rounded-md px-1.5 py-0.5 text-[11px] font-semibold',
                                    (savedPct ?? 0) > 0
                                      ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300'
                                      : 'bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300',
                                  ].join(' ')}
                                >
                                  {(savedPct ?? 0) > 0
                                    ? `-${savedPct}%`
                                    : `${Math.abs(savedPct ?? 0)}% larger (already optimal)`}
                                </span>
                              </>
                            )}
                            {item.status === 'processing' && (
                              <span className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-medium">
                                <Loader2 className="w-3 h-3 animate-spin" />
                                {item.progressText || 'Working...'}
                              </span>
                            )}
                            {item.errorMsg && (
                              <span className="text-rose-600 dark:text-rose-400">
                                {item.errorMsg}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-1.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {item.compressedBlob ? (
                          <button
                            type="button"
                            onClick={() =>
                              downloadBlob(item.compressedBlob!, item.compressedName)
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Save
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isRunning || item.status === 'processing'}
                            onClick={() => void compressSingleItem(item, true)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-40"
                          >
                            Compress
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removeItem(item.id)}
                          title="Remove"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Before / After Visual Comparison Card */}
            {inspectedItem && inspectedItem.compressedBlob && (
              <div className="rounded-2xl ld-surface p-4 space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Visual Comparison — {inspectedItem.file.name}
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-2">
                    <div className="flex justify-between text-xs font-medium">
                      <span>Original</span>
                      <span>{formatBytes(inspectedItem.file.size)}</span>
                    </div>
                    <div className="h-52 rounded-lg bg-white dark:bg-slate-900 flex items-center justify-center overflow-hidden">
                      {inspectedItem.origPreviewUrl ? (
                        <img
                          src={inspectedItem.origPreviewUrl}
                          alt="Original preview"
                          className="max-h-full max-w-full object-contain"
                        />
                      ) : (
                        <FileText className="w-10 h-10 text-slate-300" />
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20 p-3 space-y-2">
                    <div className="flex justify-between text-xs font-medium">
                      <span>Compressed</span>
                      <span className="text-blue-700 dark:text-blue-300 font-semibold">
                        {formatBytes(inspectedItem.compressedBlob.size)}
                      </span>
                    </div>
                    <div className="h-52 rounded-lg bg-white dark:bg-slate-900 flex items-center justify-center overflow-hidden">
                      {inspectedItem.compressedPreviewUrl ? (
                        <img
                          src={inspectedItem.compressedPreviewUrl}
                          alt="Compressed preview"
                          className="max-h-full max-w-full object-contain"
                        />
                      ) : (
                        <FileText className="w-10 h-10 text-blue-300" />
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </ToolLayout>
  );
};
