import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Minimize2,
} from 'lucide-react';
import type { ToolWorkspaceProps } from '../types';
import { downloadBlob, formatBytes, replaceExtension } from '../utils/format';
import {
  applyPdfWatermark,
  renderSinglePdfPagePreview,
  type WatermarkLayout,
} from '../utils/pdfEdit';
import { DropZone } from './DropZone';
import { ToolLayout } from './ToolLayout';

const WATERMARK_COLORS = [
  { label: 'Slate', hex: '#475569' },
  { label: 'Crimson', hex: '#dc2626' },
  { label: 'Blue', hex: '#2563eb' },
  { label: 'Black', hex: '#0f172a' },
];

const isPdfFile = (file: File) =>
  file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

export const WatermarkTool: React.FC<ToolWorkspaceProps> = ({
  initialFiles,
  onConsumeInitialFiles,
  onBackHome,
  onSwitchTool,
  onOpenCommandPalette,
  onNotify,
}) => {
  const [wmFile, setWmFile] = useState<File | null>(null);
  const [wmBytes, setWmBytes] = useState<Uint8Array | null>(null);
  const [wmPageCount, setWmPageCount] = useState(0);
  const [wmPreviewPage, setWmPreviewPage] = useState(1);
  const [wmPreviewData, setWmPreviewData] = useState<{
    dataUrl: string;
    width: number;
    height: number;
  } | null>(null);
  const [wmPreviewLoading, setWmPreviewLoading] = useState(false);

  const [wmText, setWmText] = useState('CONFIDENTIAL');
  const [wmLayout, setWmLayout] = useState<WatermarkLayout>('diagonal');
  const [wmFontSize, setWmFontSize] = useState(44);
  const [wmOpacity, setWmOpacity] = useState(0.32);
  const [wmColor, setWmColor] = useState('#dc2626');
  const [wmRange, setWmRange] = useState('');
  const [wmBusy, setWmBusy] = useState(false);
  const [wmError, setWmError] = useState<string | null>(null);
  const [wmResult, setWmResult] = useState<{
    blob: Blob;
    name: string;
    watermarkedPages: number;
  } | null>(null);

  const loadWatermarkPreviewPage = useCallback(
    async (file: File, pageNum: number) => {
      setWmPreviewLoading(true);
      try {
        const preview = await renderSinglePdfPagePreview(file, pageNum, 1.25);
        setWmPageCount(preview.pageCount);
        setWmPreviewPage(Math.min(Math.max(1, pageNum), preview.pageCount));
        setWmPreviewData({
          dataUrl: preview.dataUrl,
          width: preview.width,
          height: preview.height,
        });
      } finally {
        setWmPreviewLoading(false);
      }
    },
    [],
  );

  const handleLoadWatermarkPdf = useCallback(
    async (files: File[]) => {
      const file = files.find(isPdfFile);
      if (!file) {
        const msg = 'Please select a valid PDF file.';
        setWmError(msg);
        onNotify(msg, 'error');
        return;
      }
      setWmError(null);
      setWmResult(null);
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        setWmFile(file);
        setWmBytes(bytes);
        await loadWatermarkPreviewPage(file, 1);
        onNotify(`Loaded "${file.name}" for watermarking.`, 'info');
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not render PDF for watermark.';
        setWmError(msg);
        onNotify(msg, 'error');
      }
    },
    [loadWatermarkPreviewPage, onNotify],
  );

  useEffect(() => {
    if (!initialFiles || initialFiles.length === 0) return;
    const pdf = initialFiles.find(isPdfFile);
    onConsumeInitialFiles?.();
    if (!pdf) {
      onNotify('Watermark tool accepts PDF files only.', 'error');
      return;
    }
    void handleLoadWatermarkPdf([pdf]);
  }, [initialFiles, onConsumeInitialFiles, onNotify, handleLoadWatermarkPdf]);

  const handleApplyWatermark = async (sendToCompress = false) => {
    if (!wmFile || !wmBytes) return;
    setWmBusy(true);
    setWmError(null);
    try {
      const res = await applyPdfWatermark(wmBytes, {
        text: wmText,
        layout: wmLayout,
        fontSize: wmFontSize,
        opacity: wmOpacity,
        colorHex: wmColor,
        pageRange: wmRange,
      });
      const blob = new Blob([res.bytes as BlobPart], { type: 'application/pdf' });
      const outName = replaceExtension(wmFile.name, '-watermarked.pdf');
      setWmResult({ blob, name: outName, watermarkedPages: res.watermarkedPages });
      if (sendToCompress) {
        onNotify(
          `Stamped ${res.watermarkedPages} page(s) — opening in Compress.`,
          'success',
        );
        onSwitchTool('compress', [
          new File([blob], outName, { type: 'application/pdf' }),
        ]);
      } else {
        downloadBlob(blob, outName);
        onNotify(
          `Watermarked ${res.watermarkedPages} page(s) into ${outName}.`,
          'success',
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to apply watermark.';
      setWmError(msg);
      onNotify(msg, 'error');
    } finally {
      setWmBusy(false);
    }
  };

  const inspector = (
    <>
      <label className="block space-y-1.5">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
          Watermark Text
        </span>
        <input
          type="text"
          value={wmText}
          onChange={(e) => {
            setWmText(e.target.value);
            setWmResult(null);
          }}
          placeholder="CONFIDENTIAL"
          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </label>

      <div className="space-y-1.5">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
          Layout
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              { id: 'diagonal', label: 'Diagonal' },
              { id: 'center', label: 'Center' },
              { id: 'tiled', label: 'Tiled' },
              { id: 'footer', label: 'Footer' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setWmLayout(opt.id);
                setWmResult(null);
              }}
              className={[
                'rounded-xl py-2 px-2.5 text-xs font-semibold border transition-colors cursor-pointer',
                wmLayout === opt.id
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
        <div className="flex justify-between text-xs">
          <span className="text-slate-500 dark:text-slate-400">Font Size</span>
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {wmFontSize} pt
          </span>
        </div>
        <input
          type="range"
          min={14}
          max={96}
          step={2}
          value={wmFontSize}
          onChange={(e) => {
            setWmFontSize(Number(e.target.value));
            setWmResult(null);
          }}
          className="w-full accent-blue-600"
        />
      </label>

      <label className="block space-y-1.5">
        <div className="flex justify-between text-xs">
          <span className="text-slate-500 dark:text-slate-400">Opacity</span>
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {Math.round(wmOpacity * 100)}%
          </span>
        </div>
        <input
          type="range"
          min={0.08}
          max={0.9}
          step={0.04}
          value={wmOpacity}
          onChange={(e) => {
            setWmOpacity(Number(e.target.value));
            setWmResult(null);
          }}
          className="w-full accent-blue-600"
        />
      </label>

      <div className="space-y-1.5">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
          Color
        </span>
        <div className="flex items-center gap-2">
          {WATERMARK_COLORS.map((c) => (
            <button
              key={c.hex}
              type="button"
              onClick={() => {
                setWmColor(c.hex);
                setWmResult(null);
              }}
              title={c.label}
              style={{ backgroundColor: c.hex }}
              className={[
                'w-7 h-7 rounded-full border-2 cursor-pointer transition-transform',
                wmColor === c.hex
                  ? 'border-blue-500 scale-110'
                  : 'border-white dark:border-slate-800',
              ].join(' ')}
            />
          ))}
          <input
            type="color"
            value={wmColor}
            onChange={(e) => {
              setWmColor(e.target.value);
              setWmResult(null);
            }}
            aria-label="Custom watermark color"
            className="w-8 h-8 rounded cursor-pointer border-0 bg-transparent"
          />
        </div>
      </div>

      <label className="block space-y-1.5">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
          Page Range (leave blank for all)
        </span>
        <input
          type="text"
          value={wmRange}
          onChange={(e) => {
            setWmRange(e.target.value);
            setWmResult(null);
          }}
          placeholder={wmPageCount > 0 ? `All pages (e.g. 1-${wmPageCount})` : 'e.g. 1-3, 5'}
          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </label>

      {wmResult && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-3 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            {wmResult.watermarkedPages} page(s) stamped
          </span>
          <span className="font-semibold">{formatBytes(wmResult.blob.size)}</span>
        </div>
      )}
    </>
  );

  const inspectorFooter = (
    <div className="space-y-2">
      <button
        type="button"
        disabled={wmBusy || !wmFile || !wmBytes}
        onClick={() => void handleApplyWatermark(false)}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
      >
        {wmBusy ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Download className="w-4 h-4" />
        )}
        Apply & Download PDF
      </button>

      <button
        type="button"
        disabled={wmBusy || !wmFile || !wmBytes}
        onClick={() => void handleApplyWatermark(true)}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-4 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
      >
        <Minimize2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
        Apply & Compress
      </button>
    </div>
  );

  const inspectorSummary = wmFile
    ? `Page ${wmPreviewPage}/${wmPageCount}`
    : wmLayout;

  return (
    <ToolLayout
      toolId="watermark"
      onBackHome={onBackHome}
      onOpenCommandPalette={onOpenCommandPalette}
      inspector={inspector}
      inspectorTitle="Watermark Settings"
      inspectorFooter={inspectorFooter}
      inspectorSummary={inspectorSummary}
    >
      <div className="space-y-5">
        <DropZone
          accept="application/pdf,.pdf"
          multiple={false}
          compact={Boolean(wmFile)}
          onFiles={(files) => void handleLoadWatermarkPdf(files)}
          title={
            wmFile
              ? `Loaded: ${wmFile.name} (${wmPageCount} pages)`
              : 'Drop a PDF here to stamp a text watermark'
          }
          subtitle="Customize text, layout (diagonal, center, tiled, footer), size, opacity, and color with live preview."
        />

        {wmError && (
          <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300">
            {wmError}
          </div>
        )}

        {wmFile && wmBytes && (
          <div className="rounded-2xl ld-surface overflow-hidden flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200/80 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Live Watermark Preview
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {wmFile.name} • {formatBytes(wmFile.size)}
                </p>
              </div>

              {wmPageCount > 1 && (
                <div className="flex items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    disabled={wmPreviewPage <= 1 || wmPreviewLoading}
                    onClick={() =>
                      void loadWatermarkPreviewPage(wmFile, wmPreviewPage - 1)
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Prev
                  </button>
                  <span className="px-2 font-medium text-slate-600 dark:text-slate-300">
                    Page {wmPreviewPage} of {wmPageCount}
                  </span>
                  <button
                    type="button"
                    disabled={wmPreviewPage >= wmPageCount || wmPreviewLoading}
                    onClick={() =>
                      void loadWatermarkPreviewPage(wmFile, wmPreviewPage + 1)
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div className="min-h-[460px] bg-slate-100 dark:bg-slate-950 p-4 sm:p-6 flex items-center justify-center">
              {wmPreviewData ? (
                <div className="relative inline-block shadow-lg bg-white overflow-hidden max-w-full rounded-sm">
                  <img
                    src={wmPreviewData.dataUrl}
                    alt={`Page ${wmPreviewPage} preview`}
                    className="max-h-[580px] w-auto block"
                  />
                  {/* Live CSS Watermark Overlay */}
                  <div
                    className="pointer-events-none absolute inset-0 overflow-hidden select-none"
                    style={{ color: wmColor, opacity: wmOpacity }}
                  >
                    {wmLayout === 'diagonal' && (
                      <div className="w-full h-full flex items-center justify-center">
                        <span
                          style={{
                            fontSize: `${Math.max(12, Math.round(wmFontSize * 0.68))}px`,
                            transform: 'rotate(-45deg)',
                          }}
                          className="font-bold whitespace-nowrap"
                        >
                          {wmText}
                        </span>
                      </div>
                    )}
                    {wmLayout === 'center' && (
                      <div className="w-full h-full flex items-center justify-center">
                        <span
                          style={{
                            fontSize: `${Math.max(12, Math.round(wmFontSize * 0.68))}px`,
                          }}
                          className="font-bold whitespace-nowrap"
                        >
                          {wmText}
                        </span>
                      </div>
                    )}
                    {wmLayout === 'footer' && (
                      <div className="w-full h-full flex items-end justify-end p-4">
                        <span
                          style={{
                            fontSize: `${Math.max(10, Math.round(Math.min(wmFontSize, 24) * 0.72))}px`,
                          }}
                          className="font-bold whitespace-nowrap"
                        >
                          {wmText}
                        </span>
                      </div>
                    )}
                    {wmLayout === 'tiled' && (
                      <div className="w-full h-full grid grid-cols-3 grid-rows-4 place-items-center">
                        {Array.from({ length: 12 }, (_, idx) => (
                          <span
                            key={idx}
                            style={{
                              fontSize: `${Math.max(10, Math.round(Math.min(wmFontSize, 36) * 0.58))}px`,
                              transform: 'rotate(-35deg)',
                            }}
                            className="font-bold whitespace-nowrap"
                          >
                            {wmText}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
              )}
            </div>
          </div>
        )}
      </div>
    </ToolLayout>
  );
};
