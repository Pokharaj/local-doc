import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  FilePlus2,
  FileText,
  GripVertical,
  Loader2,
  Minimize2,
  SquareSplitHorizontal,
  Trash2,
} from 'lucide-react';
import type { ToolWorkspaceProps } from '../types';
import {
  createUid,
  downloadAsZip,
  downloadBlob,
  formatBytes,
  sanitizePdfFilename,
} from '../utils/format';
import { renderPdfInfoAndThumbnail } from '../utils/pdf';
import {
  buildSplitPlan,
  mergePdfSources,
  splitPdfByPlan,
} from '../utils/pdfEdit';
import { DropZone } from './DropZone';
import { ToolLayout } from './ToolLayout';

type MergeSplitMode = 'merge' | 'split';

interface MergeQueueItem {
  id: string;
  file: File;
  bytes: Uint8Array;
  pageCount: number;
  thumbnailUrl: string | null;
  pageRange: string;
}

const isPdfFile = (file: File) =>
  file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

export const MergeSplitTool: React.FC<ToolWorkspaceProps> = ({
  initialFiles,
  onConsumeInitialFiles,
  onBackHome,
  onSwitchTool,
  onOpenCommandPalette,
  onNotify,
}) => {
  const [mode, setMode] = useState<MergeSplitMode>('merge');

  // --- Merge State ---
  const [mergeList, setMergeList] = useState<MergeQueueItem[]>([]);
  const [mergeDragIdx, setMergeDragIdx] = useState<number | null>(null);
  const [mergeDragOverIdx, setMergeDragOverIdx] = useState<number | null>(null);
  const [mergeFilename, setMergeFilename] = useState('merged-document');
  const [mergeBusy, setMergeBusy] = useState(false);
  const [mergeError, setMergeError] = useState<string | null>(null);
  const [mergeResult, setMergeResult] = useState<{
    blob: Blob;
    name: string;
    pageCount: number;
  } | null>(null);

  // --- Split State ---
  const [splitFile, setSplitFile] = useState<File | null>(null);
  const [splitBytes, setSplitBytes] = useState<Uint8Array | null>(null);
  const [splitPageCount, setSplitPageCount] = useState(0);
  const [splitThumbnail, setSplitThumbnail] = useState<string | null>(null);
  const [splitMode, setSplitMode] = useState<'every' | 'fixed' | 'ranges'>('fixed');
  const [splitEveryN, setSplitEveryN] = useState(2);
  const [splitRangesExpr, setSplitRangesExpr] = useState('1-2, 3-4');
  const [splitBusy, setSplitBusy] = useState(false);
  const [splitError, setSplitError] = useState<string | null>(null);
  const [splitSummary, setSplitSummary] = useState<string | null>(null);

  const modeRef = useRef<MergeSplitMode>(mode);
  modeRef.current = mode;

  const handleAddMergeFiles = useCallback(
    async (files: File[]) => {
      setMergeError(null);
      setMergeResult(null);
      const pdfs = files.filter(isPdfFile);
      if (pdfs.length === 0) {
        const msg = 'Please drop valid PDF files.';
        setMergeError(msg);
        onNotify(msg, 'error');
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
          const msg = `Could not read "${file.name}". Ensure it is an unencrypted PDF.`;
          setMergeError(msg);
          onNotify(msg, 'error');
        }
      }
      if (added.length > 0) {
        setMergeList((prev) => [...prev, ...added]);
        onNotify(
          `Added ${added.length} PDF${added.length === 1 ? '' : 's'} to merge queue.`,
          'info',
        );
      }
    },
    [onNotify],
  );

  const handleLoadSplitPdf = useCallback(
    async (files: File[]) => {
      const file = files.find(isPdfFile);
      if (!file) {
        const msg = 'Please select a valid PDF file.';
        setSplitError(msg);
        onNotify(msg, 'error');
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
        setSplitThumbnail(info.thumbnailUrl);
        if (info.pageCount >= 2) {
          const mid = Math.ceil(info.pageCount / 2);
          setSplitRangesExpr(`1-${mid}, ${mid + 1}-${info.pageCount}`);
        } else {
          setSplitRangesExpr('1');
        }
        onNotify(`Loaded "${file.name}" (${info.pageCount} pages).`, 'info');
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Could not read PDF for splitting.';
        setSplitError(msg);
        onNotify(msg, 'error');
      }
    },
    [onNotify],
  );

  useEffect(() => {
    if (!initialFiles || initialFiles.length === 0) return;
    const pdfs = initialFiles.filter(isPdfFile);
    onConsumeInitialFiles?.();
    if (pdfs.length === 0) {
      onNotify('Merge & Split accepts PDF files only.', 'error');
      return;
    }
    if (modeRef.current === 'split' && pdfs.length === 1) {
      void handleLoadSplitPdf(pdfs);
    } else {
      setMode('merge');
      void handleAddMergeFiles(pdfs);
    }
  }, [initialFiles, onConsumeInitialFiles, onNotify, handleAddMergeFiles, handleLoadSplitPdf]);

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
      const blob = new Blob([merged.bytes as BlobPart], { type: 'application/pdf' });
      const name = sanitizePdfFilename(mergeFilename, 'merged-document');
      setMergeResult({ blob, name, pageCount: merged.pageCount });
      if (sendToCompress) {
        onNotify(`Merged ${merged.pageCount} pages — opening in Compress.`, 'success');
        onSwitchTool('compress', [new File([blob], name, { type: 'application/pdf' })]);
      } else {
        downloadBlob(blob, name);
        onNotify(`Merged ${merged.pageCount} pages into ${name}.`, 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to merge PDFs.';
      setMergeError(msg);
      onNotify(msg, 'error');
    } finally {
      setMergeBusy(false);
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
        downloadBlob(
          new Blob([parts[0].bytes as BlobPart], { type: 'application/pdf' }),
          name,
        );
        const msg = `Exported 1 PDF (${parts[0].pageCount} pages).`;
        setSplitSummary(msg);
        onNotify(msg, 'success');
      } else {
        await downloadAsZip(
          parts.map((p) => ({
            name: `${baseStem}-${p.label}.pdf`,
            blob: new Blob([p.bytes as BlobPart], { type: 'application/pdf' }),
          })),
          `${baseStem}-split.zip`,
        );
        const msg = `Created ${parts.length} PDF files inside ${baseStem}-split.zip.`;
        setSplitSummary(msg);
        onNotify(msg, 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Split failed.';
      setSplitError(msg);
      onNotify(msg, 'error');
    } finally {
      setSplitBusy(false);
    }
  };

  const totalMergeSourcePages = mergeList.reduce((sum, item) => sum + item.pageCount, 0);
  const estimatedSplitChunks =
    splitPageCount <= 0
      ? 0
      : splitMode === 'every'
        ? splitPageCount
        : splitMode === 'fixed'
          ? Math.ceil(splitPageCount / Math.max(1, splitEveryN))
          : splitRangesExpr
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean).length;

  const headerActions = (
    <div
      role="tablist"
      aria-label="Merge or Split mode"
      className="inline-flex items-center rounded-lg border border-slate-200/90 dark:border-slate-700/80 bg-slate-100/80 dark:bg-slate-800/80 p-0.5"
    >
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'merge'}
        onClick={() => setMode('merge')}
        className={[
          'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer',
          mode === 'merge'
            ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white',
        ].join(' ')}
      >
        <FilePlus2 className="w-3.5 h-3.5" />
        <span>Merge PDFs</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'split'}
        onClick={() => setMode('split')}
        className={[
          'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer',
          mode === 'split'
            ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white',
        ].join(' ')}
      >
        <SquareSplitHorizontal className="w-3.5 h-3.5" />
        <span>Split PDF</span>
      </button>
    </div>
  );

  const inspector =
    mode === 'merge' ? (
      <>
        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">Files in Queue</span>
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {mergeList.length}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">Total Source Pages</span>
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {totalMergeSourcePages}
            </span>
          </div>
        </div>

        <label className="block space-y-1.5">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
            Output Filename
          </span>
          <input
            type="text"
            value={mergeFilename}
            onChange={(e) => {
              setMergeFilename(e.target.value);
              setMergeResult(null);
            }}
            placeholder="merged-document"
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </label>

        <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
          Drag rows in the queue to reorder documents, or specify optional page ranges like{' '}
          <span className="font-mono text-slate-700 dark:text-slate-300">1-3, 5</span> per file.
        </p>

        {mergeResult && (
          <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-3 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              {mergeResult.pageCount} pages ready
            </span>
            <span className="font-semibold">{formatBytes(mergeResult.blob.size)}</span>
          </div>
        )}
      </>
    ) : (
      <>
        {splitFile ? (
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3 space-y-1.5">
            <div className="flex items-center justify-between text-xs gap-2">
              <span className="text-slate-500 dark:text-slate-400 shrink-0">Document</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {splitFile.name}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">Total Pages</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {splitPageCount}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">Output Parts</span>
              <span className="font-semibold text-blue-600 dark:text-blue-400">
                {estimatedSplitChunks} file{estimatedSplitChunks === 1 ? '' : 's'}
              </span>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Drop a PDF on the left to configure split chunks and export.
          </p>
        )}

        {splitMode === 'every' && (
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950/60 p-3 text-xs text-slate-600 dark:text-slate-300">
            Exports every page as an individual PDF packaged into a single ZIP archive.
          </div>
        )}

        {splitMode === 'fixed' && (
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Pages per split file
            </span>
            <input
              type="number"
              min={1}
              max={Math.max(1, splitPageCount || 999)}
              value={splitEveryN}
              onChange={(e) => {
                setSplitEveryN(Math.max(1, Number(e.target.value) || 1));
                setSplitSummary(null);
              }}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </label>
        )}

        {splitMode === 'ranges' && (
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Comma-separated ranges {splitPageCount > 0 ? `(1–${splitPageCount})` : ''}
            </span>
            <input
              type="text"
              value={splitRangesExpr}
              onChange={(e) => {
                setSplitRangesExpr(e.target.value);
                setSplitSummary(null);
              }}
              placeholder="1-2, 3-5"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </label>
        )}

        {splitSummary && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            {splitSummary}
          </div>
        )}
      </>
    );

  const inspectorFooter =
    mode === 'merge' ? (
      <div className="space-y-2">
        <button
          type="button"
          disabled={mergeBusy || mergeList.length === 0}
          onClick={() => void handleMergeExport(false)}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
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
          disabled={mergeBusy || mergeList.length === 0}
          onClick={() => void handleMergeExport(true)}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-4 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <Minimize2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
          Merge & Compress
        </button>
      </div>
    ) : (
      <button
        type="button"
        disabled={splitBusy || !splitFile || !splitBytes}
        onClick={() => void handleExecuteSplit()}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
      >
        {splitBusy ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Archive className="w-4 h-4" />
        )}
        Split PDF & Download
      </button>
    );

  const inspectorSummary =
    mode === 'merge'
      ? mergeList.length > 0
        ? `${mergeList.length} file${mergeList.length === 1 ? '' : 's'}`
        : 'Empty'
      : splitFile
        ? `${splitPageCount}p`
        : 'No PDF';

  return (
    <ToolLayout
      toolId="merge-split"
      onBackHome={onBackHome}
      onOpenCommandPalette={onOpenCommandPalette}
      headerActions={headerActions}
      inspector={inspector}
      inspectorTitle={mode === 'merge' ? 'Merge Output' : 'Split Settings'}
      inspectorFooter={inspectorFooter}
      inspectorSummary={inspectorSummary}
    >
      {mode === 'merge' ? (
        <div className="space-y-5">
          <DropZone
            accept="application/pdf,.pdf"
            multiple
            compact={mergeList.length > 0}
            onFiles={(files) => void handleAddMergeFiles(files)}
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
            <div className="rounded-2xl ld-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  PDF Queue ({mergeList.length} file{mergeList.length === 1 ? '' : 's'})
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setMergeList([]);
                    setMergeResult(null);
                    setMergeError(null);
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
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (mergeDragOverIdx !== idx) setMergeDragOverIdx(idx);
                    }}
                    onDragLeave={() => {
                      if (mergeDragOverIdx === idx) setMergeDragOverIdx(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (mergeDragIdx !== null) moveMergeItem(mergeDragIdx, idx);
                      setMergeDragIdx(null);
                      setMergeDragOverIdx(null);
                    }}
                    onDragEnd={() => {
                      setMergeDragIdx(null);
                      setMergeDragOverIdx(null);
                    }}
                    className={[
                      'flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 rounded-xl border p-3 transition-all',
                      mergeDragOverIdx === idx && mergeDragIdx !== idx
                        ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30 ring-2 ring-blue-500/20'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60',
                      mergeDragIdx === idx ? 'opacity-60' : '',
                    ].join(' ')}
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

                    <div className="flex items-center gap-1.5">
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
          )}
        </div>
      ) : (
        <div className="space-y-5">
          <DropZone
            accept="application/pdf,.pdf"
            multiple={false}
            compact={Boolean(splitFile)}
            onFiles={(files) => void handleLoadSplitPdf(files)}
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
            <div className="rounded-2xl ld-surface p-5 space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-14 rounded-lg border border-slate-200 dark:border-slate-800 bg-white overflow-hidden shrink-0 flex items-center justify-center">
                    {splitThumbnail ? (
                      <img
                        src={splitThumbnail}
                        alt=""
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <FileText className="w-5 h-5 text-slate-400" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold truncate">{splitFile.name}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {splitPageCount} page{splitPageCount === 1 ? '' : 's'} •{' '}
                      {formatBytes(splitFile.size)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSplitFile(null);
                    setSplitBytes(null);
                    setSplitPageCount(0);
                    setSplitThumbnail(null);
                    setSplitSummary(null);
                    setSplitError(null);
                  }}
                  className="text-xs font-medium text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer shrink-0"
                >
                  Clear
                </button>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Split Mode
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {(
                    [
                      {
                        id: 'every',
                        label: 'Every Page',
                        hint: `${splitPageCount} single-page PDFs`,
                      },
                      {
                        id: 'fixed',
                        label: 'Every N Pages',
                        hint: 'Equal-sized chunks',
                      },
                      {
                        id: 'ranges',
                        label: 'Custom Ranges',
                        hint: 'e.g. 1-3, 4-6',
                      },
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
                        'rounded-xl border p-3.5 text-left transition-all cursor-pointer',
                        splitMode === m.id
                          ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-950/40 ring-2 ring-blue-500/20'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70',
                      ].join(' ')}
                    >
                      <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {m.label}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {m.hint}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </ToolLayout>
  );
};
