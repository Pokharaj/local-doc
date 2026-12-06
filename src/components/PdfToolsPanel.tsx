import React, { useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  CheckSquare,
  Download,
  Droplets,
  FilePlus2,
  FileText,
  GripVertical,
  Layers,
  Loader2,
  Minimize2,
  RotateCcw,
  RotateCw,
  Scissors,
  Square,
  SquareSplitHorizontal,
  Trash2,
} from 'lucide-react';
import {
  createUid,
  downloadAsZip,
  downloadBlob,
  formatBytes,
  replaceExtension,
  sanitizePdfFilename,
} from '../utils/format';
import { renderPdfInfoAndThumbnail } from '../utils/pdf';
import {
  applyPdfWatermark,
  buildSplitPlan,
  exportEditedPdfPages,
  mergePdfSources,
  parsePageRangeExpression,
  renderAllPdfThumbnails,
  renderSinglePdfPagePreview,
  splitPdfByPlan,
  type WatermarkLayout,
} from '../utils/pdfEdit';
import { DropZone } from './DropZone';

interface PdfToolsPanelProps {
  onSendPdfToCompress: (file: File) => void;
}

type PdfSubTool = 'merge' | 'pages' | 'split' | 'watermark';

interface MergeQueueItem {
  id: string;
  file: File;
  bytes: Uint8Array;
  pageCount: number;
  thumbnailUrl: string | null;
  pageRange: string;
}

interface PageCardState {
  index: number; // 0-based
  thumbnailUrl: string;
  rotation: 0 | 90 | 180 | 270;
  deleted: boolean;
  selected: boolean;
}

const WATERMARK_COLORS = [
  { label: 'Slate', hex: '#475569' },
  { label: 'Crimson', hex: '#dc2626' },
  { label: 'Blue', hex: '#2563eb' },
  { label: 'Black', hex: '#0f172a' },
];

export const PdfToolsPanel: React.FC<PdfToolsPanelProps> = ({
  onSendPdfToCompress,
}) => {
  const [subTool, setSubTool] = useState<PdfSubTool>('merge');

  // --- Merge State ---
  const [mergeList, setMergeList] = useState<MergeQueueItem[]>([]);
  const [mergeDragIdx, setMergeDragIdx] = useState<number | null>(null);
  const [mergeFilename, setMergeFilename] = useState('merged-document');
  const [mergeBusy, setMergeBusy] = useState(false);
  const [mergeError, setMergeError] = useState<string | null>(null);
  const [mergeResult, setMergeResult] = useState<{
    blob: Blob;
    name: string;
    pageCount: number;
  } | null>(null);

  // --- Pages (Rotate / Delete / Extract) State ---
  const [pagesFile, setPagesFile] = useState<File | null>(null);
  const [pagesBytes, setPagesBytes] = useState<Uint8Array | null>(null);
  const [pageCards, setPageCards] = useState<PageCardState[]>([]);
  const [pagesLoading, setPagesLoading] = useState(false);
  const [rangeSelectInput, setRangeSelectInput] = useState('');
  const [pagesBusy, setPagesBusy] = useState(false);
  const [pagesError, setPagesError] = useState<string | null>(null);
  const [pagesResult, setPagesResult] = useState<{
    blob: Blob;
    name: string;
    pageCount: number;
  } | null>(null);

  // --- Split State ---
  const [splitFile, setSplitFile] = useState<File | null>(null);
  const [splitBytes, setSplitBytes] = useState<Uint8Array | null>(null);
  const [splitPageCount, setSplitPageCount] = useState(0);
  const [splitMode, setSplitMode] = useState<'every' | 'fixed' | 'ranges'>('fixed');
  const [splitEveryN, setSplitEveryN] = useState(2);
  const [splitRangesExpr, setSplitRangesExpr] = useState('1-2, 3-4');
  const [splitBusy, setSplitBusy] = useState(false);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [splitSummary, setSplitSummary] = useState<string | null>(null);

  // --- Watermark State ---
  const [wmFile, setWmFile] = useState<File | null>(null);
  const [wmBytes, setWmBytes] = useState<Uint8Array | null>(null);
  const [wmPageCount, setWmPageCount] = useState(0);
  const [wmPreviewPage, setWmPreviewPage] = useState(1);
  const [wmPreviewData, setWmPreviewData] = useState<{
    dataUrl: string;
    width: number;
    height: number;
  } | null>(null);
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

  // ================= MERGE HANDLERS =================
  const handleAddMergeFiles = async (files: File[]) => {
    setMergeError(null);
    setMergeResult(null);
    const pdfs = files.filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
    );
    if (pdfs.length === 0) {
      setMergeError('Please drop valid PDF files.');
      return;
    }

    const added: MergeQueueItem[] = [];
    for (const file of pdfs) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const info = await renderPdfInfoAndThumbnail(file);
        added.push({
          id: createUid(),
          file,
          bytes,
          pageCount: info.pageCount,
          thumbnailUrl: info.thumbnailUrl,
          pageRange: '',
        });
      } catch {
        setMergeError(`Could not read "${file.name}". Ensure it is an unencrypted PDF.`);
      }
    }
    if (added.length > 0) {
      setMergeList((prev) => [...prev, ...added]);
    }
  };

  const moveMergeItem = (from: number, to: number) => {
    if (to < 0 || to >= mergeList.length || from === to) return;
    setMergeList((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    setMergeResult(null);
  };

  const handleMergeExport = async (sendToCompress = false) => {
    if (mergeList.length === 0) return;
    setMergeBusy(true);
    setMergeError(null);
    try {
      const merged = await mergePdfSources(
        mergeList.map((m) => ({ bytes: m.bytes, pageRange: m.pageRange })),
      );
      const blob = new Blob([merged.bytes], { type: 'application/pdf' });
      const name = sanitizePdfFilename(mergeFilename, 'merged-document');
      setMergeResult({ blob, name, pageCount: merged.pageCount });
      if (sendToCompress) {
        onSendPdfToCompress(new File([blob], name, { type: 'application/pdf' }));
      } else {
        downloadBlob(blob, name);
      }
    } catch (err) {
      setMergeError(err instanceof Error ? err.message : 'Failed to merge PDFs.');
    } finally {
      setMergeBusy(false);
    }
  };

  // ================= PAGES HANDLERS =================
  const handleLoadPagesPdf = async (files: File[]) => {
    const file = files.find(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
    );
    if (!file) {
      setPagesError('Please select a valid PDF file.');
      return;
    }

    setPagesError(null);
    setPagesResult(null);
    setPagesLoading(true);
    setPageCards([]);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      setPagesFile(file);
      setPagesBytes(bytes);

      const { thumbnails } = await renderAllPdfThumbnails(file, 0.32, (num, total, url) => {
        setPageCards((prev) => {
          if (prev.length === 0) {
            return Array.from({ length: total }, (_, idx) => ({
              index: idx,
              thumbnailUrl: idx === num - 1 ? url : '',
              rotation: 0,
              deleted: false,
              selected: false,
            }));
          }
          return prev.map((c) =>
            c.index === num - 1 ? { ...c, thumbnailUrl: url } : c,
          );
        });
      });

      if (thumbnails.length === 0) {
        setPagesError('This PDF has no pages.');
      }
    } catch (err) {
      setPagesError(
        err instanceof Error
          ? err.message
          : 'Could not render PDF pages. If locked, unlock it first.',
      );
    } finally {
      setPagesLoading(false);
    }
  };

  const rotateSelectedPages = (delta: 90 | 270) => {
    const hasSelected = pageCards.some((c) => c.selected);
    setPageCards((prev) =>
      prev.map((c) =>
        !hasSelected || c.selected
          ? { ...c, rotation: ((c.rotation + delta) % 360) as 0 | 90 | 180 | 270 }
          : c,
      ),
    );
    setPagesResult(null);
  };

  const applyDeleteToSelected = (deleted: boolean) => {
    setPageCards((prev) =>
      prev.map((c) => (c.selected ? { ...c, deleted } : c)),
    );
    setPagesResult(null);
  };

  const handleSelectByRange = () => {
    setPagesError(null);
    if (!rangeSelectInput.trim() || pageCards.length === 0) return;
    try {
      const indices = new Set(
        parsePageRangeExpression(rangeSelectInput, pageCards.length, false),
      );
      setPageCards((prev) =>
        prev.map((c) => ({ ...c, selected: indices.has(c.index) })),
      );
    } catch (err) {
      setPagesError(err instanceof Error ? err.message : 'Invalid page range.');
    }
  };

  const handleExportPages = async (
    mode: 'edited' | 'extract',
    sendToCompress = false,
  ) => {
    if (!pagesFile || !pagesBytes) return;
    setPagesBusy(true);
    setPagesError(null);
    try {
      const targets =
        mode === 'extract'
          ? pageCards.filter((c) => c.selected)
          : pageCards.filter((c) => !c.deleted);

      if (targets.length === 0) {
        throw new Error(
          mode === 'extract'
            ? 'Select at least one page to extract.'
            : 'At least one non-deleted page must remain.',
        );
      }

      const res = await exportEditedPdfPages(
        pagesBytes,
        targets.map((c) => ({
          sourceIndex: c.index,
          extraRotationDeg: c.rotation,
        })),
      );
      const blob = new Blob([res.bytes], { type: 'application/pdf' });
      const outName = replaceExtension(
        pagesFile.name,
        mode === 'extract' ? '-extracted.pdf' : '-edited.pdf',
      );
      setPagesResult({ blob, name: outName, pageCount: res.pageCount });
      if (sendToCompress) {
        onSendPdfToCompress(new File([blob], outName, { type: 'application/pdf' }));
      } else {
        downloadBlob(blob, outName);
      }
    } catch (err) {
      setPagesError(err instanceof Error ? err.message : 'Failed to export PDF.');
    } finally {
      setPagesBusy(false);
    }
  };

  // ================= SPLIT HANDLERS =================
  const handleLoadSplitPdf = async (files: File[]) => {
    const file = files.find(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
    );
    if (!file) {
      setSplitError('Please select a valid PDF file.');
      return;
    }
    setSplitError(null);
    setSplitSummary(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const info = await renderPdfInfoAndThumbnail(file);
      setSplitFile(file);
      setSplitBytes(bytes);
      setSplitPageCount(info.pageCount);
      if (info.pageCount >= 2) {
        const mid = Math.ceil(info.pageCount / 2);
        setSplitRangesExpr(`1-${mid}, ${mid + 1}-${info.pageCount}`);
      } else {
        setSplitRangesExpr('1');
      }
    } catch (err) {
      setSplitError(
        err instanceof Error ? err.message : 'Could not read PDF for splitting.',
      );
    }
  };

  const handleExecuteSplit = async () => {
    if (!splitFile || !splitBytes) return;
    setSplitBusy(true);
    setSplitError(null);
    setSplitSummary(null);
    try {
      const plan = buildSplitPlan(
        splitPageCount,
        splitMode,
        splitEveryN,
        splitRangesExpr,
      );
      const parts = await splitPdfByPlan(splitBytes, plan);
      const baseStem = splitFile.name.replace(/\.pdf$/i, '');

      if (parts.length === 1) {
        const name = `${baseStem}-${parts[0].label}.pdf`;
        downloadBlob(new Blob([parts[0].bytes], { type: 'application/pdf' }), name);
        setSplitSummary(`Exported 1 PDF (${parts[0].pageCount} pages).`);
      } else {
        await downloadAsZip(
          parts.map((p) => ({
            name: `${baseStem}-${p.label}.pdf`,
            blob: new Blob([p.bytes], { type: 'application/pdf' }),
          })),
          `${baseStem}-split.zip`,
        );
        setSplitSummary(`Created ${parts.length} PDF files inside ${baseStem}-split.zip.`);
      }
    } catch (err) {
      setSplitError(err instanceof Error ? err.message : 'Split failed.');
    } finally {
      setSplitBusy(false);
    }
  };

  // ================= WATERMARK HANDLERS =================
  const loadWatermarkPreviewPage = async (file: File, pageNum: number) => {
    const preview = await renderSinglePdfPagePreview(file, pageNum, 1.0);
    setWmPageCount(preview.pageCount);
    setWmPreviewPage(Math.min(Math.max(1, pageNum), preview.pageCount));
    setWmPreviewData({
      dataUrl: preview.dataUrl,
      width: preview.width,
      height: preview.height,
    });
  };

  const handleLoadWatermarkPdf = async (files: File[]) => {
    const file = files.find(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
    );
    if (!file) {
      setWmError('Please select a valid PDF file.');
      return;
    }
    setWmError(null);
    setWmResult(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      setWmFile(file);
      setWmBytes(bytes);
      await loadWatermarkPreviewPage(file, 1);
    } catch (err) {
      setWmError(
        err instanceof Error ? err.message : 'Could not render PDF for watermark.',
      );
    }
  };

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
      const blob = new Blob([res.bytes], { type: 'application/pdf' });
      const outName = replaceExtension(wmFile.name, '-watermarked.pdf');
      setWmResult({ blob, name: outName, watermarkedPages: res.watermarkedPages });
      if (sendToCompress) {
        onSendPdfToCompress(new File([blob], outName, { type: 'application/pdf' }));
      } else {
        downloadBlob(blob, outName);
      }
    } catch (err) {
      setWmError(err instanceof Error ? err.message : 'Failed to apply watermark.');
    } finally {
      setWmBusy(false);
    }
  };

  const selectedCount = pageCards.filter((c) => c.selected).length;
  const activeCount = pageCards.filter((c) => !c.deleted).length;

  return (
    <div className="space-y-6">
      {/* Sub-tool Switcher */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1.5 shadow-xs">
        {(
          [
            { id: 'merge', label: 'Merge PDFs', shortLabel: 'Merge PDFs', icon: FilePlus2 },
            {
              id: 'pages',
              label: 'Rotate / Delete / Extract',
              shortLabel: 'Edit Pages',
              icon: Layers,
            },
            {
              id: 'split',
              label: 'Split PDF',
              shortLabel: 'Split PDF',
              icon: SquareSplitHorizontal,
            },
            {
              id: 'watermark',
              label: 'Add Watermark',
              shortLabel: 'Add Watermark',
              icon: Droplets,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTool === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTool(tab.id)}
              className={[
                'inline-flex items-center justify-center gap-1.5 sm:gap-2 rounded-xl px-2.5 sm:px-3 py-2.5 text-xs sm:text-sm font-semibold transition-all cursor-pointer',
                active
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800',
              ].join(' ')}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="hidden md:inline truncate">{tab.label}</span>
              <span className="md:hidden whitespace-nowrap">{tab.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* ===================== 1. MERGE PDFs ===================== */}
      {subTool === 'merge' && (
        <div className="space-y-5">
          <DropZone
            accept="application/pdf,.pdf"
            multiple
            compact={mergeList.length > 0}
            onFiles={handleAddMergeFiles}
            title={
              mergeList.length > 0
                ? 'Add more PDFs to merge'
                : 'Drop PDF files here to merge into one document'
            }
            subtitle="Combine multiple PDFs in any order, or specify optional page subsets like 1-3, 5 per file."
          />

          {mergeError && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300">
              {mergeError}
            </div>
          )}

          {mergeList.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold">
                    PDF Queue ({mergeList.length} file{mergeList.length === 1 ? '' : 's'})
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setMergeList([]);
                      setMergeResult(null);
                    }}
                    className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                  >
                    Clear all
                  </button>
                </div>

                <div className="space-y-2.5">
                  {mergeList.map((item, idx) => (
                    <div
                      key={item.id}
                      draggable
                      onDragStart={() => setMergeDragIdx(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (mergeDragIdx !== null) moveMergeItem(mergeDragIdx, idx);
                        setMergeDragIdx(null);
                      }}
                      onDragEnd={() => setMergeDragIdx(null)}
                      className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 p-3"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <GripVertical className="w-4 h-4 text-slate-400 shrink-0 cursor-grab" />
                        <div className="w-10 h-12 rounded-md border border-slate-200 dark:border-slate-800 bg-white overflow-hidden shrink-0 flex items-center justify-center">
                          {item.thumbnailUrl ? (
                            <img
                              src={item.thumbnailUrl}
                              alt=""
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <FileText className="w-4 h-4 text-slate-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold truncate">{item.file.name}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {item.pageCount} page{item.pageCount === 1 ? '' : 's'} •{' '}
                            {formatBytes(item.file.size)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={item.pageRange}
                          onChange={(e) => {
                            const val = e.target.value;
                            setMergeList((prev) =>
                              prev.map((m) =>
                                m.id === item.id ? { ...m, pageRange: val } : m,
                              ),
                            );
                            setMergeResult(null);
                          }}
                          placeholder="All pages (e.g. 1-3)"
                          aria-label={`Page range for ${item.file.name}`}
                          className="w-36 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveMergeItem(idx, idx - 1)}
                          title="Move up"
                          className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === mergeList.length - 1}
                          onClick={() => moveMergeItem(idx, idx + 1)}
                          title="Move down"
                          className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMergeList((prev) => prev.filter((m) => m.id !== item.id));
                            setMergeResult(null);
                          }}
                          title="Remove"
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-950/40 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4 h-fit">
                <h3 className="text-sm font-semibold">Merge Output</h3>
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Output Filename
                  </span>
                  <input
                    type="text"
                    value={mergeFilename}
                    onChange={(e) => {
                      setMergeFilename(e.target.value);
                      setMergeResult(null);
                    }}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </label>

                {mergeResult && (
                  <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {mergeResult.pageCount} pages
                    </span>
                    <span className="font-semibold">
                      {formatBytes(mergeResult.blob.size)}
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={mergeBusy}
                  onClick={() => void handleMergeExport(false)}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-semibold shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {mergeBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  Merge & Download PDF
                </button>

                <button
                  type="button"
                  disabled={mergeBusy}
                  onClick={() => void handleMergeExport(true)}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-4 py-2.5 text-sm font-medium cursor-pointer disabled:opacity-50"
                >
                  <Minimize2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Merge & Compress
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================== 2. ROTATE / DELETE / EXTRACT PAGES ===================== */}
      {subTool === 'pages' && (
        <div className="space-y-5">
          <DropZone
            accept="application/pdf,.pdf"
            multiple={false}
            compact={Boolean(pagesFile)}
            onFiles={handleLoadPagesPdf}
            title={
              pagesFile
                ? `Loaded: ${pagesFile.name} (drop another PDF to switch)`
                : 'Drop a PDF to rotate, delete, or extract pages'
            }
            subtitle="Visually preview every page, rotate 90°, delete unwanted pages, or extract selected pages into a new PDF."
          />

          {pagesError && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300">
              {pagesError}
            </div>
          )}

          {pagesLoading && (
            <div className="flex items-center gap-2 text-xs font-medium text-blue-600 dark:text-blue-400">
              <Loader2 className="w-4 h-4 animate-spin" />
              Rendering page thumbnails...
            </div>
          )}

          {pageCards.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-4">
              {/* Bulk Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setPageCards((prev) => prev.map((c) => ({ ...c, selected: true })))
                    }
                    className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPageCards((prev) => prev.map((c) => ({ ...c, selected: false })))
                    }
                    className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Clear Selection
                  </button>
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={rangeSelectInput}
                      onChange={(e) => setRangeSelectInput(e.target.value)}
                      placeholder="e.g. 1-3, 5"
                      className="w-28 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <button
                      type="button"
                      onClick={handleSelectByRange}
                      className="rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-2.5 py-1.5 text-xs font-medium cursor-pointer"
                    >
                      Select Range
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => rotateSelectedPages(270)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {selectedCount > 0 ? 'Rotate Selected -90°' : 'Rotate All -90°'}
                  </button>
                  <button
                    type="button"
                    onClick={() => rotateSelectedPages(90)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    {selectedCount > 0 ? 'Rotate Selected +90°' : 'Rotate All +90°'}
                  </button>
                  {selectedCount > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => applyDeleteToSelected(true)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 px-2.5 py-1.5 text-xs font-medium hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Selected ({selectedCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => applyDeleteToSelected(false)}
                        className="rounded-lg border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 px-2.5 py-1.5 text-xs font-medium hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                      >
                        Restore Selected
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Pages Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
                {pageCards.map((card) => (
                  <div
                    key={card.index}
                    onClick={() =>
                      setPageCards((prev) =>
                        prev.map((c) =>
                          c.index === card.index ? { ...c, selected: !c.selected } : c,
                        ),
                      )
                    }
                    className={[
                      'relative flex flex-col rounded-xl border p-2 transition-all cursor-pointer select-none',
                      card.deleted
                        ? 'border-rose-300 dark:border-rose-800 bg-rose-50/40 dark:bg-rose-950/20 opacity-60'
                        : card.selected
                          ? 'border-blue-500 ring-2 ring-blue-500/25 bg-blue-50/40 dark:bg-blue-950/30'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 hover:border-slate-300 dark:hover:border-slate-700',
                    ].join(' ')}
                  >
                    <div className="flex items-center justify-between mb-1.5 text-xs">
                      <span className="inline-flex items-center gap-1 font-semibold">
                        {card.selected ? (
                          <CheckSquare className="w-3.5 h-3.5 text-blue-600" />
                        ) : (
                          <Square className="w-3.5 h-3.5 text-slate-400" />
                        )}
                        Page {card.index + 1}
                      </span>
                      {card.rotation !== 0 && (
                        <span className="text-[10px] font-semibold text-blue-600 dark:text-blue-400">
                          {card.rotation}°
                        </span>
                      )}
                    </div>

                    <div className="relative aspect-[3/4] rounded-lg bg-white overflow-hidden flex items-center justify-center border border-slate-200/70 dark:border-slate-800">
                      {card.thumbnailUrl ? (
                        <img
                          src={card.thumbnailUrl}
                          alt={`Page ${card.index + 1}`}
                          style={{ transform: `rotate(${card.rotation}deg)` }}
                          className="max-w-full max-h-full object-contain transition-transform duration-150"
                        />
                      ) : (
                        <Loader2 className="w-4 h-4 animate-spin text-slate-400" />
                      )}
                      {card.deleted && (
                        <span className="absolute inset-x-2 top-1/2 -translate-y-1/2 rounded-md bg-rose-600/90 py-1 text-center text-[11px] font-bold text-white">
                          Deleted
                        </span>
                      )}
                    </div>

                    <div
                      className="mt-2 flex items-center justify-between"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setPageCards((prev) =>
                            prev.map((c) =>
                              c.index === card.index
                                ? {
                                    ...c,
                                    rotation: ((c.rotation + 90) % 360) as
                                      | 0
                                      | 90
                                      | 180
                                      | 270,
                                  }
                                : c,
                            ),
                          );
                          setPagesResult(null);
                        }}
                        title="Rotate 90°"
                        className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPageCards((prev) =>
                            prev.map((c) =>
                              c.index === card.index ? { ...c, deleted: !c.deleted } : c,
                            ),
                          );
                          setPagesResult(null);
                        }}
                        title={card.deleted ? 'Restore page' : 'Delete page'}
                        className={[
                          'px-2 py-1 rounded-lg text-[11px] font-semibold cursor-pointer',
                          card.deleted
                            ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300'
                            : 'text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/40',
                        ].join(' ')}
                      >
                        {card.deleted ? 'Restore' : 'Delete'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Export Footer */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Keeping <span className="font-semibold text-slate-800 dark:text-slate-200">{activeCount}</span>{' '}
                  of {pageCards.length} pages
                  {selectedCount > 0 ? ` • ${selectedCount} selected for extraction` : ''}
                  {pagesResult && (
                    <span className="ml-2 text-emerald-600 dark:text-emerald-400 font-semibold">
                      • Ready ({pagesResult.pageCount}p, {formatBytes(pagesResult.blob.size)})
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={pagesBusy || selectedCount === 0}
                    onClick={() => void handleExportPages('extract', false)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-3.5 py-2 text-xs font-semibold cursor-pointer disabled:opacity-40"
                  >
                    <Scissors className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    Extract Selected ({selectedCount})
                  </button>

                  <button
                    type="button"
                    disabled={pagesBusy || activeCount === 0}
                    onClick={() => void handleExportPages('edited', true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-3.5 py-2 text-xs font-medium cursor-pointer disabled:opacity-40"
                  >
                    <Minimize2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    Save & Compress
                  </button>

                  <button
                    type="button"
                    disabled={pagesBusy || activeCount === 0}
                    onClick={() => void handleExportPages('edited', false)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 text-xs font-semibold shadow-xs cursor-pointer disabled:opacity-40"
                  >
                    {pagesBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    Save Edited PDF ({activeCount}p)
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================== 3. SPLIT PDF ===================== */}
      {subTool === 'split' && (
        <div className="space-y-5">
          <DropZone
            accept="application/pdf,.pdf"
            multiple={false}
            compact={Boolean(splitFile)}
            onFiles={handleLoadSplitPdf}
            title={
              splitFile
                ? `Loaded: ${splitFile.name} (${splitPageCount} pages)`
                : 'Drop a PDF here to split into multiple files'
            }
            subtitle="Split every page individually, every N pages, or by custom page ranges."
          />

          {splitError && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300">
              {splitError}
            </div>
          )}

          {splitFile && splitBytes && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4 max-w-2xl">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold">{splitFile.name}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {splitPageCount} page{splitPageCount === 1 ? '' : 's'} •{' '}
                    {formatBytes(splitFile.size)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(
                  [
                    { id: 'every', label: 'Every Page', hint: `${splitPageCount} single-page PDFs` },
                    { id: 'fixed', label: 'Every N Pages', hint: 'Equal-sized chunks' },
                    { id: 'ranges', label: 'Custom Ranges', hint: 'e.g. 1-3, 4-6' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSplitMode(m.id);
                      setSplitError(null);
                      setSplitSummary(null);
                    }}
                    className={[
                      'rounded-xl border p-3 text-left transition-colors cursor-pointer',
                      splitMode === m.id
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40'
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800',
                    ].join(' ')}
                  >
                    <p className="text-xs font-semibold">{m.label}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {m.hint}
                    </p>
                  </button>
                ))}
              </div>

              {splitMode === 'fixed' && (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Pages per split file
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, splitPageCount)}
                    value={splitEveryN}
                    onChange={(e) => setSplitEveryN(Math.max(1, Number(e.target.value) || 1))}
                    className="w-36 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </label>
              )}

              {splitMode === 'ranges' && (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Comma-separated page ranges (1–{splitPageCount})
                  </span>
                  <input
                    type="text"
                    value={splitRangesExpr}
                    onChange={(e) => setSplitRangesExpr(e.target.value)}
                    placeholder="1-2, 3-5"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </label>
              )}

              {splitSummary && (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  {splitSummary}
                </div>
              )}

              <button
                type="button"
                disabled={splitBusy}
                onClick={handleExecuteSplit}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 text-sm font-semibold shadow-sm cursor-pointer disabled:opacity-50"
              >
                {splitBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Archive className="w-4 h-4" />
                )}
                Split PDF & Download
              </button>
            </div>
          )}
        </div>
      )}

      {/* ===================== 4. ADD WATERMARK ===================== */}
      {subTool === 'watermark' && (
        <div className="space-y-5">
          <DropZone
            accept="application/pdf,.pdf"
            multiple={false}
            compact={Boolean(wmFile)}
            onFiles={handleLoadWatermarkPdf}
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
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Controls */}
              <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4 h-fit">
                <h3 className="text-sm font-semibold">Watermark Settings</h3>

                <label className="block space-y-1">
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
                        { id: 'center', label: 'Horizontal Center' },
                        { id: 'tiled', label: 'Tiled Grid' },
                        { id: 'footer', label: 'Footer Corner' },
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

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500 dark:text-slate-400">Font Size</span>
                    <span className="font-semibold">{wmFontSize} pt</span>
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

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500 dark:text-slate-400">Opacity</span>
                    <span className="font-semibold">{Math.round(wmOpacity * 100)}%</span>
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

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Apply to Pages (leave blank for all)
                  </span>
                  <input
                    type="text"
                    value={wmRange}
                    onChange={(e) => {
                      setWmRange(e.target.value);
                      setWmResult(null);
                    }}
                    placeholder={`All pages (or e.g. 1-${wmPageCount})`}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                  />
                </label>

                {wmResult && (
                  <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
                    <span>Watermarked {wmResult.watermarkedPages} page(s)</span>
                    <span className="font-semibold">{formatBytes(wmResult.blob.size)}</span>
                  </div>
                )}

                <div className="space-y-2 pt-2">
                  <button
                    type="button"
                    disabled={wmBusy}
                    onClick={() => void handleApplyWatermark(false)}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-semibold shadow-sm cursor-pointer disabled:opacity-50"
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
                    disabled={wmBusy}
                    onClick={() => void handleApplyWatermark(true)}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-4 py-2.5 text-sm font-medium cursor-pointer disabled:opacity-50"
                  >
                    <Minimize2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    Apply & Compress
                  </button>
                </div>
              </div>

              {/* Live Preview */}
              <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden flex flex-col">
                <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                  <h4 className="text-sm font-semibold">Live Watermark Preview</h4>
                  {wmPageCount > 1 && (
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        disabled={wmPreviewPage <= 1}
                        onClick={() => void loadWatermarkPreviewPage(wmFile, wmPreviewPage - 1)}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                      >
                        Prev
                      </button>
                      <span>
                        Page {wmPreviewPage} / {wmPageCount}
                      </span>
                      <button
                        type="button"
                        disabled={wmPreviewPage >= wmPageCount}
                        onClick={() => void loadWatermarkPreviewPage(wmFile, wmPreviewPage + 1)}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                      >
                        Next
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex-1 min-h-[420px] bg-slate-100 dark:bg-slate-950 p-4 flex items-center justify-center">
                  {wmPreviewData ? (
                    <div className="relative inline-block shadow-md bg-white overflow-hidden max-w-full">
                      <img
                        src={wmPreviewData.dataUrl}
                        alt={`Page ${wmPreviewPage} preview`}
                        className="max-h-[520px] w-auto block"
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
                    <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
