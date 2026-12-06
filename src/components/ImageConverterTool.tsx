import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowRight,
  CheckCircle2,
  Download,
  FilePlus2,
  Image as ImageIcon,
  Info,
  Loader2,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { detectFileKind } from '../registry/tools';
import type { ToolWorkspaceProps } from '../types';
import {
  computeSavingsPercent,
  createUid,
  downloadAsZip,
  downloadBlob,
  formatBytes,
} from '../utils/format';
import {
  type ConvertedImageResult,
  convertImageFile,
  decodeImagePreviewUrl,
  detectAvifEncodeSupport,
  getTargetImageFormatMeta,
  isHeicFile,
  isTiffFile,
  TARGET_IMAGE_FORMATS,
  type TargetImageFormatId,
} from '../utils/imageConverter';
import { DropZone } from './DropZone';
import { ToolLayout } from './ToolLayout';

interface ConvertedItemOutput extends ConvertedImageResult {
  formatId: TargetImageFormatId;
  formatLabel: string;
}

interface ImageQueueItem {
  id: string;
  file: File;
  origFormat: string;
  origPreviewUrl: string | null;
  origWidth?: number;
  origHeight?: number;
  previewLoading: boolean;
  status: 'pending' | 'converting' | 'done' | 'error';
  result: ConvertedItemOutput | null;
  errorMsg?: string;
}

const MAX_DIMENSION_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'Original' },
  { value: 2560, label: '2560 px' },
  { value: 1920, label: '1920 px' },
  { value: 1280, label: '1280 px' },
  { value: 800, label: '800 px' },
  { value: 512, label: '512 px' },
];

const BACKGROUND_PRESETS: Array<{ value: string; label: string }> = [
  { value: '#ffffff', label: 'White' },
  { value: '#000000', label: 'Black' },
];

function getOriginalFormatLabel(file: File): string {
  const match = file.name.trim().match(/\.([a-z0-9]+)$/i);
  if (match) {
    const ext = match[1].toUpperCase();
    if (ext === 'JPG') return 'JPEG';
    if (ext === 'TIF') return 'TIFF';
    return ext;
  }
  if (file.type.startsWith('image/')) {
    return file.type.slice('image/'.length).split('+')[0].toUpperCase();
  }
  return 'IMAGE';
}

export const ImageConverterTool: React.FC<ToolWorkspaceProps> = ({
  initialFiles,
  onConsumeInitialFiles,
  onBackHome,
  onSwitchTool,
  onOpenCommandPalette,
  onNotify,
}) => {
  const [items, setItems] = useState<ImageQueueItem[]>([]);
  const [targetFormat, setTargetFormat] = useState<TargetImageFormatId>('webp');
  const [qualityPercent, setQualityPercent] = useState<number>(90);
  const [maxDimension, setMaxDimension] = useState<number>(0);
  const [backgroundColor, setBackgroundColor] = useState<string>('#ffffff');
  const [avifSupported, setAvifSupported] = useState<boolean | null>(null);

  const [isRunning, setIsRunning] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const urlsRef = useRef<Set<string>>(new Set());
  const activeIdsRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);
  const consumedFilesRef = useRef<File[] | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    const urls = urlsRef.current;
    const activeIds = activeIdsRef.current;
    return () => {
      mountedRef.current = false;
      activeIds.clear();
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void detectAvifEncodeSupport().then((supported) => {
      if (cancelled || !mountedRef.current) return;
      setAvifSupported(supported);
      if (!supported) {
        setTargetFormat((prev) => (prev === 'avif' ? 'webp' : prev));
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const revokeUrl = useCallback((url: string | null | undefined) => {
    if (!url || !url.startsWith('blob:')) return;
    URL.revokeObjectURL(url);
    urlsRef.current.delete(url);
  }, []);

  const addFiles = useCallback(
    async (files: File[], notifyLoaded = false) => {
      setErrorBanner(null);
      const validFiles: File[] = [];
      const skipped: string[] = [];

      for (const file of files) {
        if (
          detectFileKind(file) === 'image' ||
          isHeicFile(file) ||
          isTiffFile(file)
        ) {
          validFiles.push(file);
        } else {
          skipped.push(file.name);
        }
      }

      if (skipped.length > 0) {
        const msg = `Skipped unsupported file(s): ${skipped.join(', ')}. Drop image files only.`;
        setErrorBanner(msg);
        onNotify(msg, 'error');
      }

      if (validFiles.length === 0) return;

      const queued: ImageQueueItem[] = validFiles.map((file) => {
        const id = createUid();
        activeIdsRef.current.add(id);
        return {
          id,
          file,
          origFormat: getOriginalFormatLabel(file),
          origPreviewUrl: null,
          previewLoading: true,
          status: 'pending',
          result: null,
        };
      });

      setItems((prev) => [...prev, ...queued]);

      if (notifyLoaded) {
        onNotify(
          `Queued ${queued.length} image${queued.length === 1 ? '' : 's'} for conversion.`,
          'info',
        );
      }

      // Decode thumbnails asynchronously so HEIC/TIFF decode doesn't block queueing
      for (const queuedItem of queued) {
        void decodeImagePreviewUrl(queuedItem.file)
          .then((decoded) => {
            if (!mountedRef.current || !activeIdsRef.current.has(queuedItem.id)) {
              URL.revokeObjectURL(decoded.url);
              return;
            }
            urlsRef.current.add(decoded.url);
            setItems((prev) =>
              prev.map((it) =>
                it.id === queuedItem.id
                  ? {
                      ...it,
                      origPreviewUrl: decoded.url,
                      origWidth: decoded.width,
                      origHeight: decoded.height,
                      previewLoading: false,
                    }
                  : it,
              ),
            );
          })
          .catch(() => {
            if (!mountedRef.current || !activeIdsRef.current.has(queuedItem.id)) {
              return;
            }
            setItems((prev) =>
              prev.map((it) =>
                it.id === queuedItem.id
                  ? { ...it, previewLoading: false }
                  : it,
              ),
            );
          });
      }
    },
    [onNotify],
  );

  useEffect(() => {
    if (!initialFiles || initialFiles.length === 0) return;
    if (consumedFilesRef.current === initialFiles) return;
    consumedFilesRef.current = initialFiles;
    onConsumeInitialFiles?.();
    void addFiles(initialFiles, true);
  }, [initialFiles, onConsumeInitialFiles, addFiles]);

  const selectedMeta = useMemo(
    () => getTargetImageFormatMeta(targetFormat),
    [targetFormat],
  );

  const convertSingleItem = async (
    item: ImageQueueItem,
    autoDownload = false,
    notifyIndividual = false,
  ): Promise<'done' | 'error'> => {
    if (!mountedRef.current || !activeIdsRef.current.has(item.id)) {
      return 'error';
    }

    setItems((prev) =>
      prev.map((q) =>
        q.id === item.id
          ? { ...q, status: 'converting', errorMsg: undefined }
          : q,
      ),
    );

    try {
      const res = await convertImageFile(item.file, {
        targetFormat,
        quality: qualityPercent / 100,
        maxDimension,
        backgroundColor,
      });

      if (!mountedRef.current || !activeIdsRef.current.has(item.id)) {
        URL.revokeObjectURL(res.previewUrl);
        return 'error';
      }

      urlsRef.current.add(res.previewUrl);

      const output: ConvertedItemOutput = {
        ...res,
        formatId: targetFormat,
        formatLabel: selectedMeta.label,
      };

      setItems((prev) =>
        prev.map((q) => {
          if (q.id !== item.id) return q;
          revokeUrl(q.result?.previewUrl);
          return {
            ...q,
            status: 'done',
            result: output,
            errorMsg: undefined,
          };
        }),
      );

      if (autoDownload) {
        downloadBlob(output.blob, output.filename);
      }

      if (notifyIndividual) {
        onNotify(
          `Converted ${item.file.name} to ${selectedMeta.label} (${formatBytes(output.blob.size)}).`,
          'success',
        );
      }

      return 'done';
    } catch (err) {
      if (!mountedRef.current || !activeIdsRef.current.has(item.id)) {
        return 'error';
      }
      const msg = err instanceof Error ? err.message : 'Conversion failed';
      setItems((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? { ...q, status: 'error', errorMsg: msg }
            : q,
        ),
      );
      if (notifyIndividual) {
        onNotify(`${item.file.name}: ${msg}`, 'error');
      }
      return 'error';
    }
  };

  const handleConvertAll = async () => {
    if (items.length === 0 || isRunning) return;
    setIsRunning(true);
    const snapshot = [...items];
    const autoDownloadSingle = snapshot.length === 1;
    let succeeded = 0;
    let failed = 0;

    try {
      for (const item of snapshot) {
        if (!activeIdsRef.current.has(item.id)) continue;
        const outcome = await convertSingleItem(
          item,
          autoDownloadSingle,
          false,
        );
        if (outcome === 'done') succeeded += 1;
        else failed += 1;
      }

      if (failed === 0 && succeeded > 0) {
        onNotify(
          `Converted ${succeeded} image${succeeded === 1 ? '' : 's'} to ${selectedMeta.label}.`,
          'success',
        );
      } else if (succeeded === 0 && failed > 0) {
        onNotify('Conversion failed for all queued images.', 'error');
      } else if (succeeded > 0 && failed > 0) {
        onNotify(
          `Converted ${succeeded} image(s); ${failed} failed.`,
          'info',
        );
      }
    } finally {
      if (mountedRef.current) {
        setIsRunning(false);
      }
    }
  };

  const removeItem = (id: string) => {
    activeIdsRef.current.delete(id);
    setItems((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) {
        revokeUrl(target.origPreviewUrl);
        revokeUrl(target.result?.previewUrl);
      }
      return prev.filter((i) => i.id !== id);
    });
  };

  const clearAll = () => {
    activeIdsRef.current.clear();
    items.forEach((item) => {
      revokeUrl(item.origPreviewUrl);
      revokeUrl(item.result?.previewUrl);
    });
    setItems([]);
    setErrorBanner(null);
  };

  const doneItems = items.filter((i) => i.status === 'done' && i.result);
  const totalOrigBytes = doneItems.reduce((sum, i) => sum + i.file.size, 0);
  const totalConvertedBytes = doneItems.reduce(
    (sum, i) => sum + (i.result?.blob.size ?? 0),
    0,
  );
  const savingsPct = computeSavingsPercent(totalOrigBytes, totalConvertedBytes);

  const handleDownloadAllZip = async () => {
    if (doneItems.length < 2 || isZipping) return;
    setIsZipping(true);
    try {
      await downloadAsZip(
        doneItems.map((item) => ({
          name: item.result!.filename,
          blob: item.result!.blob,
        })),
        'localdoc-converted-images.zip',
      );
      onNotify(
        `Downloaded ${doneItems.length} converted images as ZIP.`,
        'success',
      );
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to create ZIP archive.',
        'error',
      );
    } finally {
      if (mountedRef.current) {
        setIsZipping(false);
      }
    }
  };

  const handleSendToImagesToPdf = () => {
    if (items.length === 0) return;

    const filesToSend: File[] = [];
    let skippedUnsupported = 0;

    for (const item of items) {
      if (item.result) {
        if (item.result.formatId === 'tiff') {
          if (!isHeicFile(item.file) && !isTiffFile(item.file)) {
            filesToSend.push(item.file);
          } else {
            skippedUnsupported += 1;
          }
        } else {
          filesToSend.push(
            new File([item.result.blob], item.result.filename, {
              type: item.result.mimeType,
            }),
          );
        }
      } else if (!isHeicFile(item.file) && !isTiffFile(item.file)) {
        filesToSend.push(item.file);
      } else {
        skippedUnsupported += 1;
      }
    }

    if (filesToSend.length === 0) {
      onNotify(
        'Convert HEIC/TIFF images to PNG, JPEG, or WebP before sending to Images to PDF.',
        'info',
      );
      return;
    }

    if (skippedUnsupported > 0) {
      onNotify(
        `Sent ${filesToSend.length} compatible image(s); skipped ${skippedUnsupported} unconverted HEIC/TIFF file(s).`,
        'info',
      );
    }

    onSwitchTool('images', filesToSend);
  };

  const isCustomColor = !BACKGROUND_PRESETS.some(
    (p) => p.value === backgroundColor.toLowerCase(),
  );

  const inspectorContent = (
    <>
      {/* Target Output Format */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Target Output Format
          </span>
          <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
            {selectedMeta.label}
          </span>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {TARGET_IMAGE_FORMATS.map((fmt) => {
            const isAvifUnavailable =
              fmt.id === 'avif' && avifSupported === false;
            const isSelected = targetFormat === fmt.id;

            return (
              <button
                key={fmt.id}
                type="button"
                disabled={isAvifUnavailable}
                onClick={() => {
                  if (!isAvifUnavailable) setTargetFormat(fmt.id);
                }}
                title={
                  isAvifUnavailable
                    ? 'AVIF encoding is not supported in this browser'
                    : fmt.description
                }
                className={[
                  'relative rounded-xl py-2 px-1 text-xs font-semibold border transition-colors text-center',
                  isAvifUnavailable
                    ? 'border-slate-200/70 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/40 text-slate-400 dark:text-slate-600 cursor-not-allowed'
                    : isSelected
                      ? 'bg-blue-600 border-blue-600 text-white shadow-xs cursor-pointer'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer',
                ].join(' ')}
              >
                <span className="block leading-tight">{fmt.label}</span>
                {isAvifUnavailable && (
                  <span className="block text-[9px] font-medium uppercase tracking-tight text-slate-400 dark:text-slate-500 mt-0.5">
                    N/A
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
          {selectedMeta.description}
        </p>

        {avifSupported === false && (
          <p className="text-[11px] text-amber-600 dark:text-amber-400">
            AVIF encoding is unavailable in this browser; choose WebP or PNG instead.
          </p>
        )}
      </div>

      {/* Quality Slider */}
      {selectedMeta.supportsQuality && (
        <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80 space-y-1.5">
          <label className="block space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-slate-600 dark:text-slate-300">
                Quality
              </span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {qualityPercent}%
              </span>
            </div>
            <input
              type="range"
              min={15}
              max={100}
              step={1}
              value={qualityPercent}
              onChange={(e) => setQualityPercent(Number(e.target.value))}
              className="w-full accent-blue-600"
            />
            <div className="flex justify-between text-[10px] text-slate-400 dark:text-slate-500">
              <span>Smaller file (15%)</span>
              <span>Max fidelity (100%)</span>
            </div>
          </label>
        </div>
      )}

      {/* Max Width / Height */}
      <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80 space-y-1.5">
        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300 block">
            Max Width / Height
          </span>
          <select
            value={maxDimension}
            onChange={(e) => setMaxDimension(Number(e.target.value))}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100"
          >
            {MAX_DIMENSION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        {targetFormat === 'ico' && (
          <p className="rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/70 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-200">
            ICO outputs clamp max edge to 256 px
          </p>
        )}
      </div>

      {/* Background Fill for opaque formats */}
      {!selectedMeta.supportsTransparency && (
        <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Background Fill
            </span>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 uppercase">
              {backgroundColor}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {BACKGROUND_PRESETS.map((preset) => {
              const active = backgroundColor.toLowerCase() === preset.value;
              return (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => setBackgroundColor(preset.value)}
                  className={[
                    'flex items-center justify-center gap-1.5 rounded-xl border py-2 px-2 text-xs font-medium transition-colors cursor-pointer',
                    active
                      ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200',
                  ].join(' ')}
                >
                  <span
                    className="w-3.5 h-3.5 rounded-full border border-slate-300 dark:border-slate-600 shrink-0"
                    style={{ backgroundColor: preset.value }}
                  />
                  <span>{preset.label}</span>
                </button>
              );
            })}

            <label
              className={[
                'flex items-center justify-center gap-1.5 rounded-xl border py-2 px-2 text-xs font-medium transition-colors cursor-pointer',
                isCustomColor
                  ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200',
              ].join(' ')}
            >
              <input
                type="color"
                aria-label="Custom background fill color"
                value={backgroundColor}
                onChange={(e) => setBackgroundColor(e.target.value)}
                className="w-4 h-4 rounded border-0 bg-transparent p-0 cursor-pointer"
              />
              <span>Custom</span>
            </label>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Replaces transparent areas when exporting to {selectedMeta.label}.
          </p>
        </div>
      )}
    </>
  );

  const inspectorFooter = (
    <div className="space-y-2">
      <button
        type="button"
        disabled={items.length === 0 || isRunning}
        onClick={() => void handleConvertAll()}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {isRunning ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            Converting...
          </>
        ) : items.length === 1 ? (
          <>
            <RefreshCw className="w-4 h-4" />
            Convert & Download
          </>
        ) : (
          <>
            <RefreshCw className="w-4 h-4" />
            Convert All ({items.length})
          </>
        )}
      </button>

      {doneItems.length >= 2 && (
        <button
          type="button"
          disabled={isRunning || isZipping}
          onClick={() => void handleDownloadAllZip()}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          {isZipping ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Packaging ZIP...
            </>
          ) : (
            <>
              <Archive className="w-4 h-4" />
              Download All as ZIP ({doneItems.length})
            </>
          )}
        </button>
      )}

      {items.length > 0 && (
        <button
          type="button"
          disabled={isRunning}
          onClick={handleSendToImagesToPdf}
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <FilePlus2 className="w-3.5 h-3.5" />
          Send to Images → PDF
        </button>
      )}
    </div>
  );

  return (
    <ToolLayout
      toolId="image-convert"
      onBackHome={onBackHome}
      onOpenCommandPalette={onOpenCommandPalette}
      inspectorTitle="Conversion Settings"
      inspectorSummary={
        items.length > 0
          ? `${selectedMeta.label} • ${items.length} file${items.length === 1 ? '' : 's'}`
          : selectedMeta.label
      }
      inspector={inspectorContent}
      inspectorFooter={inspectorFooter}
    >
      <div className="space-y-5">
        <DropZone
          accept="image/*,.heic,.heif,.tif,.tiff,.avif,.bmp,.ico,.svg"
          multiple
          compact={items.length > 0}
          onFiles={(files) => void addFiles(files)}
          title={
            items.length > 0
              ? 'Drop more images to batch convert'
              : 'Drop images here to convert formats locally'
          }
          subtitle="Convert iPhone HEIC/HEIF, PNG, JPEG, WebP, GIF, AVIF, BMP, TIFF, ICO & SVG in one batch."
        />

        <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 px-4 py-3 flex items-start gap-2.5 text-xs text-blue-900 dark:text-blue-200">
          <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
          <p>
            Supports batch input from JPEG, PNG, WebP, GIF, HEIC/HEIF (iPhone), AVIF, BMP, TIFF, ICO & SVG — 100% locally in your browser.
          </p>
        </div>

        {errorBanner && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs font-medium text-amber-800 dark:text-amber-200">
            {errorBanner}
          </div>
        )}

        {doneItems.length > 0 && (
          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-100">
                  Converted {doneItems.length} of {items.length} file
                  {items.length === 1 ? '' : 's'}
                </p>
                <p className="text-xs text-emerald-700 dark:text-emerald-300">
                  {formatBytes(totalOrigBytes)} → {formatBytes(totalConvertedBytes)}
                  {savingsPct !== 0 && (
                    <span className="ml-1.5 font-medium">
                      ({savingsPct > 0 ? `-${savingsPct}%` : `+${Math.abs(savingsPct)}%`})
                    </span>
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={clearAll}
              className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer shrink-0"
            >
              Clear all
            </button>
          </div>
        )}

        {items.length > 0 && (
          <div className="rounded-2xl ld-surface p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                Batch Queue ({items.length})
              </h3>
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
                const previewSrc = item.result?.previewUrl ?? item.origPreviewUrl;

                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-white/60 dark:bg-slate-900/40"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-12 h-12 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 overflow-hidden shrink-0 flex items-center justify-center">
                        {previewSrc ? (
                          <img
                            src={previewSrc}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                        ) : item.previewLoading ? (
                          <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
                        ) : (
                          <ImageIcon className="w-5 h-5 text-slate-400" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold truncate text-slate-900 dark:text-slate-100">
                          {item.file.name}
                        </p>

                        <div className="flex flex-wrap items-center gap-1.5 mt-1 text-xs text-slate-500 dark:text-slate-400">
                          <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[11px] font-semibold uppercase text-slate-600 dark:text-slate-300">
                            {item.origFormat}
                          </span>
                          {item.origWidth && item.origHeight && (
                            <span>
                              {item.origWidth}×{item.origHeight}
                            </span>
                          )}
                          <span>{formatBytes(item.file.size)}</span>

                          {item.status === 'done' && item.result && (
                            <>
                              <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 dark:bg-emerald-900/50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                                Done • {item.result.formatLabel} •{' '}
                                {item.result.width}×{item.result.height} •{' '}
                                {formatBytes(item.result.blob.size)}
                              </span>
                            </>
                          )}

                          {item.status === 'converting' && (
                            <span className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-medium">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              Converting...
                            </span>
                          )}

                          {item.status === 'error' && item.errorMsg && (
                            <span className="text-rose-600 dark:text-rose-400 font-medium">
                              {item.errorMsg}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.status === 'done' && item.result ? (
                        <button
                          type="button"
                          onClick={() =>
                            downloadBlob(item.result!.blob, item.result!.filename)
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Save
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isRunning || item.status === 'converting'}
                          onClick={() => void convertSingleItem(item, false, true)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-40"
                        >
                          {item.status === 'error' ? 'Retry' : 'Convert'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => removeItem(item.id)}
                        title="Remove"
                        aria-label={`Remove ${item.file.name}`}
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
        )}
      </div>
    </ToolLayout>
  );
};
