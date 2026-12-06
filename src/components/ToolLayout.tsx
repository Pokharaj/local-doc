import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ChevronRight,
  Home,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { getCategoryMeta, getToolMeta } from '../registry/tools';
import type { ToolId } from '../types';

interface ToolLayoutProps {
  toolId: Exclude<ToolId, 'home'>;
  onBackHome: () => void;
  onOpenCommandPalette: () => void;
  headerActions?: React.ReactNode;
  inspector?: React.ReactNode;
  inspectorTitle?: string;
  inspectorFooter?: React.ReactNode;
  inspectorSummary?: string;
  children: React.ReactNode;
}

export const ToolLayout: React.FC<ToolLayoutProps> = ({
  toolId,
  onBackHome,
  onOpenCommandPalette,
  headerActions,
  inspector,
  inspectorTitle = 'Inspector',
  inspectorFooter,
  inspectorSummary,
  children,
}) => {
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  const meta = getToolMeta(toolId);
  const categoryMeta = meta ? getCategoryMeta(meta.category) : undefined;
  const Icon = meta?.icon;

  useEffect(() => {
    if (!mobileSheetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileSheetOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mobileSheetOpen]);

  return (
    <div className="flex flex-col min-h-full">
      {/* Zone 1: Unified Tool Top Bar */}
      <div className="border-b border-slate-200/80 dark:border-slate-800/80 bg-white/75 dark:bg-slate-900/65 backdrop-blur-md">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBackHome}
              title="Back to Home"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 px-2.5 py-1.5 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 text-xs font-medium text-slate-600 dark:text-slate-300 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Home</span>
            </button>

            {/* Breadcrumb */}
            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 min-w-0"
            >
              <button
                type="button"
                onClick={onBackHome}
                className="hidden md:inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-200 transition-colors cursor-pointer"
              >
                <Home className="w-3 h-3" />
                <span>Workspace</span>
              </button>
              {categoryMeta && (
                <>
                  <ChevronRight className="hidden md:block w-3.5 h-3.5 text-slate-300 dark:text-slate-600 shrink-0" />
                  <span className="hidden md:inline truncate">
                    {categoryMeta.label}
                  </span>
                </>
              )}
              <ChevronRight className="hidden sm:block w-3.5 h-3.5 text-slate-300 dark:text-slate-600 shrink-0" />
              <div className="flex items-center gap-1.5 min-w-0">
                {Icon && meta && (
                  <span
                    className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${meta.accentBg} ${meta.accentText}`}
                  >
                    <Icon className="w-3 h-3" />
                  </span>
                )}
                <h2 className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {meta?.label ?? toolId}
                </h2>
              </div>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {headerActions}
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 px-2.5 py-1.5 min-h-[44px] sm:min-h-0 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-slate-400" />
              <span>Switch Tool</span>
              <span className="hidden sm:inline-flex ld-kbd ml-0.5">⌘K</span>
            </button>
          </div>
        </div>
      </div>

      {/* Zone 2 & 3: Main Canvas + Right Desktop Inspector */}
      <div className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 pb-24 lg:pb-8">
        {inspector ? (
          <div className="flex flex-col lg:flex-row gap-5 items-start">
            {/* Left/Center Main Canvas */}
            <div className="flex-1 min-w-0 w-full">{children}</div>

            {/* Right Desktop Inspector */}
            <aside
              aria-label={inspectorTitle}
              className="hidden lg:flex flex-col w-[340px] xl:w-[360px] shrink-0 sticky top-20 rounded-2xl ld-surface overflow-hidden max-h-[calc(100vh-6.5rem)]"
            >
              <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                    {inspectorTitle}
                  </h3>
                </div>
              </div>
              <div className="p-4 overflow-y-auto flex-1 space-y-4">{inspector}</div>
              {inspectorFooter && (
                <div className="p-4 border-t border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/50">
                  {inspectorFooter}
                </div>
              )}
            </aside>
          </div>
        ) : (
          <div className="w-full">{children}</div>
        )}
      </div>

      {/* Mobile Inspector Trigger Pill + Bottom Sheet */}
      {inspector && (
        <>
          <div className="lg:hidden fixed bottom-[4.6rem] inset-x-4 z-30 flex justify-center pointer-events-none">
            <button
              type="button"
              onClick={() => setMobileSheetOpen(true)}
              className="pointer-events-auto inline-flex items-center gap-2 rounded-full ld-surface-elevated px-4 py-2.5 min-h-[44px] text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>{inspectorTitle}</span>
              {inspectorSummary && (
                <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400 border-l border-slate-200 dark:border-slate-700 pl-2">
                  {inspectorSummary}
                </span>
              )}
            </button>
          </div>

          {mobileSheetOpen && (
            <div
              className="lg:hidden fixed inset-0 z-[60] flex flex-col justify-end"
              role="dialog"
              aria-modal="true"
              aria-label={inspectorTitle}
            >
              <div
                onClick={() => setMobileSheetOpen(false)}
                className="animate-ld-fade fixed inset-0 bg-slate-950/50 backdrop-blur-[2px]"
              />
              <div className="animate-ld-sheet relative z-10 rounded-t-3xl bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shadow-2xl max-h-[82vh] flex flex-col">
                <div className="flex justify-center pt-2.5 pb-1">
                  <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
                </div>
                <div className="px-4 py-2.5 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {inspectorTitle}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileSheetOpen(false)}
                    aria-label="Close inspector"
                    className="w-11 h-11 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-4 overflow-y-auto space-y-4 flex-1">
                  {inspector}
                </div>
                {inspectorFooter && (
                  <div className="p-4 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60">
                    {inspectorFooter}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
