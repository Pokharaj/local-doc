import React, { useEffect, useState } from 'react';
import {
  Camera,
  FileText,
  Images,
  KeyRound,
  Layers,
  Lock,
  Minimize2,
  Moon,
  Sun,
} from 'lucide-react';
import type { ChainedPdfPayload, ToolId } from './types';
import { createUid } from './utils/format';
import { ScannerTool } from './components/ScannerTool';
import { ImagesToPdfTool } from './components/ImagesToPdfTool';
import { OfficeToPdfTool } from './components/OfficeToPdfTool';
import { PdfToolsPanel } from './components/PdfToolsPanel';
import { CompressorTool } from './components/CompressorTool';
import { PdfSecurityTool } from './components/PdfSecurityTool';

const TOOLS: Array<{
  id: ToolId;
  label: string;
  mediumLabel?: string;
  shortLabel: string;
  description: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'scan',
    label: 'Scan to PDF',
    shortLabel: 'Scan',
    description: 'Capture multi-page docs with camera, perspective crop & filters',
    icon: Camera,
  },
  {
    id: 'images',
    label: 'Images to PDF',
    shortLabel: 'Images',
    description: 'Combine PNG, JPEG, WebP, or SVG images into a custom PDF',
    icon: Images,
  },
  {
    id: 'office',
    label: 'DOCX / PPTX to PDF',
    mediumLabel: 'Office to PDF',
    shortLabel: 'Office',
    description: 'Preview and convert Word & PowerPoint files locally to PDF',
    icon: FileText,
  },
  {
    id: 'pdf',
    label: 'PDF Tools',
    shortLabel: 'PDF Tools',
    description: 'Merge, split, rotate, delete, extract pages, and add watermarks',
    icon: Layers,
  },
  {
    id: 'compress',
    label: 'Compress',
    mediumLabel: 'Compress',
    shortLabel: 'Compress',
    description: 'Shrink image and PDF file sizes with presets & comparison',
    icon: Minimize2,
  },
  {
    id: 'security',
    label: 'Lock / Unlock PDF',
    mediumLabel: 'Lock / Unlock',
    shortLabel: 'Protect',
    description: 'Password-encrypt (AES-256) or decrypt PDFs locally',
    icon: KeyRound,
  },
];

export function App() {
  const [activeTool, setActiveTool] = useState<ToolId>('scan');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const saved = localStorage.getItem('localdoc-theme');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });

  const [chainedPdf, setChainedPdf] = useState<ChainedPdfPayload | null>(null);
  const [chainNotice, setChainNotice] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem('localdoc-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  const handleSendPdfToCompress = (
    sourceTool: Exclude<ToolId, 'compress'>,
    file: File,
  ) => {
    setChainedPdf({ id: createUid(), file, sourceTool });
    setActiveTool('compress');
    setChainNotice(`Loaded "${file.name}" into Compressor. Ready to shrink!`);
    setTimeout(() => setChainNotice(null), 4500);
  };

  const currentMeta = TOOLS.find((t) => t.id === activeTool) ?? TOOLS[0];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-slate-900/85 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight">LocalDoc</h1>
                <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  <Lock className="w-3 h-3" />
                  100% processed in your browser
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 hidden md:block">
                Private zero-upload document scanner, converter & compressor
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="sm:hidden inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
              <Lock className="w-2.5 h-2.5" />
              Local-only
            </span>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label="Toggle color theme"
              title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center transition-colors cursor-pointer"
            >
              {darkMode ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-600" />
              )}
            </button>
          </div>
        </div>

        {/* Tool Switcher Tabs */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pb-3 pt-1">
          <nav
            aria-label="Document tools"
            className="grid grid-cols-3 sm:grid-cols-6 gap-1 sm:gap-1.5 rounded-2xl bg-slate-100 dark:bg-slate-950 p-1 sm:p-1.5 border border-slate-200/80 dark:border-slate-800"
          >
            {TOOLS.map((tool) => {
              const Icon = tool.icon;
              const isActive = activeTool === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => setActiveTool(tool.id)}
                  className={[
                    'flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 rounded-xl px-1.5 sm:px-2.5 py-2 sm:py-2.5 text-[11px] sm:text-sm leading-tight font-semibold transition-all cursor-pointer min-w-0',
                    isActive
                      ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-white/50 dark:hover:bg-slate-900/50',
                  ].join(' ')}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="hidden xl:inline truncate">{tool.label}</span>
                  <span className="hidden sm:inline xl:hidden truncate">
                    {tool.shortLabel}
                  </span>
                  <span className="sm:hidden whitespace-nowrap">{tool.shortLabel}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold tracking-tight">{currentMeta.label}</h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              {currentMeta.description}
            </p>
          </div>
          {chainNotice && (
            <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 px-3.5 py-2 text-xs font-medium text-blue-700 dark:text-blue-200">
              {chainNotice}
            </div>
          )}
        </div>

        {/* Keep tool panels mounted to preserve user work across tab switches */}
        <section className={activeTool === 'scan' ? 'block' : 'hidden'}>
          <ScannerTool
            onSendPdfToCompress={(file) => handleSendPdfToCompress('scan', file)}
          />
        </section>

        <section className={activeTool === 'images' ? 'block' : 'hidden'}>
          <ImagesToPdfTool
            onSendPdfToCompress={(file) => handleSendPdfToCompress('images', file)}
          />
        </section>

        <section className={activeTool === 'office' ? 'block' : 'hidden'}>
          <OfficeToPdfTool
            onSendPdfToCompress={(file) => handleSendPdfToCompress('office', file)}
          />
        </section>

        <section className={activeTool === 'pdf' ? 'block' : 'hidden'}>
          <PdfToolsPanel
            onSendPdfToCompress={(file) => handleSendPdfToCompress('pdf', file)}
          />
        </section>

        <section className={activeTool === 'compress' ? 'block' : 'hidden'}>
          <CompressorTool
            chainedPdf={chainedPdf}
            onConsumeChainedPdf={() => setChainedPdf(null)}
          />
        </section>

        <section className={activeTool === 'security' ? 'block' : 'hidden'}>
          <PdfSecurityTool
            onSendPdfToCompress={(file) => handleSendPdfToCompress('security', file)}
          />
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800/80 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
        LocalDoc — All scanning, conversions, and compression run 100% locally in your
        browser. Zero files are uploaded.
      </footer>
    </div>
  );
}

export default App;
