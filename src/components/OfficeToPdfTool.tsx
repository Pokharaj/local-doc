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
import {
  createUid,
  downloadAsZip,
  downloadBlob,
  formatBytes,
  replaceExtension,
} from '../utils/format';
import {
  exportDocxContainerToPdf,
  exportSlideNodesToPdf,
  parsePptxFile,
  renderDocxIntoElement,
  type ParsedPptxDeck,
  type PptxSlideData,
} from '../utils/officeConverter';
import { DropZone } from './DropZone';

interface OfficeToPdfToolProps {
  onSendPdfToCompress: (file: File) => void;
}

interface OfficeQueueItem {
  id: string;
  file: File;
  kind: 'docx' | 'pptx';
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

export const OfficeToPdfTool: React.FC<OfficeToPdfToolProps> = ({
  onSendPdfToCompress,
}) => {
  const [queue, setQueue] = useState<OfficeQueueItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const [previewLoading, setPreviewLoading] = useState(false);
  const [pptxDeck, setPptxDeck] = useState<ParsedPptxDeck | null>(null);
  const [converting, setConverting] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);

  const docxBodyRef = useRef<HTMLDivElement>(null);
  const docxStyleRef = useRef<HTMLDivElement>(null);
  const pptxSlideRefs = useRef<Array<HTMLDivElement | null>>([]);
  const hiddenDocxBodyRef = useRef<HTMLDivElement>(null);
  const hiddenDocxStyleRef = useRef<HTMLDivElement>(null);

  const activeItem = queue.find((item) => item.id === selectedId) ?? queue[0] ?? null;

  const handleFilesAdded = (files: File[]) => {
    setWarning(null);
    const valid: OfficeQueueItem[] = [];
    const rejected: string[] = [];

    for (const file of files) {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.docx')) {
        valid.push({
          id: createUid(),
          file,
          kind: 'docx',
          pdfBlob: null,
          pdfName: replaceExtension(file.name, '.pdf'),
          error: null,
        });
      } else if (lower.endsWith('.pptx')) {
        valid.push({
          id: createUid(),
          file,
          kind: 'pptx',
          pdfBlob: null,
          pdfName: replaceExtension(file.name, '.pdf'),
          error: null,
        });
      } else {
        rejected.push(file.name);
      }
    }

    if (rejected.length > 0) {
      setWarning(
        `Skipped unsupported file(s): ${rejected.join(', ')}. Only modern .docx and .pptx files are supported in-browser.`,
      );
    }

    if (valid.length > 0) {
      setQueue((prev) => [...prev, ...valid]);
      if (!selectedId) {
        setSelectedId(valid[0].id);
      }
    }
  };

  // Render active item preview whenever activeItem changes
  useEffect(() => {
    let cancelled = false;
    const renderPreview = async () => {
      if (!activeItem) {
        setPptxDeck(null);
        if (docxBodyRef.current) docxBodyRef.current.innerHTML = '';
        if (docxStyleRef.current) docxStyleRef.current.innerHTML = '';
        return;
      }

      setPreviewLoading(true);
      setPptxDeck(null);
      try {
        if (activeItem.kind === 'docx') {
          if (docxBodyRef.current && docxStyleRef.current) {
            await renderDocxIntoElement(
              activeItem.file,
              docxBodyRef.current,
              docxStyleRef.current,
            );
          }
        } else {
          const deck = await parsePptxFile(activeItem.file);
          if (!cancelled) {
            pptxSlideRefs.current = [];
            setPptxDeck(deck);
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
      if (activeItem.kind === 'docx') {
        if (!docxBodyRef.current) throw new Error('Document preview not ready');
        pdfBytes = await exportDocxContainerToPdf(docxBodyRef.current, (c, t) =>
          setProgressText(`Rendering page ${c}/${t}...`),
        );
      } else {
        if (!pptxDeck) throw new Error('Slides not parsed yet');
        const nodes = pptxSlideRefs.current.filter((n): n is HTMLDivElement => Boolean(n));
        if (nodes.length === 0) throw new Error('No slide elements to export');
        pdfBytes = await exportSlideNodesToPdf(nodes, pptxDeck.aspectRatio, (c, t) =>
          setProgressText(`Rendering slide ${c}/${t}...`),
        );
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
      return null;
    } finally {
      setConverting(false);
      setProgressText(null);
    }
  };

  const handleDownloadActive = async () => {
    if (!activeItem) return;
    const blob = await convertActiveItem();
    if (blob) downloadBlob(blob, activeItem.pdfName);
  };

  const handleCompressActive = async () => {
    if (!activeItem) return;
    const blob = await convertActiveItem();
    if (blob) {
      onSendPdfToCompress(new File([blob], activeItem.pdfName, { type: 'application/pdf' }));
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
          // Reuse already-rendered preview
          let pdfBytes: Uint8Array;
          if (item.kind === 'docx' && docxBodyRef.current) {
            pdfBytes = await exportDocxContainerToPdf(docxBodyRef.current);
          } else if (item.kind === 'pptx' && pptxDeck) {
            const nodes = pptxSlideRefs.current.filter((n): n is HTMLDivElement =>
              Boolean(n),
            );
            pdfBytes = await exportSlideNodesToPdf(nodes, pptxDeck.aspectRatio);
          } else {
            continue;
          }
          const blob = new Blob([pdfBytes], { type: 'application/pdf' });
          entries.push({ name: item.pdfName, blob });
          setQueue((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, pdfBlob: blob } : q)),
          );
        } else if (item.kind === 'docx') {
          if (!hiddenDocxBodyRef.current || !hiddenDocxStyleRef.current) continue;
          await renderDocxIntoElement(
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
          // Switch preview to PPTX temporarily or render offscreen via active selection
          setSelectedId(item.id);
          await new Promise((r) => setTimeout(r, 350));
          const nodes = pptxSlideRefs.current.filter((n): n is HTMLDivElement =>
            Boolean(n),
          );
          const deck = await parsePptxFile(item.file);
          if (nodes.length > 0) {
            const pdfBytes = await exportSlideNodesToPdf(nodes, deck.aspectRatio);
            const blob = new Blob([pdfBytes], { type: 'application/pdf' });
            entries.push({ name: item.pdfName, blob });
            setQueue((prev) =>
              prev.map((q) => (q.id === item.id ? { ...q, pdfBlob: blob } : q)),
            );
          }
        }
      }

      if (entries.length === 1) {
        downloadBlob(entries[0].blob, entries[0].name);
      } else if (entries.length > 1) {
        await downloadAsZip(entries, 'localdoc-office-pdfs.zip');
      }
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

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-2.5 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 px-4 py-3 text-xs text-blue-800 dark:text-blue-200">
        <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
        <p>
          <span className="font-semibold">100% Client-Side Office Renderer:</span>{' '}
          Your <code className="font-mono">.docx</code> and{' '}
          <code className="font-mono">.pptx</code> files are parsed and rendered locally in
          your browser with live preview before PDF export. Complex custom fonts, SmartArt,
          or animations use best-effort layout rendering.
        </p>
      </div>

      <DropZone
        accept=".docx,.pptx,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation"
        multiple
        compact={queue.length > 0}
        onFiles={handleFilesAdded}
        title={
          queue.length > 0
            ? 'Add more DOCX or PPTX files'
            : 'Drop DOCX or PPTX files here to convert to PDF'
        }
        subtitle="Supports batch conversion of Word (.docx) and PowerPoint (.pptx) files."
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: File Queue */}
          <div className="lg:col-span-4 space-y-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-3">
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

              <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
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
                            item.kind === 'docx'
                              ? 'bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400'
                              : 'bg-orange-100 dark:bg-orange-900/40 text-orange-600 dark:text-orange-400',
                          ].join(' ')}
                        >
                          {item.kind === 'docx' ? (
                            <FileText className="w-4 h-4" />
                          ) : (
                            <Presentation className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate">{item.file.name}</p>
                          <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="uppercase font-medium">{item.kind}</span>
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

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <button
                  type="button"
                  disabled={converting || previewLoading}
                  onClick={handleDownloadActive}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors cursor-pointer disabled:opacity-50"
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
                  disabled={converting || previewLoading}
                  onClick={handleCompressActive}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Minimize2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  Compress Selected PDF
                </button>

                {queue.length > 1 && (
                  <button
                    type="button"
                    disabled={converting || previewLoading}
                    onClick={handleConvertAllZip}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Archive className="w-4 h-4" />
                    Convert All & Download ZIP
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right: Live Visual Document / Slide Preview */}
          <div className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2 min-w-0">
                <FileSpreadsheet className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <h3 className="text-sm font-semibold truncate">
                  Live Preview: {activeItem.file.name}
                </h3>
              </div>
              {pptxDeck && activeItem.kind === 'pptx' && (
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0">
                  {pptxDeck.slides.length} slide{pptxDeck.slides.length === 1 ? '' : 's'}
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

              {/* DOCX container always mounted when docx selected */}
              <div
                className={
                  activeItem.kind === 'docx'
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

              {/* PPTX slides stack */}
              {activeItem.kind === 'pptx' && pptxDeck && (
                <div className="flex flex-col items-center gap-5">
                  {pptxDeck.slides.map((slide, sIdx) => (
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
                            aspectRatio={pptxDeck.aspectRatio}
                            widthPx={760}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
