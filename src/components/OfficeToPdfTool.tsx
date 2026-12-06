import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Info,
  Loader2,
  Minimize2,
  Presentation,
  Trash2,
} from 'lucide-react';
import type { ToolWorkspaceProps } from '../types';
import {
  createUid,
  downloadAsZip,
  downloadBlob,
  formatBytes,
  replaceExtension,
} from '../utils/format';
import {
  classifyOfficeFile,
  exportDocxContainerToPdf,
  exportSlideNodesToPdf,
  exportSvgSlidesToPdf,
  OFFICE_ACCEPT_ATTR,
  parsePresentationFile,
  renderDocumentIntoElement,
  type ParsedPresentationDeck,
  type PptxSlideData,
} from '../utils/officeConverter';
import { DropZone } from './DropZone';
import { ToolLayout } from './ToolLayout';

interface OfficeQueueItem {
  id: string;
  file: File;
  kind: 'document' | 'presentation';
  extLabel: string;
  pdfBlob: Blob | null;
  pdfName: string;
  error: string | null;
}

const SlideCanvas: React.FC<{
  slide: PptxSlideData;
  aspectRatio: number;
  widthPx?: number;
}> = ({ slide, aspectRatio, widthPx = 880 }) => {
  const heightPx = Math.round(widthPx / Math.max(0.5, aspectRatio));
  const scaleFactor = widthPx / 960;

  return (
    <div
      style={{
        width: `${widthPx}px`,
        height: `${heightPx}px`,
        position: 'relative',
        overflow: 'hidden',
        backgroundColor: slide.backgroundColor || '#ffffff',
        backgroundImage: slide.backgroundGradient || undefined,
        color: '#111827',
        fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        boxSizing: 'border-box',
      }}
    >
      {slide.elements.map((el, idx) => {
        if (el.kind === 'image') {
          return (
            <img
              key={idx}
              src={el.dataUrl}
              alt=""
              style={{
                position: 'absolute',
                left: `${el.xPct}%`,
                top: `${el.yPct}%`,
                width: `${el.wPct}%`,
                height: `${el.hPct}%`,
                objectFit: 'contain',
              }}
            />
          );
        }

        if (el.kind === 'table') {
          return (
            <div
              key={idx}
              style={{
                position: 'absolute',
                left: `${el.xPct}%`,
                top: `${el.yPct}%`,
                width: `${el.wPct}%`,
                height: `${el.hPct}%`,
                overflow: 'hidden',
              }}
            >
              <table
                style={{
                  width: '100%',
                  height: '100%',
                  borderCollapse: 'collapse',
                  fontSize: `${Math.max(10, Math.round(12 * scaleFactor))}px`,
                }}
              >
                <tbody>
                  {el.rows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      {row.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          style={{
                            border: '1px solid #cbd5e1',
                            padding: `${Math.round(4 * scaleFactor)}px ${Math.round(6 * scaleFactor)}px`,
                            backgroundColor: cell.fillColor || (rIdx === 0 ? '#f1f5f9' : '#ffffff'),
                            color: cell.color || '#111827',
                            fontWeight: cell.bold || rIdx === 0 ? 700 : 400,
                            verticalAlign: 'middle',
                            whiteSpace: 'pre-wrap',
                          }}
                        >
                          {cell.text}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        const justifyContent =
          el.verticalAlign === 'middle'
            ? 'center'
            : el.verticalAlign === 'bottom'
              ? 'flex-end'
              : 'flex-start';

        return (
          <div
            key={idx}
            style={{
              position: 'absolute',
              left: `${el.xPct}%`,
              top: `${el.yPct}%`,
              width: `${el.wPct}%`,
              height: `${el.hPct}%`,
              backgroundColor: el.fillColor || 'transparent',
              border: el.strokeColor
                ? `${el.strokeWidthPx}px solid ${el.strokeColor}`
                : 'none',
              borderRadius: el.borderRadiusPct ? `${el.borderRadiusPct}%` : '0px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent,
              padding: `${Math.round(6 * scaleFactor)}px ${Math.round(10 * scaleFactor)}px`,
              boxSizing: 'border-box',
              overflow: 'hidden',
            }}
          >
            {el.paragraphs.map((p, pIdx) => (
              <div
                key={pIdx}
                style={{
                  textAlign: p.align,
                  marginBottom: `${Math.round(4 * scaleFactor)}px`,
                  lineHeight: 1.28,
                  wordBreak: 'break-word',
                }}
              >
                {p.bullet && (
                  <span
                    style={{
                      marginRight: `${Math.round(6 * scaleFactor)}px`,
                      fontSize: `${Math.max(10, Math.round((p.runs[0]?.fontSizePt || 14) * scaleFactor))}px`,
                      color: p.runs[0]?.color || '#111827',
                    }}
                  >
                    {p.bullet}
                  </span>
                )}
                {p.runs.map((run, rIdx) =>
                  run.text === '\n' ? (
                    <br key={rIdx} />
                  ) : (
                    <span
                      key={rIdx}
                      style={{
                        fontSize: `${Math.max(9, Math.round(run.fontSizePt * scaleFactor))}px`,
                        fontWeight: run.bold ? 700 : 400,
                        fontStyle: run.italic ? 'italic' : 'normal',
                        textDecoration: run.underline ? 'underline' : 'none',
                        color: run.color,
                      }}
                    >
                      {run.text}
                    </span>
                  ),
                )}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
};

export const OfficeToPdfTool: React.FC<ToolWorkspaceProps> = ({
  initialFiles,
  onConsumeInitialFiles,
  onBackHome,
  onSwitchTool,
  onOpenCommandPalette,
  onNotify,
}) => {
  const [queue, setQueue] = useState<OfficeQueueItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const [previewLoading, setPreviewLoading] = useState(false);
  const [deck, setDeck] = useState<ParsedPresentationDeck | null>(null);
  const [converting, setConverting] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);

  const docxBodyRef = useRef<HTMLDivElement>(null);
  const docxStyleRef = useRef<HTMLDivElement>(null);
  const pptxSlideRefs = useRef<Array<HTMLDivElement | null>>([]);
  const hiddenDocxBodyRef = useRef<HTMLDivElement>(null);
  const hiddenDocxStyleRef = useRef<HTMLDivElement>(null);
  const consumedFilesRef = useRef<File[] | null>(null);

  const activeItem = queue.find((item) => item.id === selectedId) ?? queue[0] ?? null;

  const handleFilesAdded = (files: File[], notifyLoaded = false) => {
    setWarning(null);
    const valid: OfficeQueueItem[] = [];
    const rejected: string[] = [];

    for (const file of files) {
      const classified = classifyOfficeFile(file.name);
      if (classified) {
        valid.push({
          id: createUid(),
          file,
          kind: classified.kind,
          extLabel: classified.extLabel,
          pdfBlob: null,
          pdfName: replaceExtension(file.name, '.pdf'),
          error: null,
        });
      } else {
        rejected.push(file.name);
      }
    }

    if (rejected.length > 0) {
      const msg = `Skipped unsupported file(s): ${rejected.join(', ')}. Supported: DOCX, DOC, ODT, RTF, MD, TXT, HTML, PPTX, PPT, ODP, PPSX.`;
      setWarning(msg);
      onNotify(msg, 'error');
    }

    if (valid.length > 0) {
      setQueue((prev) => [...prev, ...valid]);
      if (!selectedId) {
        setSelectedId(valid[0].id);
      }
      if (notifyLoaded) {
        onNotify(
          `Loaded ${valid.length} document${valid.length === 1 ? '' : 's'}.`,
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
    handleFilesAdded(initialFiles, true);
  }, [initialFiles, onConsumeInitialFiles]);

  // Render active item preview whenever activeItem changes
  useEffect(() => {
    let cancelled = false;
    const renderPreview = async () => {
      if (!activeItem) {
        setDeck(null);
        if (docxBodyRef.current) docxBodyRef.current.innerHTML = '';
        if (docxStyleRef.current) docxStyleRef.current.innerHTML = '';
        return;
      }

      setPreviewLoading(true);
      setDeck(null);
      try {
        if (activeItem.kind === 'document') {
          if (docxBodyRef.current && docxStyleRef.current) {
            await renderDocumentIntoElement(
              activeItem.file,
              docxBodyRef.current,
              docxStyleRef.current,
            );
          }
        } else {
          const parsedDeck = await parsePresentationFile(activeItem.file);
          if (!cancelled) {
            pptxSlideRefs.current = [];
            setDeck(parsedDeck);
          }
        }
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : 'Failed to parse document';
          setQueue((prev) =>
            prev.map((q) => (q.id === activeItem.id ? { ...q, error: msg } : q)),
          );
        }
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    };

    void renderPreview();
    return () => {
      cancelled = true;
    };
  }, [activeItem?.id]);

  const convertActiveItem = async (): Promise<Blob | null> => {
    if (!activeItem) return null;
    if (activeItem.pdfBlob) return activeItem.pdfBlob;

    setConverting(true);
    setProgressText('Preparing pages...');
    try {
      let pdfBytes: Uint8Array;
      if (activeItem.kind === 'document') {
        if (!docxBodyRef.current) throw new Error('Document preview not ready');
        pdfBytes = await exportDocxContainerToPdf(docxBodyRef.current, (c, t) =>
          setProgressText(`Rendering page ${c}/${t}...`),
        );
      } else {
        if (!deck) throw new Error('Slides not parsed yet');
        if (deck.mode === 'svg') {
          pdfBytes = await exportSvgSlidesToPdf(
            deck.svgSlides,
            deck.aspectRatio,
            (c, t) => setProgressText(`Rendering slide ${c}/${t}...`),
          );
        } else {
          const nodes = pptxSlideRefs.current.filter((n): n is HTMLDivElement => Boolean(n));
          if (nodes.length === 0) throw new Error('No slide elements to export');
          pdfBytes = await exportSlideNodesToPdf(nodes, deck.aspectRatio, (c, t) =>
            setProgressText(`Rendering slide ${c}/${t}...`),
          );
        }
      }

      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      setQueue((prev) =>
        prev.map((q) => (q.id === activeItem.id ? { ...q, pdfBlob: blob, error: null } : q)),
      );
      return blob;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'PDF conversion failed';
      setQueue((prev) =>
        prev.map((q) => (q.id === activeItem.id ? { ...q, error: msg } : q)),
      );
      onNotify(msg, 'error');
      return null;
    } finally {
      setConverting(false);
      setProgressText(null);
    }
  };

  const handleDownloadActive = async () => {
    if (!activeItem) return;
    const blob = await convertActiveItem();
    if (blob) {
      downloadBlob(blob, activeItem.pdfName);
      onNotify(`Exported ${activeItem.pdfName} (${formatBytes(blob.size)})`, 'success');
    }
  };

  const handleCompressActive = async () => {
    if (!activeItem) return;
    const blob = await convertActiveItem();
    if (blob) {
      onNotify(`Sending ${activeItem.pdfName} to Compressor...`, 'info');
      onSwitchTool('compress', [
        new File([blob], activeItem.pdfName, { type: 'application/pdf' }),
      ]);
    }
  };

  const handleConvertAllZip = async () => {
    if (queue.length === 0) return;
    setConverting(true);
    const entries: Array<{ name: string; blob: Blob }> = [];

    try {
      for (let i = 0; i < queue.length; i++) {
        const item = queue[i];
        setProgressText(`Converting ${i + 1}/${queue.length}: ${item.file.name}`);

        if (item.pdfBlob) {
          entries.push({ name: item.pdfName, blob: item.pdfBlob });
          continue;
        }

        if (item.id === activeItem?.id) {
          let pdfBytes: Uint8Array;
          if (item.kind === 'document' && docxBodyRef.current) {
            pdfBytes = await exportDocxContainerToPdf(docxBodyRef.current);
          } else if (item.kind === 'presentation' && deck) {
            if (deck.mode === 'svg') {
              pdfBytes = await exportSvgSlidesToPdf(deck.svgSlides, deck.aspectRatio);
            } else {
              const nodes = pptxSlideRefs.current.filter((n): n is HTMLDivElement =>
                Boolean(n),
              );
              pdfBytes = await exportSlideNodesToPdf(nodes, deck.aspectRatio);
            }
          } else {
            continue;
          }
          const blob = new Blob([pdfBytes], { type: 'application/pdf' });
          entries.push({ name: item.pdfName, blob });
          setQueue((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, pdfBlob: blob } : q)),
          );
        } else if (item.kind === 'document') {
          if (!hiddenDocxBodyRef.current || !hiddenDocxStyleRef.current) continue;
          await renderDocumentIntoElement(
            item.file,
            hiddenDocxBodyRef.current,
            hiddenDocxStyleRef.current,
          );
          const pdfBytes = await exportDocxContainerToPdf(hiddenDocxBodyRef.current);
          const blob = new Blob([pdfBytes], { type: 'application/pdf' });
          entries.push({ name: item.pdfName, blob });
          setQueue((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, pdfBlob: blob } : q)),
          );
        } else {
          const parsedDeck = await parsePresentationFile(item.file);
          if (parsedDeck.mode === 'svg') {
            const pdfBytes = await exportSvgSlidesToPdf(
              parsedDeck.svgSlides,
              parsedDeck.aspectRatio,
            );
            const blob = new Blob([pdfBytes], { type: 'application/pdf' });
            entries.push({ name: item.pdfName, blob });
            setQueue((prev) =>
              prev.map((q) => (q.id === item.id ? { ...q, pdfBlob: blob } : q)),
            );
          } else {
            setSelectedId(item.id);
            await new Promise((r) => setTimeout(r, 350));
            const nodes = pptxSlideRefs.current.filter((n): n is HTMLDivElement =>
              Boolean(n),
            );
            if (nodes.length > 0) {
              const pdfBytes = await exportSlideNodesToPdf(
                nodes,
                parsedDeck.aspectRatio,
              );
              const blob = new Blob([pdfBytes], { type: 'application/pdf' });
              entries.push({ name: item.pdfName, blob });
              setQueue((prev) =>
                prev.map((q) => (q.id === item.id ? { ...q, pdfBlob: blob } : q)),
              );
            }
          }
        }
      }

      if (entries.length === 1) {
        downloadBlob(entries[0].blob, entries[0].name);
        onNotify(`Exported ${entries[0].name}`, 'success');
      } else if (entries.length > 1) {
        await downloadAsZip(entries, 'localdoc-office-pdfs.zip');
        onNotify(`Exported ${entries.length} PDFs as ZIP`, 'success');
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Batch ZIP conversion failed',
        'error',
      );
    } finally {
      setConverting(false);
      setProgressText(null);
    }
  };

  const removeItem = (id: string) => {
    setQueue((prev) => {
      const next = prev.filter((q) => q.id !== id);
      if (selectedId === id) {
        setSelectedId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const convertedCount = queue.filter((q) => Boolean(q.pdfBlob)).length;

  const inspectorContent = (
    <>
      <div className="space-y-2.5">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
          Selected Document
        </span>
        {activeItem ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3 space-y-2">
            <div className="flex items-start gap-2.5">
              <div
                className={[
                  'w-9 h-9 rounded-lg flex items-center justify-center shrink-0',
                activeItem.kind === 'document'
                  ? 'bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400'
                  : 'bg-orange-100 dark:bg-orange-900/40 text-orange-600 dark:text-orange-400',
              ].join(' ')}
            >
              {activeItem.kind === 'document' ? (
                <FileText className="w-4 h-4" />
              ) : (
                <Presentation className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold truncate" title={activeItem.file.name}>
                {activeItem.file.name}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {activeItem.extLabel} • {formatBytes(activeItem.file.size)}
                {activeItem.kind === 'presentation' && deck
                  ? ` • ${
                      deck.mode === 'svg' ? deck.svgSlides.length : deck.slides.length
                    } slide${
                      (deck.mode === 'svg' ? deck.svgSlides.length : deck.slides.length) === 1
                        ? ''
                        : 's'
                    }`
                  : ''}
              </p>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between text-[11px]">
              <span className="text-slate-500 dark:text-slate-400">Output PDF</span>
              <span className="font-medium text-slate-700 dark:text-slate-200 truncate max-w-[175px]">
                {activeItem.pdfName}
              </span>
            </div>

            {activeItem.pdfBlob && (
              <div className="flex items-center justify-between text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Converted locally
                </span>
                <span>{formatBytes(activeItem.pdfBlob.size)}</span>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-3.5 text-xs text-slate-500 dark:text-slate-400">
            Drop any Word document (<code className="font-mono">.docx</code>,{' '}
            <code className="font-mono">.doc</code>, <code className="font-mono">.odt</code>,{' '}
            <code className="font-mono">.rtf</code>, <code className="font-mono">.md</code>) or
            Presentation (<code className="font-mono">.pptx</code>,{' '}
            <code className="font-mono">.ppt</code>, <code className="font-mono">.odp</code>,{' '}
            <code className="font-mono">.ppsx</code>) to preview and export as PDF.
          </div>
        )}
      </div>

      <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Batch Export (ZIP)
          </span>
          <span className="text-[11px] text-slate-400">
            {convertedCount}/{queue.length} ready
          </span>
        </div>
        <button
          type="button"
          disabled={queue.length < 2 || converting || previewLoading}
          onClick={handleConvertAllZip}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <Archive className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
          Convert All & Download ZIP ({queue.length})
        </button>
        {queue.length < 2 && (
          <p className="text-[11px] text-slate-400">
            Add 2 or more Office files to batch-export all converted PDFs as a ZIP archive.
          </p>
        )}
      </div>
    </>
  );

  const inspectorFooter = (
    <div className="space-y-2">
      <button
        type="button"
        disabled={!activeItem || converting || previewLoading}
        onClick={handleDownloadActive}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {converting ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            {progressText || 'Converting...'}
          </>
        ) : (
          <>
            <Download className="w-4 h-4" />
            Download Selected PDF
          </>
        )}
      </button>

      <button
        type="button"
        disabled={!activeItem || converting || previewLoading}
        onClick={handleCompressActive}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Minimize2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
        Compress Selected PDF
      </button>
    </div>
  );

  return (
    <ToolLayout
      toolId="office"
      onBackHome={onBackHome}
      onOpenCommandPalette={onOpenCommandPalette}
      inspectorTitle="Document Export"
      inspectorSummary={
        activeItem
          ? `${activeItem.extLabel} • ${queue.length} file${queue.length === 1 ? '' : 's'}`
          : 'No files'
      }
      inspector={inspectorContent}
      inspectorFooter={inspectorFooter}
    >
      <div className="space-y-5">
        <div className="flex items-start gap-2.5 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 px-4 py-3 text-xs text-blue-800 dark:text-blue-200">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
          <p>
            <span className="font-semibold">100% Client-Side Document & Slide Renderer:</span>{' '}
            Supports Word &amp; text formats (<code className="font-mono">.docx</code>,{' '}
            <code className="font-mono">.doc</code>, <code className="font-mono">.docm</code>,{' '}
            <code className="font-mono">.odt</code>, <code className="font-mono">.rtf</code>,{' '}
            <code className="font-mono">.md</code>, <code className="font-mono">.txt</code>,{' '}
            <code className="font-mono">.html</code>) and Presentations (
            <code className="font-mono">.pptx</code>, <code className="font-mono">.ppt</code>,{' '}
            <code className="font-mono">.ppsx</code>, <code className="font-mono">.odp</code>)
            locally in your browser with live preview before PDF export.
          </p>
        </div>

        <DropZone
          accept={OFFICE_ACCEPT_ATTR}
          multiple
          compact={queue.length > 0}
          onFiles={(files) => handleFilesAdded(files)}
          title={
            queue.length > 0
              ? 'Add more Word or Presentation files'
              : 'Drop any Word document or Presentation file here'
          }
          subtitle="Word: DOCX, DOC, DOCM, ODT, RTF, MD, TXT, HTML • Presentations: PPTX, PPT, PPSX, ODP, POTX"
        />

        {warning && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs font-medium text-amber-800 dark:text-amber-200">
            {warning}
          </div>
        )}

        {/* Hidden offscreen mount for batch DOCX rendering */}
        <div
          aria-hidden="true"
          className="fixed -left-[99999px] top-0 w-[900px] opacity-0 pointer-events-none"
        >
          <div ref={hiddenDocxStyleRef} />
          <div ref={hiddenDocxBodyRef} />
        </div>

        {queue.length > 0 && activeItem && (
          <div className="space-y-5">
            {/* File Queue */}
            <div className="rounded-2xl ld-surface p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Documents ({queue.length})</h2>
                <button
                  type="button"
                  onClick={() => {
                    setQueue([]);
                    setSelectedId(null);
                  }}
                  className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                >
                  Clear all
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[260px] overflow-y-auto pr-1">
                {queue.map((item) => {
                  const isActive = item.id === activeItem.id;
                  return (
                    <div
                      key={item.id}
                      onClick={() => setSelectedId(item.id)}
                      className={[
                        'flex items-center justify-between gap-2.5 rounded-xl border p-3 transition-all cursor-pointer',
                        isActive
                          ? 'border-blue-500 bg-blue-50/60 dark:bg-blue-950/30'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50',
                      ].join(' ')}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={[
                            'w-9 h-9 rounded-lg flex items-center justify-center shrink-0',
                            item.kind === 'document'
                              ? 'bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400'
                              : 'bg-orange-100 dark:bg-orange-900/40 text-orange-600 dark:text-orange-400',
                          ].join(' ')}
                        >
                          {item.kind === 'document' ? (
                            <FileText className="w-4 h-4" />
                          ) : (
                            <Presentation className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate">{item.file.name}</p>
                          <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="uppercase font-medium">{item.extLabel}</span>
                            <span>•</span>
                            <span>{formatBytes(item.file.size)}</span>
                            {item.pdfBlob && (
                              <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400 font-semibold">
                                <CheckCircle2 className="w-3 h-3" />
                                PDF ({formatBytes(item.pdfBlob.size)})
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeItem(item.id);
                        }}
                        title="Remove file"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Live Visual Document / Slide Preview */}
            <div className="rounded-2xl ld-surface overflow-hidden flex flex-col">
              <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80">
                <div className="flex items-center gap-2 min-w-0">
                  <FileSpreadsheet className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <h3 className="text-sm font-semibold truncate">
                    Live Preview: {activeItem.file.name}
                  </h3>
                </div>
                {deck && activeItem.kind === 'presentation' && (
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0">
                    {deck.mode === 'svg' ? deck.svgSlides.length : deck.slides.length} slide
                    {(deck.mode === 'svg' ? deck.svgSlides.length : deck.slides.length) === 1
                      ? ''
                      : 's'}
                  </span>
                )}
              </div>

              {activeItem.error && (
                <div className="m-4 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300">
                  {activeItem.error}
                </div>
              )}

              <div className="relative flex-1 min-h-[480px] max-h-[680px] overflow-auto bg-slate-200/70 dark:bg-slate-950 p-4 sm:p-6">
                {previewLoading && (
                  <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-900/20 backdrop-blur-[1px]">
                    <div className="flex items-center gap-2 rounded-xl bg-white dark:bg-slate-900 px-4 py-2.5 text-xs font-semibold shadow-lg">
                      <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                      Rendering preview...
                    </div>
                  </div>
                )}

                {/* Document container mounted when Word/text document selected */}
                <div
                  className={
                    activeItem.kind === 'document'
                      ? 'flex justify-center'
                      : 'hidden'
                  }
                >
                  <div ref={docxStyleRef} />
                  <div
                    ref={docxBodyRef}
                    className="max-w-full overflow-x-auto text-slate-900 [&_.localdoc-docx-wrapper]:!bg-transparent [&_.localdoc-docx-wrapper]:!p-0 [&_section.localdoc-docx]:!shadow-md [&_section.localdoc-docx]:!mb-5 [&_section.localdoc-docx]:!bg-white"
                  />
                </div>

                {/* Presentation slides stack (elements or SVG) */}
                {activeItem.kind === 'presentation' && deck && (
                  <div className="flex flex-col items-center gap-5">
                    {deck.mode === 'elements'
                      ? deck.slides.map((slide, sIdx) => (
                          <div key={slide.index} className="space-y-1.5 max-w-full">
                            <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400 px-1">
                              <span>Slide {slide.index}</span>
                            </div>
                            <div className="rounded-lg overflow-hidden shadow-md border border-slate-300 dark:border-slate-800 max-w-full overflow-x-auto">
                              <div
                                ref={(el) => {
                                  pptxSlideRefs.current[sIdx] = el;
                                }}
                                style={{ width: 'fit-content' }}
                              >
                                <SlideCanvas
                                  slide={slide}
                                  aspectRatio={deck.aspectRatio}
                                  widthPx={760}
                                />
                              </div>
                            </div>
                          </div>
                        ))
                      : deck.svgSlides.map((svgStr, sIdx) => (
                          <div key={sIdx} className="space-y-1.5 max-w-full">
                            <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400 px-1">
                              <span>Slide {sIdx + 1}</span>
                            </div>
                            <div
                              className="rounded-lg overflow-hidden shadow-md border border-slate-300 dark:border-slate-800 bg-white max-w-full overflow-x-auto [&_svg]:w-[760px] [&_svg]:h-auto [&_svg]:block"
                              dangerouslySetInnerHTML={{ __html: svgStr }}
                            />
                          </div>
                        ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </ToolLayout>
  );
};
