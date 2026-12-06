import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Camera,
  FileText,
  FolderOpen,
  Image as ImageIcon,
  Lock,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  classifyDroppedFiles,
  detectFileKind,
  getToolsByCategory,
  TOOL_CATEGORIES,
  type ToolMeta,
} from '../registry/tools';
import { OFFICE_ACCEPT_ATTR } from '../utils/officeFormatsCore';
import type { ToolId } from '../types';
import { formatBytes } from '../utils/format';

interface SmartDropzoneHomeProps {
  onLaunchTool: (toolId: Exclude<ToolId, 'home'>, files?: File[]) => void;
  onOpenCommandPalette: () => void;
}

export const SmartDropzoneHome: React.FC<SmartDropzoneHomeProps> = ({
  onLaunchTool,
  onOpenCommandPalette,
}) => {
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [dragOverToolId, setDragOverToolId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const classification = useMemo(
    () => classifyDroppedFiles(stagedFiles),
    [stagedFiles],
  );

  const matchedIds = useMemo(
    () => new Set(classification.matchingTools.map((t) => t.id)),
    [classification.matchingTools],
  );

  const totalBytes = useMemo(
    () => stagedFiles.reduce((sum, f) => sum + f.size, 0),
    [stagedFiles],
  );

  const addFiles = (incoming: File[]) => {
    if (incoming.length === 0) return;
    setStagedFiles((prev) => [...prev, ...incoming]);
  };

  const removeFileAt = (idx: number) => {
    setStagedFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleCardLaunch = (tool: ToolMeta) => {
    if (stagedFiles.length > 0 && matchedIds.has(tool.id)) {
      const filesToPass = [...stagedFiles];
      setStagedFiles([]);
      onLaunchTool(tool.id, filesToPass);
      return;
    }
    onLaunchTool(tool.id);
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 sm:pt-9 pb-28 lg:pb-12 space-y-8">
      {/* Compact Hero + Smart File-First Dropzone */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-2.5">
              <Lock className="w-3 h-3 text-emerald-500" />
              <span>100% Local • Zero Uploads</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
              PDF & Image Tools
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Scan, convert, edit, and compress PDFs & images. 100% in your browser—your files never leave your device.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onLaunchTool('scan')}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-2 text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              <span>Camera Scanner</span>
            </button>
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="hidden sm:inline-flex items-center gap-2 rounded-xl ld-surface hover:bg-slate-50 dark:hover:bg-slate-800/70 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
            >
              <span>Quick Jump</span>
              <span className="ld-kbd">⌘K</span>
            </button>
          </div>
        </div>

        {/* Smart File-First Dropzone */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            setIsDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            addFiles(Array.from(e.dataTransfer.files));
          }}
          className={[
            'group relative rounded-2xl border transition-all cursor-pointer select-none px-5 py-7 sm:py-8',
            isDragging
              ? 'border-blue-500 bg-blue-50/75 dark:bg-blue-950/35 ring-4 ring-blue-500/10'
              : 'border-dashed border-slate-300/90 dark:border-slate-700/90 bg-white/80 dark:bg-slate-900/60 hover:border-blue-400 dark:hover:border-blue-500/70 hover:bg-white dark:hover:bg-slate-900/90',
          ].join(' ')}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={`image/*,.heic,.heif,.tif,.tiff,.avif,.bmp,.ico,.pdf,application/pdf,${OFFICE_ACCEPT_ATTR}`}
            className="hidden"
            onChange={(e) => {
              const picked = e.target.files ? Array.from(e.target.files) : [];
              addFiles(picked);
              if (fileInputRef.current) fileInputRef.current.value = '';
            }}
          />

          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex flex-col sm:flex-row items-center gap-4 text-center sm:text-left">
              <div
                className={[
                  'w-12 h-12 rounded-2xl flex items-center justify-center transition-transform group-hover:scale-105 shrink-0',
                  isDragging
                    ? 'bg-blue-600 text-white'
                    : 'bg-blue-500/10 dark:bg-blue-400/10 text-blue-600 dark:text-blue-400',
                ].join(' ')}
              >
                <UploadCloud className="w-6 h-6" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {stagedFiles.length > 0
                    ? 'Drop more files or pick a recommended action below'
                    : 'Drag & drop PDFs, images, Word, or Presentation files here'}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Supports batch selection • 100% client-side processing • Zero uploads
                </p>
              </div>
            </div>

            <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 shrink-0">
              <FolderOpen className="w-3.5 h-3.5 text-slate-400" />
              Browse Files
            </span>
          </div>
        </div>

        {/* Staged Files + Smart 1-Click Launch Suggestions */}
        {stagedFiles.length > 0 && (
          <div className="animate-ld-fade rounded-2xl ld-surface p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h2 className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {stagedFiles.length} file{stagedFiles.length > 1 ? 's' : ''} ready (
                  {formatBytes(totalBytes)})
                </h2>
                {classification.detectedKinds.map((kind) => (
                  <span
                    key={kind}
                    className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300"
                  >
                    {classification.counts[kind]} {kind}
                  </span>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setStagedFiles([])}
                className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
              >
                Clear selection
              </button>
            </div>

            {/* File chips */}
            <div className="flex flex-wrap gap-1.5">
              {stagedFiles.map((file, idx) => {
                const kind = detectFileKind(file);
                return (
                  <div
                    key={`${file.name}-${file.size}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/90 dark:border-slate-700/80 bg-slate-50/90 dark:bg-slate-800/70 px-2.5 py-1 text-xs text-slate-700 dark:text-slate-200 max-w-full"
                  >
                    {kind === 'image' ? (
                      <ImageIcon className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                    )}
                    <span className="truncate max-w-[180px] font-medium">
                      {file.name}
                    </span>
                    <span className="text-[10px] text-slate-400 shrink-0">
                      {formatBytes(file.size)}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeFileAt(idx)}
                      aria-label={`Remove ${file.name}`}
                      className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>

            {/* 1-Click Matching Tool Pills */}
            {classification.matchingTools.length > 0 ? (
              <div className="space-y-2">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  1-Click Launch Matching Tools
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {classification.matchingTools.map((tool, idx) => {
                    const Icon = tool.icon;
                    const isPrimary = idx === 0;
                    return (
                      <button
                        key={tool.id}
                        type="button"
                        onClick={() => handleCardLaunch(tool)}
                        className={[
                          'flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-all cursor-pointer',
                          isPrimary
                            ? 'border-blue-500/40 bg-blue-50/70 dark:bg-blue-950/40 hover:bg-blue-100/70 dark:hover:bg-blue-900/40'
                            : 'border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900/60 hover:border-blue-400/60 hover:bg-slate-50 dark:hover:bg-slate-800/80',
                        ].join(' ')}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${tool.accentBg} ${tool.accentText}`}
                          >
                            <Icon className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {tool.label}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              Launch with {stagedFiles.length} file
                              {stagedFiles.length > 1 ? 's' : ''}
                            </p>
                          </div>
                        </div>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                No single tool accepts that combination of file types. Remove mixed files
                or launch a specific tool below.
              </p>
            )}
          </div>
        )}
      </section>

      {/* Categorized Tool Directory */}
      <section className="space-y-7">
        {TOOL_CATEGORIES.map((category) => {
          const tools = getToolsByCategory(category.id);
          return (
            <div key={category.id} className="space-y-3">
              <div className="flex items-baseline justify-between gap-2 border-b border-slate-200/70 dark:border-slate-800/80 pb-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {category.label}
                </h2>
                <span className="text-[11px] text-slate-400 dark:text-slate-500 hidden sm:inline">
                  {category.description}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                {tools.map((tool) => {
                  const Icon = tool.icon;
                  const hasStaged = stagedFiles.length > 0;
                  const isMatch = hasStaged && matchedIds.has(tool.id);
                  const isDimmed = hasStaged && !isMatch;
                  const isCardDragTarget = dragOverToolId === tool.id;

                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => handleCardLaunch(tool)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setDragOverToolId(tool.id);
                      }}
                      onDragLeave={(e) => {
                        e.stopPropagation();
                        setDragOverToolId((prev) =>
                          prev === tool.id ? null : prev,
                        );
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setDragOverToolId(null);
                        const dropped = Array.from(e.dataTransfer.files);
                        if (dropped.length > 0) {
                          onLaunchTool(tool.id, dropped);
                        }
                      }}
                      className={[
                        'group relative flex flex-col justify-between rounded-2xl p-4 text-left transition-all cursor-pointer ld-surface',
                        isCardDragTarget
                          ? 'ring-2 ring-blue-500 border-blue-500 bg-blue-50/50 dark:bg-blue-950/30'
                          : isMatch
                            ? 'ring-2 ring-blue-500/40 border-blue-500/50 hover:border-blue-500'
                            : 'hover:border-slate-300 dark:hover:border-slate-700 hover:-translate-y-0.5',
                        isDimmed ? 'opacity-45 hover:opacity-85' : '',
                      ].join(' ')}
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <span
                            className={`w-9 h-9 rounded-xl flex items-center justify-center transition-transform group-hover:scale-105 ${tool.accentBg} ${tool.accentText}`}
                          >
                            <Icon className="w-[18px] h-[18px]" />
                          </span>
                          <span className="rounded-md bg-slate-100/90 dark:bg-slate-800/90 px-2 py-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                            {tool.acceptsLabel}
                          </span>
                        </div>

                        <div>
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                            <span>{tool.label}</span>
                          </h3>
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-2">
                            {tool.description}
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[11px] font-medium">
                        <span
                          className={
                            isMatch
                              ? 'text-blue-600 dark:text-blue-400'
                              : 'text-slate-400 dark:text-slate-500 group-hover:text-slate-700 dark:group-hover:text-slate-300'
                          }
                        >
                          {isMatch
                            ? `Open with ${stagedFiles.length} file${stagedFiles.length > 1 ? 's' : ''}`
                            : 'Open tool'}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 group-hover:translate-x-0.5 transition-transform" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
};
