import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  Download,
  FileImage,
  Loader2,
  RefreshCw,
  ScanText,
  Trash2,
} from 'lucide-react';
import type { ToolWorkspaceProps } from '../types';
import { downloadAsZip, downloadBlob, formatBytes, replaceExtension } from '../utils/format';
import { renderPdfInfoAndThumbnail } from '../utils/pdf';
import {
  type ImageExportFormat,
  type RenderedPdfImage,
  renderPdfPagesToImages,
} from '../utils/pdfToImages';
import { DropZone } from './DropZone';
import { ToolLayout } from './ToolLayout';

const FORMAT_OPTIONS: Array<{
  value: ImageExportFormat;
  label: string;
  hint: string;
}> = [
  { value: 'image/png', label: 'PNG', hint: 'Lossless sharp text' },
  { value: 'image/jpeg', label: 'JPEG', hint: 'Smaller photo-friendly' },
  { value: 'image/webp', label: 'WebP', hint: 'Modern compact' },
];

const DPI_OPTIONS: Array<{ value: number; label: string; desc: string }> = [
  { value: 72, label: '72 DPI', desc: 'Screen / Draft' },
  { value: 150, label: '150 DPI', desc: 'Balanced' },
  { value: 220, label: '220 DPI', desc: 'Crisp Print' },
];

export const PdfToImagesTool: React.FC<ToolWorkspaceProps> = ({
  initialFiles,
  onConsumeInitialFiles,
  onBackHome,
  onSwitchTool,
  onOpenCommandPalette,
  onNotify,
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState<number>(0);
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
  const [isLoadingInfo, setIsLoadingInfo] = useState(false);

  const [format, setFormat] = useState<ImageExportFormat>('image/png');
  const [dpi, setDpi] = useState<number>(150);
  const [quality, setQuality] = useState<number>(0.9);
  const [pageRange, setPageRange] = useState<string>('');

  const [images, setImages] = useState<RenderedPdfImage[]>([]);
  const [isRendering, setIsRendering] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [progress, setProgress] = useState<{ page: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const urlsRef = useRef<Set<string>>(new Set());
  const loadSeqRef = useRef(0);
  const renderSeqRef = useRef(0);

  const revokeImageUrls = useCallback((list: RenderedPdfImage[]) => {
    for (const item of list) {
      if (urlsRef.current.has(item.previewUrl)) {
        URL.revokeObjectURL(item.previewUrl);
        urlsRef.current.delete(item.previewUrl);
      }
    }
  }, []);

  useEffect(() => {
    const urls = urlsRef.current;
    return () => {
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  const loadPdfFile = useCallback(
    async (selected: File) => {
      const seq = ++loadSeqRef.current;
      renderSeqRef.current += 1;

      setImages((prev) => {
        revokeImageUrls(prev);
        return [];
      });
      setFile(selected);
      setPageCount(0);
      setThumbnailUrl(null);
      setError(null);
      setProgress(null);
      setIsRendering(false);
      setIsLoadingInfo(true);

      try {
        const info = await renderPdfInfoAndThumbnail(selected);
        if (seq !== loadSeqRef.current) return;
        setPageCount(info.pageCount);
        setThumbnailUrl(info.thumbnailUrl);
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        const msg =
          err instanceof Error ? err.message : 'Unable to read PDF. It may be encrypted or damaged.';
        setError(msg);
        onNotify(msg, 'error');
      } finally {
        if (seq === loadSeqRef.current) {
          setIsLoadingInfo(false);
        }
      }
    },
    [onNotify, revokeImageUrls],
  );

  const handleFiles = useCallback(
    (incoming: File[]) => {
      const pdf = incoming.find(
        (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
      );
      if (!pdf) {
        onNotify('Please drop or select a valid PDF file.', 'error');
        return;
      }
      if (incoming.length > 1) {
        onNotify(`Loaded "${pdf.name}". PDF to Images processes one PDF at a time.`, 'info');
      }
      void loadPdfFile(pdf);
    },
    [loadPdfFile, onNotify],
  );

  useEffect(() => {
    if (!initialFiles || initialFiles.length === 0) return;
    const pdfs = initialFiles.filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
    );
    onConsumeInitialFiles?.();
    if (pdfs.length === 0) {
      onNotify('Please select a PDF file for PDF to Images.', 'error');
      return;
    }
    void loadPdfFile(pdfs[0]);
  }, [initialFiles, loadPdfFile, onConsumeInitialFiles, onNotify]);

  const handleConvert = async () => {
    if (!file || isRendering) return;
    const seq = ++renderSeqRef.current;

    setIsRendering(true);
    setError(null);
    setProgress({ page: 0, total: pageCount || 1 });

    try {
      const rendered = await renderPdfPagesToImages(file, {
        format,
        quality,
        dpi,
        pageRange: pageRange.trim() || undefined,
        onProgress: (page, total) => {
          if (seq === renderSeqRef.current) {
            setProgress({ page, total });
          }
        },
      });

      if (seq !== renderSeqRef.current) {
        for (const item of rendered) {
          URL.revokeObjectURL(item.previewUrl);
        }
        return;
      }

      for (const item of rendered) {
        urlsRef.current.add(item.previewUrl);
      }

      setImages((prev) => {
        revokeImageUrls(prev);
        return rendered;
      });

      onNotify(
        `Rendered ${rendered.length} page${rendered.length === 1 ? '' : 's'} to ${
          FORMAT_OPTIONS.find((f) => f.value === format)?.label ?? 'images'
        }.`,
        'success',
      );
    } catch (err) {
      if (seq !== renderSeqRef.current) return;
      const msg = err instanceof Error ? err.message : 'Failed to render PDF pages.';
      setError(msg);
      onNotify(msg, 'error');
    } finally {
      if (seq === renderSeqRef.current) {
        setIsRendering(false);
        setProgress(null);
      }
    }
  };

  const handleDownloadZip = async () => {
    if (!file || images.length === 0 || isZipping) return;
    setIsZipping(true);
    try {
      const zipName = replaceExtension(file.name, '-images.zip');
      await downloadAsZip(
        images.map((img) => ({ name: img.filename, blob: img.blob })),
        zipName,
      );
      onNotify(`Downloaded ${images.length} image${images.length === 1 ? '' : 's'} as ZIP.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create ZIP archive.';
      onNotify(msg, 'error');
    } finally {
      setIsZipping(false);
    }
  };

  const handleClear = () => {
    loadSeqRef.current += 1;
    renderSeqRef.current += 1;
    setImages((prev) => {
      revokeImageUrls(prev);
      return [];
    });
    setFile(null);
    setPageCount(0);
    setThumbnailUrl(null);
    setError(null);
    setProgress(null);
    setPageRange('');
  };

  const formatLabel = FORMAT_OPTIONS.find((f) => f.value === format)?.label ?? 'PNG';
  const totalOutputBytes = images.reduce((acc, img) => acc + img.blob.size, 0);
  const progressPct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.page / progress.total) * 100))
      : 0;

  const inspectorSummary = `${formatLabel} · ${dpi} DPI${
    images.length > 0 ? ` · ${images.length} ready` : ''
  }`;

  const inspectorContent = (
    <>
      {/* Output Format */}
      <div>
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
          Image Format
        </label>
        <div className="grid grid-cols-3 gap-1.5">
          {FORMAT_OPTIONS.map((opt) => {
            const active = format === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setFormat(opt.value)}
                disabled={isRendering}
                className={[
                  'px-2.5 py-2 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-50',
                  active
                    ? 'border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900/50 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600',
                ].join(' ')}
              >
                <div className="text-xs font-semibold">{opt.label}</div>
                <div className="text-[10px] opacity-75 truncate">{opt.hint}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* DPI Selector */}
      <div>
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
          Resolution (DPI)
        </label>
        <div className="grid grid-cols-3 gap-1.5">
          {DPI_OPTIONS.map((opt) => {
            const active = dpi === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setDpi(opt.value)}
                disabled={isRendering}
                className={[
                  'px-2.5 py-2 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-50',
                  active
                    ? 'border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900/50 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600',
                ].join(' ')}
              >
                <div className="text-xs font-semibold">{opt.label}</div>
                <div className="text-[10px] opacity-75 truncate">{opt.desc}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Quality Slider (JPEG / WebP) */}
      {format !== 'image/png' && (
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="pdf-to-img-quality"
              className="text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              Compression Quality
            </label>
            <span className="text-xs font-mono font-semibold text-blue-600 dark:text-blue-400">
              {Math.round(quality * 100)}%
            </span>
          </div>
          <input
            id="pdf-to-img-quality"
            type="range"
            min={0.3}
            max={1}
            step={0.05}
            value={quality}
            disabled={isRendering}
            onChange={(e) => setQuality(Number(e.target.value))}
            className="w-full accent-blue-600 cursor-pointer"
          />
          <div className="flex justify-between text-[10px] text-slate-400 mt-0.5">
            <span>Smaller file</span>
            <span>Higher fidelity</span>
          </div>
        </div>
      )}

      {/* Page Range */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label
            htmlFor="pdf-to-img-range"
            className="text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            Page Range
          </label>
          {pageCount > 0 && (
            <span className="text-[11px] text-slate-400">{pageCount} total</span>
          )}
        </div>
        <input
          id="pdf-to-img-range"
          type="text"
          value={pageRange}
          onChange={(e) => setPageRange(e.target.value)}
          disabled={isRendering}
          placeholder="All pages (e.g. 1-3, 5)"
          className="w-full rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
        />
        <p className="mt-1 text-[11px] text-slate-400">
          Leave blank to convert every page.
        </p>
      </div>

      {/* Progress Indicator */}
      {isRendering && progress && (
        <div className="rounded-xl border border-blue-200/80 dark:border-blue-800/60 bg-blue-50/70 dark:bg-blue-950/30 p-3 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-blue-700 dark:text-blue-300">
            <span className="flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Rendering page {progress.page} of {progress.total}
            </span>
            <span className="font-mono">{progressPct}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-blue-200/70 dark:bg-blue-900/60 overflow-hidden">
            <div
              className="h-full bg-blue-600 dark:bg-blue-400 transition-all duration-150"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Quick Actions when file loaded */}
      {file && (
        <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80 space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Related Tools
          </p>
          <button
            type="button"
            onClick={() => onSwitchTool('extract-text', [file])}
            className="w-full flex items-center justify-between rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-900/50 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <ScanText className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              Extract Text from PDF
            </span>
            <span className="text-[11px] text-slate-400">Switch</span>
          </button>
        </div>
      )}
    </>
  );

  const inspectorFooter = (
    <div className="space-y-2">
      <button
        type="button"
        onClick={handleConvert}
        disabled={!file || isLoadingInfo || isRendering}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:pointer-events-none text-white text-xs font-semibold px-4 py-2.5 shadow-sm transition-colors cursor-pointer"
      >
        {isRendering ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            Rendering Images...
          </>
        ) : images.length > 0 ? (
          <>
            <RefreshCw className="w-4 h-4" />
            Re-render Images
          </>
        ) : (
          <>
            <FileImage className="w-4 h-4" />
            Convert to Images
          </>
        )}
      </button>

      {images.length > 0 && (
        <button
          type="button"
          onClick={handleDownloadZip}
          disabled={isZipping || isRendering}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80 disabled:opacity-50 text-slate-800 dark:text-slate-100 text-xs font-semibold px-4 py-2.5 transition-colors cursor-pointer"
        >
          {isZipping ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Archive className="w-4 h-4 text-violet-600 dark:text-violet-400" />
          )}
          Download All as ZIP ({formatBytes(totalOutputBytes)})
        </button>
      )}
    </div>
  );

  return (
    <ToolLayout
      toolId="pdf-to-images"
      onBackHome={onBackHome}
      onOpenCommandPalette={onOpenCommandPalette}
      inspectorTitle="Export Settings"
      inspectorSummary={inspectorSummary}
      inspector={inspectorContent}
      inspectorFooter={inspectorFooter}
      headerActions={
        file ? (
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-800/80 hover:bg-rose-50 dark:hover:bg-rose-950/30 hover:text-rose-600 dark:hover:text-rose-400 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Clear PDF</span>
          </button>
        ) : undefined
      }
    >
      <div className="space-y-5">
        <DropZone
          accept="application/pdf,.pdf"
          multiple={false}
          compact={Boolean(file)}
          onFiles={handleFiles}
          title={file ? 'Drop another PDF to replace current file' : 'Drop a PDF to render as images'}
          subtitle="Renders pages locally on canvas to PNG, JPEG, or WebP — zero uploads."
        />

        {error && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50/90 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {file && (
          <div className="rounded-2xl ld-surface p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-12 h-14 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 overflow-hidden flex items-center justify-center shrink-0">
                {thumbnailUrl ? (
                  <img
                    src={thumbnailUrl}
                    alt={`${file.name} preview`}
                    className="w-full h-full object-cover"
                  />
                ) : isLoadingInfo ? (
                  <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
                ) : (
                  <FileImage className="w-5 h-5 text-violet-500" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {file.name}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {formatBytes(file.size)}
                  {pageCount > 0 ? ` · ${pageCount} page${pageCount === 1 ? '' : 's'}` : ''}
                </p>
              </div>
            </div>

            {images.length === 0 && (
              <button
                type="button"
                onClick={handleConvert}
                disabled={isLoadingInfo || isRendering}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold px-3.5 py-2 transition-colors cursor-pointer"
              >
                {isRendering ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileImage className="w-3.5 h-3.5" />
                )}
                {isRendering ? 'Rendering...' : 'Convert Now'}
              </button>
            )}
          </div>
        )}

        {images.length > 0 && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Rendered Pages ({images.length})
              </h3>
              <button
                type="button"
                onClick={handleDownloadZip}
                disabled={isZipping || isRendering}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              >
                {isZipping ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Archive className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
                )}
                Download ZIP ({formatBytes(totalOutputBytes)})
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              {images.map((img) => (
                <div
                  key={img.pageNumber}
                  className="rounded-2xl ld-surface overflow-hidden flex flex-col"
                >
                  <div className="relative aspect-[3/4] bg-slate-100 dark:bg-slate-950/70 border-b border-slate-200/70 dark:border-slate-800/70 flex items-center justify-center p-3">
                    <img
                      src={img.previewUrl}
                      alt={`Page ${img.pageNumber}`}
                      className="max-w-full max-h-full object-contain rounded shadow-sm"
                    />
                    <span className="absolute top-2.5 left-2.5 rounded-md bg-slate-900/75 text-white text-[11px] font-semibold px-2 py-0.5 backdrop-blur-sm">
                      Page {img.pageNumber}
                    </span>
                  </div>

                  <div className="p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p
                        className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate"
                        title={img.filename}
                      >
                        {img.filename}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {img.width} × {img.height} px · {formatBytes(img.blob.size)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        downloadBlob(img.blob, img.filename);
                        onNotify(`Downloaded ${img.filename}`, 'success');
                      }}
                      title={`Download ${img.filename}`}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 hover:text-white dark:hover:bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Save</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </ToolLayout>
  );
};
