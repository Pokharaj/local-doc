import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  CheckSquare,
  Download,
  GripVertical,
  Loader2,
  Minimize2,
  RotateCcw,
  RotateCw,
  Scissors,
  Square,
  Trash2,
} from 'lucide-react';
import type { ToolWorkspaceProps } from '../types';
import { downloadBlob, formatBytes, replaceExtension } from '../utils/format';
import {
  exportEditedPdfPages,
  parsePageRangeExpression,
  renderAllPdfThumbnails,
} from '../utils/pdfEdit';
import { DropZone } from './DropZone';
import { ToolLayout } from './ToolLayout';

interface PageCardState {
  index: number; // 0-based original source page index
  thumbnailUrl: string;
  rotation: 0 | 90 | 180 | 270;
  deleted: boolean;
  selected: boolean;
}

const isPdfFile = (file: File) =>
  file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

export const OrganizePagesTool: React.FC<ToolWorkspaceProps> = ({
  initialFiles,
  onConsumeInitialFiles,
  onBackHome,
  onSwitchTool,
  onOpenCommandPalette,
  onNotify,
}) => {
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

  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const handleLoadPagesPdf = useCallback(
    async (files: File[]) => {
      const file = files.find(isPdfFile);
      if (!file) {
        const msg = 'Please select a valid PDF file.';
        setPagesError(msg);
        onNotify(msg, 'error');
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

        const { thumbnails } = await renderAllPdfThumbnails(
          file,
          0.32,
          (num, total, url) => {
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
          },
        );

        if (thumbnails.length === 0) {
          const msg = 'This PDF has no pages.';
          setPagesError(msg);
          onNotify(msg, 'error');
        } else {
          onNotify(`Loaded ${thumbnails.length} pages from "${file.name}".`, 'info');
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not render PDF pages. If locked, unlock it first.';
        setPagesError(msg);
        onNotify(msg, 'error');
      } finally {
        setPagesLoading(false);
      }
    },
    [onNotify],
  );

  useEffect(() => {
    if (!initialFiles || initialFiles.length === 0) return;
    const pdf = initialFiles.find(isPdfFile);
    onConsumeInitialFiles?.();
    if (!pdf) {
      onNotify('Organize Pages accepts PDF files only.', 'error');
      return;
    }
    void handleLoadPagesPdf([pdf]);
  }, [initialFiles, onConsumeInitialFiles, onNotify, handleLoadPagesPdf]);

  const movePageCard = (from: number, to: number) => {
    if (from === to || to < 0 || to >= pageCards.length) return;
    setPageCards((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    setPagesResult(null);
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
        prev.map((c, pos) => ({ ...c, selected: indices.has(pos) })),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid page range.';
      setPagesError(msg);
      onNotify(msg, 'error');
    }
  };

  const handleResetOrderAndEdits = () => {
    setPageCards((prev) =>
      [...prev]
        .sort((a, b) => a.index - b.index)
        .map((c) => ({ ...c, rotation: 0, deleted: false, selected: false })),
    );
    setPagesResult(null);
    onNotify('Reset page order and edits.', 'info');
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
      const blob = new Blob([res.bytes as BlobPart], { type: 'application/pdf' });
      const outName = replaceExtension(
        pagesFile.name,
        mode === 'extract' ? '-extracted.pdf' : '-edited.pdf',
      );
      setPagesResult({ blob, name: outName, pageCount: res.pageCount });
      if (sendToCompress) {
        onNotify(`Exported ${res.pageCount} pages — opening in Compress.`, 'success');
        onSwitchTool('compress', [
          new File([blob], outName, { type: 'application/pdf' }),
        ]);
      } else {
        downloadBlob(blob, outName);
        onNotify(
          `${mode === 'extract' ? 'Extracted' : 'Saved'} ${res.pageCount} pages to ${outName}.`,
          'success',
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to export PDF.';
      setPagesError(msg);
      onNotify(msg, 'error');
    } finally {
      setPagesBusy(false);
    }
  };

  const selectedCount = pageCards.filter((c) => c.selected).length;
  const activeCount = pageCards.filter((c) => !c.deleted).length;
  const isReordered = pageCards.some((c, idx) => c.index !== idx);

  const inspector = (
    <>
      {pagesFile && pageCards.length > 0 ? (
        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3 space-y-1.5">
          <div className="flex items-center justify-between text-xs gap-2">
            <span className="text-slate-500 dark:text-slate-400 shrink-0">Document</span>
            <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
              {pagesFile.name}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">Active Pages</span>
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {activeCount} / {pageCards.length}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">Selected</span>
            <span className="font-semibold text-blue-600 dark:text-blue-400">
              {selectedCount}
            </span>
          </div>
        </div>
      ) : (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Drop a PDF to reorder pages by dragging, rotate, delete, or extract subsets.
        </p>
      )}

      {/* Range Selection */}
      <div className="space-y-2">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
          Select by Range
        </span>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={rangeSelectInput}
            onChange={(e) => setRangeSelectInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSelectByRange();
            }}
            disabled={pageCards.length === 0}
            placeholder="e.g. 1-3, 5"
            className="flex-1 min-w-0 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
          />
          <button
            type="button"
            disabled={pageCards.length === 0}
            onClick={handleSelectByRange}
            className="rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-3 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-45"
          >
            Select
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={pageCards.length === 0}
            onClick={() =>
              setPageCards((prev) => prev.map((c) => ({ ...c, selected: true })))
            }
            className="rounded-xl border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-45"
          >
            Select All
          </button>
          <button
            type="button"
            disabled={pageCards.length === 0 || selectedCount === 0}
            onClick={() =>
              setPageCards((prev) => prev.map((c) => ({ ...c, selected: false })))
            }
            className="rounded-xl border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-45"
          >
            Clear
          </button>
        </div>
      </div>

      {/* Bulk Rotate */}
      <div className="space-y-2">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
          {selectedCount > 0 ? `Rotate Selected (${selectedCount})` : 'Rotate All Pages'}
        </span>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={pageCards.length === 0}
            onClick={() => rotateSelectedPages(270)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-45"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            -90°
          </button>
          <button
            type="button"
            disabled={pageCards.length === 0}
            onClick={() => rotateSelectedPages(90)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-45"
          >
            <RotateCw className="w-3.5 h-3.5" />
            +90°
          </button>
        </div>
      </div>

      {/* Bulk Delete / Restore */}
      <div className="space-y-2">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
          Delete / Restore Selected
        </span>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={() => applyDeleteToSelected(true)}
            className="inline-flex items-center justify-center gap-1 rounded-xl border border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 px-2.5 py-2 text-xs font-medium hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer disabled:opacity-40"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete ({selectedCount})
          </button>
          <button
            type="button"
            disabled={selectedCount === 0}
            onClick={() => applyDeleteToSelected(false)}
            className="rounded-xl border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 px-2.5 py-2 text-xs font-medium hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer disabled:opacity-40"
          >
            Restore
          </button>
        </div>
      </div>

      {pagesResult && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-3 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            {pagesResult.pageCount} pages ready
          </span>
          <span className="font-semibold">{formatBytes(pagesResult.blob.size)}</span>
        </div>
      )}
    </>
  );

  const inspectorFooter = (
    <div className="space-y-2">
      <button
        type="button"
        disabled={pagesBusy || activeCount === 0}
        onClick={() => void handleExportPages('edited', false)}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
      >
        {pagesBusy ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Download className="w-4 h-4" />
        )}
        Save Edited PDF {activeCount > 0 ? `(${activeCount}p)` : ''}
      </button>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={pagesBusy || selectedCount === 0}
          onClick={() => void handleExportPages('extract', false)}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <Scissors className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
          Extract ({selectedCount})
        </button>

        <button
          type="button"
          disabled={pagesBusy || activeCount === 0}
          onClick={() => void handleExportPages('edited', true)}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <Minimize2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
          Save & Compress
        </button>
      </div>
    </div>
  );

  const inspectorSummary =
    pageCards.length > 0 ? `${activeCount}/${pageCards.length} pages` : 'No PDF';

  return (
    <ToolLayout
      toolId="organize-pages"
      onBackHome={onBackHome}
      onOpenCommandPalette={onOpenCommandPalette}
      inspector={inspector}
      inspectorTitle="Page Actions"
      inspectorFooter={inspectorFooter}
      inspectorSummary={inspectorSummary}
    >
      <div className="space-y-5">
        <DropZone
          accept="application/pdf,.pdf"
          multiple={false}
          compact={Boolean(pagesFile)}
          onFiles={(files) => void handleLoadPagesPdf(files)}
          title={
            pagesFile
              ? `Loaded: ${pagesFile.name} (drop another PDF to switch)`
              : 'Drop a PDF to reorder, rotate, delete, or extract pages'
          }
          subtitle="Drag page cards to reorder visually, click to select, rotate 90°, or mark pages for deletion."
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
          <div className="rounded-2xl ld-surface p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-slate-800">
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  Drag cards to reorder • Keeping{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {activeCount}
                  </strong>{' '}
                  of {pageCards.length} pages
                </span>
                {selectedCount > 0 && (
                  <span className="font-semibold text-blue-600 dark:text-blue-400">
                    • {selectedCount} selected
                  </span>
                )}
              </div>

              {(isReordered ||
                pageCards.some((c) => c.rotation !== 0 || c.deleted)) && (
                <button
                  type="button"
                  onClick={handleResetOrderAndEdits}
                  className="text-xs font-medium text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                >
                  Reset edits
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3.5">
              {pageCards.map((card, posIdx) => (
                <div
                  key={card.index}
                  draggable
                  onDragStart={(e) => {
                    setDragIdx(posIdx);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragOverIdx !== posIdx) setDragOverIdx(posIdx);
                  }}
                  onDragLeave={() => {
                    if (dragOverIdx === posIdx) setDragOverIdx(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragIdx !== null) movePageCard(dragIdx, posIdx);
                    setDragIdx(null);
                    setDragOverIdx(null);
                  }}
                  onDragEnd={() => {
                    setDragIdx(null);
                    setDragOverIdx(null);
                  }}
                  onClick={() =>
                    setPageCards((prev) =>
                      prev.map((c) =>
                        c.index === card.index ? { ...c, selected: !c.selected } : c,
                      ),
                    )
                  }
                  className={[
                    'relative flex flex-col rounded-xl border p-2 transition-all cursor-pointer select-none',
                    dragOverIdx === posIdx && dragIdx !== posIdx
                      ? 'border-blue-500 ring-2 ring-blue-500/40 bg-blue-50/70 dark:bg-blue-950/40 scale-[1.02]'
                      : card.deleted
                        ? 'border-rose-300 dark:border-rose-800 bg-rose-50/40 dark:bg-rose-950/20 opacity-60'
                        : card.selected
                          ? 'border-blue-500 ring-2 ring-blue-500/25 bg-blue-50/40 dark:bg-blue-950/30'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 hover:border-slate-300 dark:hover:border-slate-700',
                    dragIdx === posIdx ? 'opacity-50' : '',
                  ].join(' ')}
                >
                  <div className="flex items-center justify-between mb-1.5 text-xs gap-1">
                    <span className="inline-flex items-center gap-1 font-semibold truncate">
                      {card.selected ? (
                        <CheckSquare className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      ) : (
                        <Square className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      )}
                      <span>
                        {posIdx !== card.index
                          ? `#${posIdx + 1} (p.${card.index + 1})`
                          : `Page ${card.index + 1}`}
                      </span>
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {card.rotation !== 0 && (
                        <span className="text-[10px] font-semibold text-blue-600 dark:text-blue-400">
                          {card.rotation}°
                        </span>
                      )}
                      <GripVertical className="w-3.5 h-3.5 text-slate-400 cursor-grab" />
                    </div>
                  </div>

                  <div className="relative aspect-[3/4] rounded-lg bg-white overflow-hidden flex items-center justify-center border border-slate-200/70 dark:border-slate-800">
                    {card.thumbnailUrl ? (
                      <img
                        src={card.thumbnailUrl}
                        alt={`Page ${card.index + 1}`}
                        draggable={false}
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
          </div>
        )}
      </div>
    </ToolLayout>
  );
};
