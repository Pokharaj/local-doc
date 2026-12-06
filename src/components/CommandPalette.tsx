import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CornerDownLeft,
  FileUp,
  Home,
  Search,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  classifyDroppedFiles,
  getCategoryMeta,
  TOOLS,
  type ToolMeta,
} from '../registry/tools';
import { OFFICE_ACCEPT_ATTR } from '../utils/officeFormatsCore';
import type { ToolId } from '../types';
import { formatBytes } from '../utils/format';

interface CommandPaletteProps {
  open: boolean;
  activeTool: ToolId;
  onClose: () => void;
  onSelectTool: (toolId: ToolId, files?: File[]) => void;
}

interface PaletteRow {
  id: ToolId;
  label: string;
  description: string;
  categoryLabel: string;
  isRecommended: boolean;
  meta?: ToolMeta;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  activeTool,
  onClose,
  onSelectTool,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      setIsDraggingOver(false);
      setTimeout(() => inputRef.current?.focus(), 10);
    } else {
      setStagedFiles([]);
    }
  }, [open]);

  const classification = useMemo(
    () => classifyDroppedFiles(stagedFiles),
    [stagedFiles],
  );

  const rows: PaletteRow[] = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchedToolIds = new Set(
      classification.matchingTools.map((t) => t.id),
    );

    const toolRows: PaletteRow[] = TOOLS.filter((tool) => {
      if (!q) return true;
      const category = getCategoryMeta(tool.category)?.label ?? '';
      return (
        tool.label.toLowerCase().includes(q) ||
        tool.shortLabel.toLowerCase().includes(q) ||
        tool.description.toLowerCase().includes(q) ||
        category.toLowerCase().includes(q) ||
        tool.keywords.some((kw) => kw.includes(q))
      );
    }).map((tool) => ({
      id: tool.id,
      label: tool.label,
      description: tool.description,
      categoryLabel: getCategoryMeta(tool.category)?.label ?? tool.category,
      isRecommended: stagedFiles.length > 0 && matchedToolIds.has(tool.id),
      meta: tool,
    }));

    // If files are staged, float recommended tools to the top in ranked order
    const sortedToolRows =
      stagedFiles.length > 0
        ? [...toolRows].sort((a, b) => {
            if (a.isRecommended && !b.isRecommended) return -1;
            if (!a.isRecommended && b.isRecommended) return 1;
            if (a.isRecommended && b.isRecommended) {
              const rankA = classification.matchingTools.findIndex(
                (t) => t.id === a.id,
              );
              const rankB = classification.matchingTools.findIndex(
                (t) => t.id === b.id,
              );
              return rankA - rankB;
            }
            return 0;
          })
        : toolRows;

    const showHome =
      stagedFiles.length === 0 &&
      (!q || 'home dropzone start overview'.includes(q));

    if (showHome) {
      return [
        {
          id: 'home',
          label: 'Home & Smart Dropzone',
          description: 'Drop files for instant tool matching or browse all tools',
          categoryLabel: 'Workspace',
          isRecommended: false,
        },
        ...sortedToolRows,
      ];
    }

    return sortedToolRows;
  }, [query, stagedFiles, classification.matchingTools]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, stagedFiles.length]);

  const handleChooseRow = (row: PaletteRow) => {
    if (stagedFiles.length > 0 && row.isRecommended) {
      onSelectTool(row.id, stagedFiles);
    } else {
      onSelectTool(row.id);
    }
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) =>
          rows.length === 0 ? 0 : (prev + 1) % rows.length,
        );
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) =>
          rows.length === 0 ? 0 : (prev - 1 + rows.length) % rows.length,
        );
        return;
      }
      if (e.key === 'Enter' && rows[selectedIndex]) {
        e.preventDefault();
        handleChooseRow(rows[selectedIndex]);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  });

  if (!open) return null;

  const totalStagedBytes = stagedFiles.reduce((sum, f) => sum + f.size, 0);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center pt-[10vh] sm:pt-[14vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        className="animate-ld-fade fixed inset-0 bg-slate-950/45 backdrop-blur-xs"
      />

      {/* Palette Window */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setIsDraggingOver(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingOver(false);
          const dropped = Array.from(e.dataTransfer.files);
          if (dropped.length > 0) {
            setStagedFiles((prev) => [...prev, ...dropped]);
          }
        }}
        className="animate-ld-palette relative z-10 w-full max-w-xl rounded-2xl ld-surface-elevated overflow-hidden"
      >
        {/* Drag overlay */}
        {isDraggingOver && (
          <div className="absolute inset-0 z-20 bg-blue-600/10 dark:bg-blue-500/15 backdrop-blur-[2px] border-2 border-dashed border-blue-500 rounded-2xl flex flex-col items-center justify-center gap-2 pointer-events-none">
            <div className="w-11 h-11 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-md">
              <UploadCloud className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-blue-700 dark:text-blue-200">
              Drop files to route to matching tools
            </p>
          </div>
        )}

        {/* Search Input Row */}
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to tool, search actions, or drop files here…"
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={`image/*,.heic,.heif,.tif,.tiff,.avif,.bmp,.ico,.pdf,${OFFICE_ACCEPT_ATTR}`}
            className="hidden"
            onChange={(e) => {
              const picked = e.target.files ? Array.from(e.target.files) : [];
              if (picked.length > 0) {
                setStagedFiles((prev) => [...prev, ...picked]);
              }
              if (fileInputRef.current) fileInputRef.current.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Attach files to route to a tool"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200/90 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
          >
            <FileUp className="w-3 h-3" />
            <span className="hidden sm:inline">Route Files</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Staged Files Strip */}
        {stagedFiles.length > 0 && (
          <div className="px-4 py-2.5 bg-blue-50/70 dark:bg-blue-950/30 border-b border-blue-200/60 dark:border-blue-800/50 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
              <p className="text-xs font-medium text-blue-900 dark:text-blue-200 truncate">
                {stagedFiles.length} file{stagedFiles.length > 1 ? 's' : ''} staged (
                {formatBytes(totalStagedBytes)}) —{' '}
                {classification.matchingTools.length > 0
                  ? `${classification.matchingTools.length} matching tool${classification.matchingTools.length > 1 ? 's' : ''}`
                  : 'no single tool matches all file types'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStagedFiles([])}
              className="text-[11px] font-medium text-blue-700 dark:text-blue-300 hover:underline shrink-0 cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}

        {/* Results */}
        <div className="max-h-[360px] overflow-y-auto p-2 space-y-0.5">
          {rows.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No tools match “{query}”. Try searching for compress, merge, scan, or OCR.
            </div>
          ) : (
            rows.map((row, idx) => {
              const isSelected = idx === selectedIndex;
              const isCurrent = row.id === activeTool;
              const Icon = row.meta?.icon ?? Home;

              return (
                <button
                  key={row.id}
                  type="button"
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => handleChooseRow(row)}
                  className={[
                    'w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer',
                    isSelected
                      ? 'bg-slate-100 dark:bg-slate-800/90'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50',
                  ].join(' ')}
                >
                  <div
                    className={[
                      'w-8 h-8 rounded-lg flex items-center justify-center shrink-0',
                      row.meta
                        ? `${row.meta.accentBg} ${row.meta.accentText}`
                        : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300',
                    ].join(' ')}
                  >
                    <Icon className="w-4 h-4" />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {row.label}
                      </span>
                      {row.isRecommended && (
                        <span className="inline-flex items-center rounded-full bg-blue-600/10 dark:bg-blue-400/15 px-2 py-0.5 text-[10px] font-semibold text-blue-600 dark:text-blue-300 shrink-0">
                          Open with {stagedFiles.length} file
                          {stagedFiles.length > 1 ? 's' : ''}
                        </span>
                      )}
                      {isCurrent && !row.isRecommended && (
                        <span className="inline-flex items-center rounded-full bg-slate-200/80 dark:bg-slate-700/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300 shrink-0">
                          Active
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {row.description}
                    </p>
                  </div>

                  <div className="hidden sm:flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-slate-400 dark:text-slate-500">
                      {row.categoryLabel}
                    </span>
                    {isSelected && (
                      <CornerDownLeft className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="px-4 py-2 border-t border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/60 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <span className="ld-kbd">↑↓</span> Navigate
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="ld-kbd">↵</span> Open
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="ld-kbd">Esc</span> Close
            </span>
          </div>
          <span className="hidden sm:inline">Tip: Drop any PDF, image, DOCX, or PPTX</span>
        </div>
      </div>
    </div>
  );
};
