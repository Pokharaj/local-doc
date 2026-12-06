import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Check,
  Crop,
  Download,
  FileDown,
  ImagePlus,
  Loader2,
  Minimize2,
  MoveLeft,
  MoveRight,
  RefreshCw,
  RotateCw,
  Sparkles,
  SwitchCamera,
  Trash2,
} from 'lucide-react';
import type {
  PageSizePreset,
  QuadCorners,
  ScanFilter,
  ScannedPage,
  ToolWorkspaceProps,
} from '../types';
import {
  fileToDataUrl,
  loadImageElement,
  processScannedPage,
} from '../utils/imageProcessing';
import { createUid, downloadBlob, formatBytes, sanitizePdfFilename } from '../utils/format';
import { buildPdfFromImages } from '../utils/pdf';
import { ToolLayout } from './ToolLayout';

const DEFAULT_CORNERS: QuadCorners = [
  { x: 0.06, y: 0.06 },
  { x: 0.94, y: 0.06 },
  { x: 0.94, y: 0.94 },
  { x: 0.06, y: 0.94 },
];

const FULL_CORNERS: QuadCorners = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

const FILTER_OPTIONS: Array<{ id: ScanFilter; label: string; hint: string }> = [
  { id: 'original', label: 'Original', hint: 'Unmodified capture' },
  { id: 'magic', label: 'Magic Color', hint: 'Crisp paper & vivid ink' },
  { id: 'grayscale', label: 'Grayscale', hint: 'Balanced monochrome' },
  { id: 'bw', label: 'B&W Scan', hint: 'Adaptive high-contrast text' },
];

export const ScannerTool: React.FC<ToolWorkspaceProps> = ({
  initialFiles,
  onConsumeInitialFiles,
  onBackHome,
  onSwitchTool,
  onOpenCommandPalette,
  onNotify,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileFallbackRef = useRef<HTMLInputElement>(null);
  const cropBoxRef = useRef<HTMLDivElement>(null);
  const consumedFilesRef = useRef<File[] | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [captureFlash, setCaptureFlash] = useState(false);

  const [pages, setPages] = useState<ScannedPage[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editMode, setEditMode] = useState<'preview' | 'crop'>('preview');
  const [draftCorners, setDraftCorners] = useState<QuadCorners>(DEFAULT_CORNERS);
  const [draggingHandle, setDraggingHandle] = useState<number | null>(null);
  const [processingPage, setProcessingPage] = useState(false);

  const [pageSize, setPageSize] = useState<PageSizePreset>('a4');
  const [filename, setFilename] = useState(() => {
    const d = new Date().toISOString().slice(0, 10);
    return `localdoc-scan-${d}`;
  });
  const [exporting, setExporting] = useState(false);
  const [lastPdfBlob, setLastPdfBlob] = useState<{ blob: Blob; name: string } | null>(null);

  const selectedPage = pages.find((p) => p.id === selectedId) ?? pages[0] ?? null;

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          'Live camera API is unavailable in this browser context. Use "Upload Photo" below instead.',
        );
        return;
      }
      stopCamera();
      setCameraStarting(true);
      setCameraError(null);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
        streamRef.current = stream;
        setCameraActive(true);
        // Attach on next frame once video element is mounted
        requestAnimationFrame(() => {
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            videoRef.current.play().catch(() => undefined);
          }
        });
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Camera permission denied or no camera detected.';
        setCameraError(`${msg} You can still upload or snap a photo using "Upload Photo".`);
        onNotify(msg, 'error');
        setCameraActive(false);
      } finally {
        setCameraStarting(false);
      }
    },
    [stopCamera],
  );

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (selectedPage) {
      setDraftCorners(selectedPage.corners.map((c) => ({ ...c })) as QuadCorners);
    }
  }, [selectedPage?.id]);

  const addCapturedDataUrl = useCallback(async (rawDataUrl: string) => {
    setProcessingPage(true);
    try {
      const img = await loadImageElement(rawDataUrl);
      const initialCorners: QuadCorners = FULL_CORNERS.map((c) => ({ ...c })) as QuadCorners;
      const initialFilter: ScanFilter = 'magic';
      const processed = await processScannedPage(rawDataUrl, initialCorners, initialFilter, 0);

      const newPage: ScannedPage = {
        id: createUid(),
        rawDataUrl,
        processedDataUrl: processed.dataUrl,
        width: img.naturalWidth || processed.width,
        height: img.naturalHeight || processed.height,
        corners: initialCorners,
        filter: initialFilter,
        rotation: 0,
      };
      setPages((prev) => [...prev, newPage]);
      setSelectedId(newPage.id);
      setEditMode('preview');
      setLastPdfBlob(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to process scanned image.';
      setCameraError(msg);
      onNotify(msg, 'error');
    } finally {
      setProcessingPage(false);
    }
  }, [onNotify]);

  const ingestImageFiles = useCallback(
    async (files: File[], notifyLoaded = false) => {
      let loadedCount = 0;
      for (const file of files) {
        const isImage =
          file.type.startsWith('image/') ||
          /\.(png|jpe?g|webp|bmp|gif|svg|avif)$/i.test(file.name);
        if (!isImage) {
          const msg = `"${file.name}" is not an image file.`;
          setCameraError(msg);
          onNotify(msg, 'error');
          continue;
        }
        try {
          const dataUrl = await fileToDataUrl(file);
          await addCapturedDataUrl(dataUrl);
          loadedCount += 1;
        } catch {
          const msg = `Failed to load "${file.name}" as an image.`;
          setCameraError(msg);
          onNotify(msg, 'error');
        }
      }
      if (notifyLoaded && loadedCount > 0) {
        onNotify(
          `Loaded ${loadedCount} image${loadedCount === 1 ? '' : 's'} into Camera Scanner.`,
          'info',
        );
      }
    },
    [addCapturedDataUrl, onNotify],
  );

  useEffect(() => {
    if (!initialFiles || initialFiles.length === 0) return;
    if (consumedFilesRef.current === initialFiles) return;
    consumedFilesRef.current = initialFiles;
    onConsumeInitialFiles?.();
    void ingestImageFiles(initialFiles, true);
  }, [initialFiles, onConsumeInitialFiles, ingestImageFiles]);

  const handleCaptureFrame = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    setCaptureFlash(true);
    setTimeout(() => setCaptureFlash(false), 180);

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
    await addCapturedDataUrl(dataUrl);
  }, [addCapturedDataUrl]);

  const handleFallbackUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    setCameraError(null);
    await ingestImageFiles(files);
  };

  const reprocessPage = async (
    page: ScannedPage,
    nextCorners: QuadCorners,
    nextFilter: ScanFilter,
    nextRotation: 0 | 90 | 180 | 270,
  ) => {
    setProcessingPage(true);
    try {
      const result = await processScannedPage(
        page.rawDataUrl,
        nextCorners,
        nextFilter,
        nextRotation,
      );
      setPages((prev) =>
        prev.map((p) =>
          p.id === page.id
            ? {
                ...p,
                corners: nextCorners,
                filter: nextFilter,
                rotation: nextRotation,
                processedDataUrl: result.dataUrl,
              }
            : p,
        ),
      );
      setLastPdfBlob(null);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Failed to reprocess scanned page.',
        'error',
      );
    } finally {
      setProcessingPage(false);
    }
  };

  const handlePointerMove = useCallback(
    (clientX: number, clientY: number) => {
      if (draggingHandle === null || !cropBoxRef.current) return;
      const rect = cropBoxRef.current.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const ny = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));

      setDraftCorners((prev) => {
        const next = prev.map((pt, idx) => (idx === draggingHandle ? { x: nx, y: ny } : pt));
        return next as QuadCorners;
      });
    },
    [draggingHandle],
  );

  useEffect(() => {
    if (draggingHandle === null) return;
    const onMove = (e: PointerEvent) => handlePointerMove(e.clientX, e.clientY);
    const onUp = () => setDraggingHandle(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [draggingHandle, handlePointerMove]);

  const movePage = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= pages.length) return;
    setPages((prev) => {
      const copy = [...prev];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy;
    });
    setLastPdfBlob(null);
  };

  const removePage = (id: string) => {
    setPages((prev) => {
      const next = prev.filter((p) => p.id !== id);
      if (selectedId === id) {
        setSelectedId(next[0]?.id ?? null);
      }
      return next;
    });
    setLastPdfBlob(null);
  };

  const generatePdfBlob = async (): Promise<{ blob: Blob; name: string } | null> => {
    if (pages.length === 0) return null;
    setExporting(true);
    try {
      const pdfBytes = await buildPdfFromImages(
        pages.map((p) => ({ src: p.processedDataUrl, rotation: 0, mimeHint: 'image/jpeg' })),
        {
          pageSize,
          orientation: 'auto',
          margin: pageSize === 'fit' ? 'none' : 'small',
        },
      );
      const safeName = sanitizePdfFilename(filename, 'localdoc-scan');
      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      setLastPdfBlob({ blob, name: safeName });
      return { blob, name: safeName };
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to export PDF.', 'error');
      return null;
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadPdf = async () => {
    const result = lastPdfBlob ?? (await generatePdfBlob());
    if (result) {
      downloadBlob(result.blob, result.name);
      onNotify(`Exported ${result.name} (${formatBytes(result.blob.size)})`, 'success');
    }
  };

  const handleCompressPdf = async () => {
    const result = lastPdfBlob ?? (await generatePdfBlob());
    if (result) {
      const file = new File([result.blob], result.name, { type: 'application/pdf' });
      onNotify(`Sending ${result.name} to Compressor...`, 'info');
      onSwitchTool('compress', [file]);
    }
  };

  const toggleFacingMode = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (cameraActive) {
      void startCamera(next);
    }
  };

  const selectedIndex = selectedPage
    ? pages.findIndex((p) => p.id === selectedPage.id) + 1
    : 0;

  const inspectorContent = (
    <>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Filter Quick-Picks
          </span>
          {selectedPage && (
            <span className="text-[11px] text-slate-400">Page {selectedIndex}</span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {FILTER_OPTIONS.map((f) => {
            const active = selectedPage?.filter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                title={f.hint}
                disabled={!selectedPage || processingPage}
                onClick={() => {
                  if (!selectedPage) return;
                  void reprocessPage(
                    selectedPage,
                    selectedPage.corners,
                    f.id,
                    selectedPage.rotation,
                  );
                }}
                className={[
                  'rounded-xl px-2.5 py-2 text-left border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
                  active
                    ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                    : 'bg-white dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800',
                ].join(' ')}
              >
                <p className="text-xs font-semibold leading-tight">{f.label}</p>
                <p
                  className={[
                    'text-[10px] mt-0.5 leading-tight truncate',
                    active ? 'text-blue-100' : 'text-slate-400',
                  ].join(' ')}
                >
                  {f.hint}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80 space-y-1.5">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
          Page Size
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'a4', label: 'A4' },
              { id: 'letter', label: 'Letter' },
              { id: 'fit', label: 'Fit Scan' },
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
          placeholder="localdoc-scan"
          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </label>

      {lastPdfBlob && (
        <div className="flex items-center justify-between rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <FileDown className="w-3.5 h-3.5" />
            PDF ready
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
        disabled={pages.length === 0 || exporting || processingPage}
        onClick={handleDownloadPdf}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {exporting ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Download className="w-4 h-4" />
        )}
        Export PDF{pages.length > 0 ? ` (${pages.length})` : ''}
      </button>

      <button
        type="button"
        disabled={pages.length === 0 || exporting || processingPage}
        onClick={handleCompressPdf}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Minimize2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
        Compress PDF
      </button>
    </div>
  );

  return (
    <ToolLayout
      toolId="scan"
      onBackHome={onBackHome}
      onOpenCommandPalette={onOpenCommandPalette}
      inspectorTitle="Scan Export & Filters"
      inspectorSummary={
        pages.length > 0
          ? `${pages.length} page${pages.length === 1 ? '' : 's'} • ${pageSize.toUpperCase()}`
          : 'No pages'
      }
      inspector={inspectorContent}
      inspectorFooter={inspectorFooter}
    >
      <div className="space-y-5">
        <input
          ref={fileFallbackRef}
          type="file"
          accept="image/*"
          capture="environment"
          multiple
          className="hidden"
          onChange={handleFallbackUpload}
        />

        {/* Top Grid: Camera Viewfinder + Selected Page Editor */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Left: Camera Capture Pane */}
          <div className="xl:col-span-5 flex flex-col rounded-2xl ld-surface overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h2 className="text-sm font-semibold">Camera Viewfinder</h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleFacingMode}
                  title="Switch front/rear camera"
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <SwitchCamera className="w-3.5 h-3.5" />
                  {facingMode === 'environment' ? 'Rear' : 'Front'}
                </button>
                {cameraActive ? (
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                  >
                    <CameraOff className="w-3.5 h-3.5" />
                    Stop
                  </button>
                ) : null}
              </div>
            </div>

            <div className="relative aspect-[4/3] bg-slate-950 flex items-center justify-center overflow-hidden">
              {cameraActive ? (
                <>
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                  {/* Subtle alignment frame */}
                  <div className="pointer-events-none absolute inset-6 border border-white/40 rounded-lg">
                    <span className="absolute -top-0.5 -left-0.5 w-4 h-4 border-t-2 border-l-2 border-blue-400 rounded-tl" />
                    <span className="absolute -top-0.5 -right-0.5 w-4 h-4 border-t-2 border-r-2 border-blue-400 rounded-tr" />
                    <span className="absolute -bottom-0.5 -left-0.5 w-4 h-4 border-b-2 border-l-2 border-blue-400 rounded-bl" />
                    <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 border-b-2 border-r-2 border-blue-400 rounded-br" />
                  </div>
                  {captureFlash && (
                    <div className="pointer-events-none absolute inset-0 bg-white/80 transition-opacity" />
                  )}
                </>
              ) : (
                <div className="p-6 text-center max-w-xs">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-800 text-blue-400">
                    <Camera className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-medium text-slate-100">
                    Scan pages directly from your camera
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Capture multiple pages, adjust 4-corner perspective, and apply scan filters.
                  </p>
                  {cameraError && (
                    <p className="mt-3 rounded-lg bg-amber-950/60 border border-amber-700/60 px-3 py-2 text-xs text-amber-200">
                      {cameraError}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="p-4 flex flex-wrap items-center gap-2.5 bg-slate-50/70 dark:bg-slate-900/80 border-t border-slate-200/80 dark:border-slate-800/80">
              {cameraActive ? (
                <button
                  type="button"
                  onClick={handleCaptureFrame}
                  disabled={processingPage}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  Capture Page
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => startCamera(facingMode)}
                  disabled={cameraStarting}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors cursor-pointer"
                >
                  {cameraStarting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Camera className="w-4 h-4" />
                  )}
                  Start Camera
                </button>
              )}
              <button
                type="button"
                onClick={() => fileFallbackRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-3.5 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
              >
                <ImagePlus className="w-4 h-4" />
                Upload Photo
              </button>
            </div>
          </div>

          {/* Right: Active Page Perspective Crop & Filter Studio */}
          <div className="xl:col-span-7 flex flex-col rounded-2xl ld-surface overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h2 className="text-sm font-semibold">
                  {selectedPage ? `Page ${selectedIndex} Enhancement` : 'Page Studio'}
                </h2>
              </div>

              {selectedPage && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditMode('preview')}
                    className={[
                      'rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                      editMode === 'preview'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800',
                    ].join(' ')}
                  >
                    Enhanced Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftCorners(
                        selectedPage.corners.map((c) => ({ ...c })) as QuadCorners,
                      );
                      setEditMode('crop');
                    }}
                    className={[
                      'inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                      editMode === 'crop'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800',
                    ].join(' ')}
                  >
                    <Crop className="w-3.5 h-3.5" />
                    4-Corner Crop
                  </button>
                  <button
                    type="button"
                    disabled={processingPage}
                    onClick={() => {
                      const nextRot = ((selectedPage.rotation + 90) % 360) as
                        | 0
                        | 90
                        | 180
                        | 270;
                      void reprocessPage(
                        selectedPage,
                        selectedPage.corners,
                        selectedPage.filter,
                        nextRot,
                      );
                    }}
                    title="Rotate 90°"
                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    Rotate
                  </button>
                </div>
              )}
            </div>

            <div className="flex-1 min-h-[320px] bg-slate-100 dark:bg-slate-950/70 flex items-center justify-center p-4 relative">
              {!selectedPage ? (
                <div className="text-center max-w-sm">
                  <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                    No pages captured yet
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Capture a document with your camera or upload a photo to crop corners and
                    apply document filters.
                  </p>
                </div>
              ) : editMode === 'crop' ? (
                <div className="flex flex-col items-center gap-3 w-full">
                  <div
                    ref={cropBoxRef}
                    className="relative inline-block max-w-full max-h-[380px] select-none touch-none"
                  >
                    <img
                      src={selectedPage.rawDataUrl}
                      alt="Raw capture for corner cropping"
                      className="max-h-[380px] w-auto rounded-lg object-contain block pointer-events-none"
                    />
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      className="absolute inset-0 w-full h-full overflow-visible"
                    >
                      <polygon
                        points={draftCorners
                          .map((c) => `${c.x * 100},${c.y * 100}`)
                          .join(' ')}
                        fill="rgba(37, 99, 235, 0.16)"
                        stroke="#3b82f6"
                        strokeWidth="0.6"
                        vectorEffect="non-scaling-stroke"
                      />
                    </svg>
                    {draftCorners.map((pt, idx) => (
                      <button
                        key={idx}
                        type="button"
                        aria-label={`Corner handle ${idx + 1}`}
                        onPointerDown={(e) => {
                          e.preventDefault();
                          setDraggingHandle(idx);
                        }}
                        style={{
                          left: `${pt.x * 100}%`,
                          top: `${pt.y * 100}%`,
                        }}
                        className="absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-blue-600 border-2 border-white shadow-md cursor-grab active:cursor-grabbing flex items-center justify-center"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-white" />
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setDraftCorners(FULL_CORNERS.map((c) => ({ ...c })) as QuadCorners)
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Reset Full Frame
                    </button>
                    <button
                      type="button"
                      disabled={processingPage}
                      onClick={async () => {
                        await reprocessPage(
                          selectedPage,
                          draftCorners,
                          selectedPage.filter,
                          selectedPage.rotation,
                        );
                        setEditMode('preview');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-1.5 text-xs font-semibold shadow-sm cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Apply Perspective Crop
                    </button>
                  </div>
                </div>
              ) : (
                <div className="relative flex items-center justify-center">
                  <img
                    src={selectedPage.processedDataUrl}
                    alt="Processed scan preview"
                    className="max-h-[380px] w-auto rounded-lg shadow-md bg-white object-contain"
                  />
                  {processingPage && (
                    <div className="absolute inset-0 rounded-lg bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center">
                      <div className="flex items-center gap-2 rounded-xl bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold shadow-lg">
                        <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                        Processing scan...
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {selectedPage && (
              <div className="px-4 py-2.5 border-t border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>
                  Active filter:{' '}
                  <strong className="text-slate-700 dark:text-slate-200">
                    {FILTER_OPTIONS.find((f) => f.id === selectedPage.filter)?.label ??
                      selectedPage.filter}
                  </strong>
                </span>
                <span>Drag corners in 4-Corner Crop to straighten tilted pages</span>
              </div>
            )}
          </div>
        </div>

        {/* Bottom: Scanned Pages Strip */}
        {pages.length > 0 && (
          <div className="rounded-2xl ld-surface p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">
                  Scanned Pages ({pages.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Click a page to crop or filter, or reorder pages before exporting to PDF.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPages([]);
                  setSelectedId(null);
                  setLastPdfBlob(null);
                }}
                className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
              >
                Clear all pages
              </button>
            </div>

            <div className="flex gap-3 overflow-x-auto pb-1">
              {pages.map((page, idx) => {
                const isSelected = page.id === selectedPage?.id;
                return (
                  <div
                    key={page.id}
                    onClick={() => setSelectedId(page.id)}
                    className={[
                      'group relative shrink-0 w-32 rounded-xl border p-1.5 transition-all cursor-pointer',
                      isSelected
                        ? 'border-blue-500 ring-2 ring-blue-500/20 bg-blue-50/40 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-slate-300 dark:hover:border-slate-700',
                    ].join(' ')}
                  >
                    <div className="aspect-[3/4] rounded-lg overflow-hidden bg-white flex items-center justify-center">
                      <img
                        src={page.processedDataUrl}
                        alt={`Page ${idx + 1}`}
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between px-1">
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Page {idx + 1}
                      </span>
                      <div
                        className="flex items-center gap-0.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => movePage(idx, -1)}
                          title="Move left"
                          className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                        >
                          <MoveLeft className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === pages.length - 1}
                          onClick={() => movePage(idx, 1)}
                          title="Move right"
                          className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                        >
                          <MoveRight className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removePage(page.id)}
                          title="Delete page"
                          className="p-1 rounded text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-950/50 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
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
