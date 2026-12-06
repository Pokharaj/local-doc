import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Download,
  FileDown,
  GripVertical,
  Loader2,
  Minimize2,
  RotateCw,
  Trash2,
} from 'lucide-react';
import type {
  ImagePageItem,
  MarginPreset,
  OrientationMode,
  PageSizePreset,
  ToolWorkspaceProps,
} from '../types';
import { createUid, downloadBlob, formatBytes, sanitizePdfFilename } from '../utils/format';
import {
  decodeImagePreviewUrl,
  IMAGE_INPUT_ACCEPT_ATTR,
  isHeicFile,
  isSupportedImageInputFile,
  isTiffFile,
} from '../utils/imageConverter';
import { buildPdfFromImages, computePdfPageGeometry } from '../utils/pdf';
import { DropZone } from './DropZone';
import { ToolLayout } from './ToolLayout';

export const ImagesToPdfTool: React.FC<ToolWorkspaceProps> = ({
  initialFiles,
  onConsumeInitialFiles,
  onBackHome,
  onSwitchTool,
  onOpenCommandPalette,
  onNotify,
}) => {
  const [items, setItems] = useState<ImagePageItem[]>([]);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const [pageSize, setPageSize] = useState<PageSizePreset>('a4');
  const [orientation, setOrientation] = useState<OrientationMode>('auto');
  const [margin, setMargin] = useState<MarginPreset>('small');
  const [filename, setFilename] = useState('images-merged');

  const [decoding, setDecoding] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastPdfBlob, setLastPdfBlob] = useState<{ blob: Blob; name: string } | null>(null);

  const urlsRef = useRef<Set<string>>(new Set());
  const consumedFilesRef = useRef<File[] | null>(null);

  useEffect(() => {
    const urls = urlsRef.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  const handleFilesAdded = async (files: File[], notifyLoaded = false) => {
    setErrorMsg(null);
    const imageFiles = files.filter((f) => isSupportedImageInputFile(f));
    if (imageFiles.length === 0) {
      const msg =
        'Please drop valid image files (PNG, JPEG, WebP, GIF, HEIC/HEIF, AVIF, BMP, TIFF, ICO, or SVG).';
      setErrorMsg(msg);
      onNotify(msg, 'error');
      return;
    }

    setDecoding(true);
    const loaded: ImagePageItem[] = [];
    try {
      for (const file of imageFiles) {
        try {
          const meta = await decodeImagePreviewUrl(file);
          urlsRef.current.add(meta.url);
          loaded.push({
            id: createUid(),
            file,
            name: file.name,
            previewUrl: meta.url,
            width: meta.width,
            height: meta.height,
            rotation: 0,
          });
        } catch {
          const msg = `Could not decode "${file.name}". Skipping unsupported image.`;
          setErrorMsg(msg);
          onNotify(msg, 'error');
        }
      }
    } finally {
      setDecoding(false);
    }

    if (loaded.length > 0) {
      setItems((prev) => [...prev, ...loaded]);
      setLastPdfBlob(null);
      if (notifyLoaded) {
        onNotify(
          `Added ${loaded.length} image${loaded.length === 1 ? '' : 's'} to PDF builder.`,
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
    void handleFilesAdded(initialFiles, true);
  }, [initialFiles, onConsumeInitialFiles]);

  const rotateItem = (id: string) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, rotation: ((item.rotation + 90) % 360) as 0 | 90 | 180 | 270 }
          : item,
      ),
    );
    setLastPdfBlob(null);
  };

  const removeItem = (id: string) => {
    setItems((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
        urlsRef.current.delete(target.previewUrl);
      }
      return prev.filter((i) => i.id !== id);
    });
    setLastPdfBlob(null);
  };

  const clearAll = () => {
    items.forEach((i) => {
      URL.revokeObjectURL(i.previewUrl);
      urlsRef.current.delete(i.previewUrl);
    });
    setItems([]);
    setLastPdfBlob(null);
  };

  const moveItem = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return;
    setItems((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(from, 1);
      copy.splice(to, 0, moved);
      return copy;
    });
    setLastPdfBlob(null);
  };

  const generatePdf = async (): Promise<{ blob: Blob; name: string } | null> => {
    if (items.length === 0) return null;
    setExporting(true);
    setErrorMsg(null);
    try {
      const pdfBytes = await buildPdfFromImages(
        items.map((item) => ({
          src: item.previewUrl,
          rotation: item.rotation,
          mimeHint:
            isHeicFile(item.file) || isTiffFile(item.file)
              ? 'image/png'
              : item.file.type,
        })),
        {
          pageSize,
          orientation,
          margin,
          onProgress: (curr, total) => setProgressText(`Embedding page ${curr}/${total}...`),
        },
      );
      const safeName = sanitizePdfFilename(filename, 'images-merged');
      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      setLastPdfBlob({ blob, name: safeName });
      return { blob, name: safeName };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to build PDF.';
      setErrorMsg(msg);
      onNotify(msg, 'error');
      return null;
    } finally {
      setExporting(false);
      setProgressText(null);
    }
  };

  const handleDownload = async () => {
    const res = lastPdfBlob ?? (await generatePdf());
    if (res) {
      downloadBlob(res.blob, res.name);
      onNotify(`Created ${res.name} (${formatBytes(res.blob.size)})`, 'success');
    }
  };

  const handleCompress = async () => {
    const res = lastPdfBlob ?? (await generatePdf());
    if (res) {
      onNotify(`Sending ${res.name} to Compressor...`, 'info');
      onSwitchTool('compress', [new File([res.blob], res.name, { type: 'application/pdf' })]);
    }
  };

  const inspectorContent = (
    <>
      <div className="space-y-1.5">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
          Page Size
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'a4', label: 'A4' },
              { id: 'letter', label: 'Letter' },
              { id: 'fit', label: 'Fit Image' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setPageSize(opt.id);
                setLastPdfBlob(null);
              }}
              className={[
                'rounded-xl py-2 text-xs font-semibold border transition-colors cursor-pointer',
                pageSize === opt.id
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800',
              ].join(' ')}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
          Orientation
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'auto', label: 'Auto' },
              { id: 'portrait', label: 'Portrait' },
              { id: 'landscape', label: 'Landscape' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={pageSize === 'fit'}
              onClick={() => {
                setOrientation(opt.id);
                setLastPdfBlob(null);
              }}
              className={[
                'rounded-xl py-2 text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
                orientation === opt.id && pageSize !== 'fit'
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800',
              ].join(' ')}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
          Margins
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'none', label: 'None' },
              { id: 'small', label: 'Small' },
              { id: 'medium', label: 'Medium' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setMargin(opt.id);
                setLastPdfBlob(null);
              }}
              className={[
                'rounded-xl py-2 text-xs font-semibold border transition-colors cursor-pointer',
                margin === opt.id
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800',
              ].join(' ')}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <label className="block space-y-1.5">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
          Output Filename
        </span>
        <input
          type="text"
          value={filename}
          onChange={(e) => {
            setFilename(e.target.value);
            setLastPdfBlob(null);
          }}
          placeholder="images-merged"
          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </label>

      {lastPdfBlob && (
        <div className="flex items-center justify-between rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <FileDown className="w-3.5 h-3.5" />
            PDF generated
          </span>
          <span className="font-semibold">{formatBytes(lastPdfBlob.blob.size)}</span>
        </div>
      )}
    </>
  );

  const inspectorFooter = (
    <div className="space-y-2">
      <button
        type="button"
        disabled={items.length === 0 || exporting}
        onClick={handleDownload}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {exporting ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            {progressText || 'Generating PDF...'}
          </>
        ) : (
          <>
            <Download className="w-4 h-4" />
            Create & Download PDF
          </>
        )}
      </button>

      <button
        type="button"
        disabled={items.length === 0 || exporting}
        onClick={handleCompress}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Minimize2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
        Compress PDF
      </button>
    </div>
  );

  return (
    <ToolLayout
      toolId="images"
      onBackHome={onBackHome}
      onOpenCommandPalette={onOpenCommandPalette}
      inspectorTitle="PDF Layout"
      inspectorSummary={
        items.length > 0
          ? `${items.length} image${items.length === 1 ? '' : 's'} • ${pageSize.toUpperCase()}`
          : 'No images'
      }
      inspector={inspectorContent}
      inspectorFooter={inspectorFooter}
    >
      <div className="space-y-5">
        <DropZone
          accept={IMAGE_INPUT_ACCEPT_ATTR}
          multiple
          compact={items.length > 0}
          disabled={decoding}
          onFiles={(files) => void handleFilesAdded(files)}
          title={
            decoding
              ? 'Decoding images…'
              : items.length > 0
                ? 'Add more images'
                : 'Drop images here to convert to PDF'
          }
          subtitle="Supports PNG, JPEG, WebP, GIF, HEIC/HEIF (iPhone), AVIF, BMP, TIFF, ICO, and SVG. Reorder, rotate, and customize page layout."
        />

        {errorMsg && (
          <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        {items.length > 0 && (
          <div className="rounded-2xl ld-surface p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold">Pages ({items.length})</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Drag cards or use arrows to reorder pages in your PDF.
                </p>
              </div>
              <button
                type="button"
                onClick={clearAll}
                className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
              >
                Clear all
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3.5">
              {items.map((item, idx) => {
                const swap = item.rotation === 90 || item.rotation === 270;
                const effW = swap ? item.height : item.width;
                const effH = swap ? item.width : item.height;
                const geom = computePdfPageGeometry(
                  effW,
                  effH,
                  pageSize,
                  orientation,
                  margin,
                );
                const pageAspect = geom.pageWidth / geom.pageHeight;

                return (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={() => setDragIndex(idx)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverIndex(idx);
                    }}
                    onDragLeave={() => setDragOverIndex(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragIndex !== null) moveItem(dragIndex, idx);
                      setDragIndex(null);
                      setDragOverIndex(null);
                    }}
                    onDragEnd={() => {
                      setDragIndex(null);
                      setDragOverIndex(null);
                    }}
                    className={[
                      'group relative flex flex-col rounded-xl border p-2 transition-all bg-slate-50/70 dark:bg-slate-950/60',
                      dragOverIndex === idx && dragIndex !== idx
                        ? 'border-blue-500 ring-2 ring-blue-500/30'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700',
                    ].join(' ')}
                  >
                    <div className="flex items-center justify-between mb-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200 cursor-grab">
                        <GripVertical className="w-3.5 h-3.5 text-slate-400" />
                        #{idx + 1}
                      </span>
                      <span className="truncate max-w-[90px]" title={item.name}>
                        {item.name}
                      </span>
                    </div>

                    {/* Simulated PDF Page Aspect Preview */}
                    <div className="flex-1 flex items-center justify-center rounded-lg bg-slate-200/70 dark:bg-slate-900 p-2 min-h-[140px]">
                      <div
                        style={{
                          aspectRatio: `${pageAspect}`,
                          padding:
                            margin === 'none' ? '0px' : margin === 'small' ? '4px' : '9px',
                        }}
                        className="max-h-36 max-w-full w-auto h-full bg-white shadow-sm rounded-[2px] flex items-center justify-center overflow-hidden transition-all"
                      >
                        <img
                          src={item.previewUrl}
                          alt={item.name}
                          style={{ transform: `rotate(${item.rotation}deg)` }}
                          className="max-w-full max-h-full object-contain transition-transform duration-150"
                        />
                      </div>
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-1">
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveItem(idx, idx - 1)}
                          title="Move earlier"
                          className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === items.length - 1}
                          onClick={() => moveItem(idx, idx + 1)}
                          title="Move later"
                          className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => rotateItem(item.id)}
                          title="Rotate 90°"
                          className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeItem(item.id)}
                          title="Remove image"
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-950/50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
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
