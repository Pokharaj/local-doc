import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileImage,
  FileText,
  Loader2,
  Minimize2,
  RefreshCw,
  ScanText,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { ToolWorkspaceProps } from '../types';
import { downloadBlob, formatBytes, replaceExtension } from '../utils/format';
import {
  extractTextFromPdf,
  LOW_TEXT_CHAR_THRESHOLD,
  type PdfTextExtractionResult,
} from '../utils/textExtractor';
import { DropZone } from './DropZone';
import { ToolLayout } from './ToolLayout';

type OutputTextFormat = 'txt' | 'md';
type TextViewMode = 'combined' | 'pages';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderHighlightedText(text: string, query: string): React.ReactNode {
  const trimmed = query.trim();
  if (!trimmed) return text;
  const regex = new RegExp(`(${escapeRegExp(trimmed)})`, 'gi');
  const parts = text.split(regex);
  if (parts.length <= 1) return text;

  const lowerQuery = trimmed.toLowerCase();
  return parts.map((part, idx) =>
    part.toLowerCase() === lowerQuery ? (
      <mark
        key={idx}
        className="rounded bg-amber-200/90 dark:bg-amber-500/35 text-slate-900 dark:text-amber-100 px-0.5"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    ),
  );
}

export const ExtractTextTool: React.FC<ToolWorkspaceProps> = ({
  initialFiles,
  onConsumeInitialFiles,
  onBackHome,
  onSwitchTool,
  onOpenCommandPalette,
  onNotify,
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [pageRange, setPageRange] = useState<string>('');
  const [outputFormat, setOutputFormat] = useState<OutputTextFormat>('txt');
  const [viewMode, setViewMode] = useState<TextViewMode>('combined');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [isExtracting, setIsExtracting] = useState(false);
  const [progress, setProgress] = useState<{ page: number; total: number } | null>(null);
  const [result, setResult] = useState<PdfTextExtractionResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [copiedPage, setCopiedPage] = useState<number | null>(null);

  const extractSeqRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const runExtraction = useCallback(
    async (targetFile: File, rangeExpr: string) => {
      const seq = ++extractSeqRef.current;
      setIsExtracting(true);
      setError(null);
      setProgress({ page: 0, total: 1 });

      try {
        const extracted = await extractTextFromPdf(targetFile, {
          pageRange: rangeExpr.trim() || undefined,
          onProgress: (page, total) => {
            if (seq === extractSeqRef.current) {
              setProgress({ page, total });
            }
          },
        });

        if (seq !== extractSeqRef.current) return;
        setResult(extracted);
        onNotify(
          `Extracted text from ${extracted.pages.length} page${extracted.pages.length === 1 ? '' : 's'}.`,
          'success',
        );
      } catch (err) {
        if (seq !== extractSeqRef.current) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to extract text from PDF. It may be encrypted or corrupted.';
        setError(msg);
        onNotify(msg, 'error');
      } finally {
        if (seq === extractSeqRef.current) {
          setIsExtracting(false);
          setProgress(null);
        }
      }
    },
    [onNotify],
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
        onNotify(`Loaded "${pdf.name}". Text extraction processes one PDF at a time.`, 'info');
      }
      setFile(pdf);
      setPageRange('');
      setSearchQuery('');
      setResult(null);
      void runExtraction(pdf, '');
    },
    [onNotify, runExtraction],
  );

  useEffect(() => {
    if (!initialFiles || initialFiles.length === 0) return;
    const pdfs = initialFiles.filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
    );
    onConsumeInitialFiles?.();
    if (pdfs.length === 0) {
      onNotify('Please select a PDF file for text extraction.', 'error');
      return;
    }
    const pdf = pdfs[0];
    setFile(pdf);
    setPageRange('');
    setSearchQuery('');
    setResult(null);
    void runExtraction(pdf, '');
  }, [initialFiles, onConsumeInitialFiles, onNotify, runExtraction]);

  const activeCombinedOutput = useMemo(() => {
    if (!result) return '';
    return outputFormat === 'md' ? result.combinedMarkdown : result.combinedText;
  }, [outputFormat, result]);

  const filteredPages = useMemo(() => {
    if (!result) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return result.pages;
    return result.pages.filter(
      (p) =>
        p.text.toLowerCase().includes(q) || `page ${p.pageNumber}`.includes(q),
    );
  }, [result, searchQuery]);

  const matchCount = useMemo(() => {
    const q = searchQuery.trim();
    if (!q || !result) return 0;
    const source = viewMode === 'combined' ? activeCombinedOutput : result.combinedText;
    const regex = new RegExp(escapeRegExp(q), 'gi');
    return (source.match(regex) ?? []).length;
  }, [activeCombinedOutput, result, searchQuery, viewMode]);

  const totalExtractedChars = useMemo(() => {
    if (!result) return 0;
    return result.pages.reduce((sum, p) => sum + p.charCount, 0);
  }, [result]);

  const handleCopyText = async (text: string, pageNum?: number) => {
    if (!text) {
      onNotify('There is no extracted text to copy.', 'info');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (pageNum !== undefined) {
        setCopiedPage(pageNum);
        setCopiedAll(false);
        onNotify(`Copied Page ${pageNum} text to clipboard.`, 'success');
      } else {
        setCopiedAll(true);
        setCopiedPage(null);
        onNotify(
          `Copied ${outputFormat === 'md' ? 'Markdown' : 'plain text'} to clipboard.`,
          'success',
        );
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedAll(false);
        setCopiedPage(null);
      }, 2000);
    } catch {
      onNotify('Clipboard access denied by browser.', 'error');
    }
  };

  const handleDownload = () => {
    if (!file || !result) return;
    const content = activeCombinedOutput;
    const ext = outputFormat === 'md' ? '.md' : '.txt';
    const mime =
      outputFormat === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8';
    const blob = new Blob([content], { type: mime });
    const outName = replaceExtension(file.name, ext);
    downloadBlob(blob, outName);
    onNotify(`Downloaded ${outName}`, 'success');
  };

  const handleClear = () => {
    extractSeqRef.current += 1;
    setFile(null);
    setPageRange('');
    setSearchQuery('');
    setResult(null);
    setError(null);
    setProgress(null);
    setIsExtracting(false);
  };

  const progressPct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.page / progress.total) * 100))
      : 0;

  const inspectorSummary = result
    ? `${outputFormat.toUpperCase()} · ${result.pages.length} page${result.pages.length === 1 ? '' : 's'}`
    : outputFormat === 'md'
      ? 'Markdown (.md)'
      : 'Plain Text (.txt)';

  const inspectorContent = (
    <>
      {/* Output Format */}
      <div>
        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
          Output Format
        </label>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setOutputFormat('txt')}
            className={[
              'px-3 py-2 rounded-xl border text-left transition-all cursor-pointer',
              outputFormat === 'txt'
                ? 'border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900/50 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600',
            ].join(' ')}
          >
            <div className="text-xs font-semibold">Plain Text</div>
            <div className="text-[10px] opacity-75">.txt</div>
          </button>
          <button
            type="button"
            onClick={() => setOutputFormat('md')}
            className={[
              'px-3 py-2 rounded-xl border text-left transition-all cursor-pointer',
              outputFormat === 'md'
                ? 'border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900/50 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600',
            ].join(' ')}
          >
            <div className="text-xs font-semibold">Markdown</div>
            <div className="text-[10px] opacity-75">.md headings</div>
          </button>
        </div>
      </div>

      {/* Page Range Filter */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label
            htmlFor="extract-text-range"
            className="text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            Page Range Filter
          </label>
          {result && (
            <span className="text-[11px] text-slate-400">{result.totalPages} total</span>
          )}
        </div>
        <div className="flex gap-1.5">
          <input
            id="extract-text-range"
            type="text"
            value={pageRange}
            onChange={(e) => setPageRange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && file && !isExtracting) {
                void runExtraction(file, pageRange);
              }
            }}
            disabled={!file || isExtracting}
            placeholder="All pages (e.g. 1-3, 5)"
            className="flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 disabled:opacity-50"
          />
          <button
            type="button"
            onClick={() => file && void runExtraction(file, pageRange)}
            disabled={!file || isExtracting}
            title="Apply page range and re-extract"
            className="inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-50 cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isExtracting ? 'animate-spin' : ''}`} />
          </button>
        </div>
        <p className="mt-1 text-[11px] text-slate-400">
          Leave blank for all pages. Press Enter or click refresh to re-extract.
        </p>
      </div>

      {/* Extraction Progress */}
      {isExtracting && progress && (
        <div className="rounded-xl border border-teal-200/80 dark:border-teal-800/60 bg-teal-50/70 dark:bg-teal-950/30 p-3 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-teal-700 dark:text-teal-300">
            <span className="flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Reading page {progress.page} of {progress.total}
            </span>
            <span className="font-mono">{progressPct}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-teal-200/70 dark:bg-teal-900/60 overflow-hidden">
            <div
              className="h-full bg-teal-600 dark:bg-teal-400 transition-all duration-150"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Extraction Stats */}
      {result && (
        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-slate-50/80 dark:bg-slate-900/60 p-3 space-y-1.5 text-xs">
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">Extracted pages</span>
            <span className="font-semibold text-slate-800 dark:text-slate-100">
              {result.pages.length} / {result.totalPages}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">Non-space characters</span>
            <span className="font-semibold font-mono text-slate-800 dark:text-slate-100">
              {totalExtractedChars.toLocaleString()}
            </span>
          </div>
        </div>
      )}

      {/* Quick Actions */}
      {file && (
        <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80 space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Next Steps
          </p>
          <button
            type="button"
            onClick={() => onSwitchTool('pdf-to-images', [file])}
            className="w-full flex items-center justify-between rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-900/50 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <FileImage className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
              Export Pages as Images
            </span>
            <span className="text-[11px] text-slate-400">Switch</span>
          </button>
          <button
            type="button"
            onClick={() => onSwitchTool('compress', [file])}
            className="w-full flex items-center justify-between rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-900/50 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Minimize2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              Compress PDF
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
        onClick={handleDownload}
        disabled={!file || !result || isExtracting}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:pointer-events-none text-white text-xs font-semibold px-4 py-2.5 shadow-sm transition-colors cursor-pointer"
      >
        <Download className="w-4 h-4" />
        Download {outputFormat === 'md' ? 'Markdown (.md)' : 'Plain Text (.txt)'}
      </button>

      <button
        type="button"
        onClick={() => void handleCopyText(activeCombinedOutput)}
        disabled={!result || isExtracting || !activeCombinedOutput}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80 disabled:opacity-50 disabled:pointer-events-none text-slate-800 dark:text-slate-100 text-xs font-semibold px-4 py-2.5 transition-colors cursor-pointer"
      >
        {copiedAll ? (
          <>
            <Check className="w-4 h-4 text-emerald-500" />
            Copied to Clipboard
          </>
        ) : (
          <>
            <Copy className="w-4 h-4 text-slate-500" />
            Copy All to Clipboard
          </>
        )}
      </button>
    </div>
  );

  return (
    <ToolLayout
      toolId="extract-text"
      onBackHome={onBackHome}
      onOpenCommandPalette={onOpenCommandPalette}
      inspectorTitle="Extract Options"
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
          title={file ? 'Drop another PDF to extract text' : 'Drop a PDF to extract text'}
          subtitle="Extracts embedded text client-side into searchable Plain Text or Markdown."
        />

        {error && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50/90 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {file && (
          <div className="rounded-2xl ld-surface p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-teal-500/10 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
                {isExtracting ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <ScanText className="w-5 h-5" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {file.name}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {formatBytes(file.size)}
                  {result
                    ? ` · ${result.totalPages} page${result.totalPages === 1 ? '' : 's'} · ${totalExtractedChars.toLocaleString()} chars`
                    : isExtracting
                      ? ' · Extracting text...'
                      : ''}
                </p>
              </div>
            </div>

            {result && (
              <div className="flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-100/70 dark:bg-slate-800/70 p-1">
                <button
                  type="button"
                  onClick={() => setViewMode('combined')}
                  className={[
                    'px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer',
                    viewMode === 'combined'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200',
                  ].join(' ')}
                >
                  Combined
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('pages')}
                  className={[
                    'px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer',
                    viewMode === 'pages'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200',
                  ].join(' ')}
                >
                  Page-by-Page ({result.pages.length})
                </button>
              </div>
            )}
          </div>
        )}

        {result && result.hasLowTextPages && (
          <div className="flex items-start gap-3 rounded-2xl border border-amber-300/80 dark:border-amber-700/60 bg-amber-50/90 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div className="space-y-1">
              <p className="font-semibold">
                Scanned or low-text pages detected
              </p>
              <p className="opacity-90 leading-relaxed">
                One or more pages contain minimal selectable text (likely scanned images or vector
                outlines). PDF & Image Tools extracts embedded PDF text 100% locally without external OCR
                uploads. You can export these pages as images if you need raster copies.
              </p>
            </div>
          </div>
        )}

        {result && (
          <div className="space-y-3">
            {/* Search Bar */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    viewMode === 'pages'
                      ? 'Search & filter pages by keyword...'
                      : 'Search & highlight in extracted text...'
                  }
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 pl-9 pr-8 py-2 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {searchQuery.trim() && (
                <span className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  {matchCount} match{matchCount === 1 ? '' : 'es'}
                  {viewMode === 'pages' ? ` in ${filteredPages.length} page${filteredPages.length === 1 ? '' : 's'}` : ''}
                </span>
              )}
            </div>

            {viewMode === 'combined' ? (
              <div className="rounded-2xl ld-surface overflow-hidden">
                <div className="px-4 py-2.5 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/50 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                    <FileText className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                    <span>
                      {outputFormat === 'md' ? 'Markdown Preview' : 'Plain Text Preview'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyText(activeCombinedOutput)}
                    disabled={!activeCombinedOutput}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50 cursor-pointer"
                  >
                    {copiedAll ? (
                      <Check className="w-3 h-3 text-emerald-500" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    {copiedAll ? 'Copied' : 'Copy'}
                  </button>
                </div>

                {activeCombinedOutput ? (
                  <pre className="p-4 text-xs sm:text-[13px] leading-relaxed font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words max-h-[62vh] overflow-y-auto select-text">
                    {renderHighlightedText(activeCombinedOutput, searchQuery)}
                  </pre>
                ) : (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    No selectable text found in the selected pages.
                  </div>
                )}
              </div>
            ) : filteredPages.length === 0 ? (
              <div className="rounded-2xl ld-surface p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No pages match &ldquo;{searchQuery.trim()}&rdquo;.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredPages.map((page) => {
                  const isLow = page.charCount < LOW_TEXT_CHAR_THRESHOLD;
                  return (
                    <div
                      key={page.pageNumber}
                      className="rounded-2xl ld-surface overflow-hidden"
                    >
                      <div className="px-4 py-2.5 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/50 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded-md bg-slate-200/80 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                            Page {page.pageNumber}
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                            {page.charCount.toLocaleString()} chars
                          </span>
                          {isLow && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 px-1.5 py-0.5 text-[10px] font-medium">
                              <AlertTriangle className="w-3 h-3" />
                              Low text
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopyText(page.text, page.pageNumber)}
                          disabled={!page.text}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50 cursor-pointer"
                        >
                          {copiedPage === page.pageNumber ? (
                            <Check className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          {copiedPage === page.pageNumber ? 'Copied' : 'Copy Page'}
                        </button>
                      </div>

                      {page.text ? (
                        <pre className="p-4 text-xs leading-relaxed font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words max-h-72 overflow-y-auto select-text">
                          {renderHighlightedText(page.text, searchQuery)}
                        </pre>
                      ) : (
                        <div className="p-4 text-xs italic text-slate-400">
                          No selectable text on this page.
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </ToolLayout>
  );
};
