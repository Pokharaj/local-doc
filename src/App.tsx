import React, { useCallback, useEffect, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Home,
  LayoutGrid,
  Menu,
  Minimize2,
  Moon,
  Scissors,
  Search,
  Sun,
  X,
} from 'lucide-react';
import localdocLogo from './assets/icon-128.png';
import { CommandPalette } from './components/CommandPalette';
import { CompressorTool } from './components/CompressorTool';
import { ExtractTextTool } from './components/ExtractTextTool';
import { ImageConverterTool } from './components/ImageConverterTool';
import { ImagesToPdfTool } from './components/ImagesToPdfTool';
import { MergeSplitTool } from './components/MergeSplitTool';
import { OfficeToPdfTool } from './components/OfficeToPdfTool';
import { OrganizePagesTool } from './components/OrganizePagesTool';
import { PdfSecurityTool } from './components/PdfSecurityTool';
import { PdfToImagesTool } from './components/PdfToImagesTool';
import { PrivacyPopover } from './components/PrivacyPopover';
import { ScannerTool } from './components/ScannerTool';
import { SmartDropzoneHome } from './components/SmartDropzoneHome';
import { ToastContainer } from './components/ToastContainer';
import { WatermarkTool } from './components/WatermarkTool';
import {
  getToolMeta,
  getToolsByCategory,
  TOOL_CATEGORIES,
} from './registry/tools';
import type {
  ToastItem,
  ToastVariant,
  ToolId,
  ToolWorkspaceProps,
} from './types';
import { createUid } from './utils/format';

type ActiveToolKey = Exclude<ToolId, 'home'>;

const TOOL_COMPONENTS: Record<ActiveToolKey, React.FC<ToolWorkspaceProps>> = {
  scan: ScannerTool,
  images: ImagesToPdfTool,
  office: OfficeToPdfTool,
  'pdf-to-images': PdfToImagesTool,
  'image-convert': ImageConverterTool,
  compress: CompressorTool,
  'merge-split': MergeSplitTool,
  'organize-pages': OrganizePagesTool,
  watermark: WatermarkTool,
  security: PdfSecurityTool,
  'extract-text': ExtractTextTool,
};

const ALL_TOOL_KEYS = Object.keys(TOOL_COMPONENTS) as ActiveToolKey[];

export function App() {
  const [activeTool, setActiveTool] = useState<ToolId>('home');
  const [visitedTools, setVisitedTools] = useState<Set<ToolId>>(
    () => new Set(['home']),
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('localdoc-sidebar-collapsed') === 'true';
  });
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const saved = localStorage.getItem('localdoc-theme');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });

  const [pendingFilesByTool, setPendingFilesByTool] = useState<
    Partial<Record<ToolId, File[]>>
  >({});
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem('localdoc-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  useEffect(() => {
    localStorage.setItem(
      'localdoc-sidebar-collapsed',
      sidebarCollapsed ? 'true' : 'false',
    );
  }, [sidebarCollapsed]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, variant: ToastVariant = 'info') => {
      const id = createUid();
      setToasts((prev) => [...prev.slice(-3), { id, message, variant }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    [],
  );

  // Global Cmd+K / Ctrl+K shortcut for Command Palette
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileDrawerOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileDrawerOpen]);

  const navigateToTool = useCallback(
    (toolId: ToolId, files?: File[]) => {
      setActiveTool(toolId);
      setVisitedTools((prev) => {
        if (prev.has(toolId)) return prev;
        const next = new Set(prev);
        next.add(toolId);
        return next;
      });
      setMobileDrawerOpen(false);

      if (files && files.length > 0 && toolId !== 'home') {
        const filesCopy = [...files];
        setPendingFilesByTool((prev) => ({
          ...prev,
          [toolId]: filesCopy,
        }));
        const meta = getToolMeta(toolId);
        notify(
          `Loaded ${filesCopy.length} file${filesCopy.length > 1 ? 's' : ''} into ${meta?.shortLabel ?? toolId}.`,
          'info',
        );
      }
    },
    [notify],
  );

  const consumeInitialFiles = useCallback((toolId: ToolId) => {
    setPendingFilesByTool((prev) => {
      if (!prev[toolId]) return prev;
      const next = { ...prev };
      delete next[toolId];
      return next;
    });
  }, []);

  const handleBackHome = useCallback(() => {
    navigateToTool('home');
  }, [navigateToTool]);

  const handleOpenCommandPalette = useCallback(() => {
    setCommandPaletteOpen(true);
  }, []);

  const renderSidebarLinks = (collapsed: boolean, onSelect?: () => void) => (
    <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
      <div>
        <button
          type="button"
          onClick={() => {
            navigateToTool('home');
            onSelect?.();
          }}
          title={collapsed ? 'Home & Smart Dropzone' : undefined}
          className={[
            'w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium transition-colors cursor-pointer',
            collapsed ? 'justify-center' : '',
            activeTool === 'home'
              ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80',
          ].join(' ')}
        >
          <Home className="w-4 h-4 shrink-0" />
          {!collapsed && <span className="truncate">Home & Dropzone</span>}
        </button>
      </div>

      {TOOL_CATEGORIES.map((category) => {
        const tools = getToolsByCategory(category.id);
        return (
          <div key={category.id} className="space-y-1">
            {!collapsed ? (
              <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                {category.label}
              </p>
            ) : (
              <div className="mx-2 my-1.5 border-t border-slate-200/70 dark:border-slate-800/80" />
            )}
            {tools.map((tool) => {
              const Icon = tool.icon;
              const isActive = activeTool === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => {
                    navigateToTool(tool.id);
                    onSelect?.();
                  }}
                  title={collapsed ? tool.label : undefined}
                  className={[
                    'w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 text-xs font-medium transition-colors cursor-pointer',
                    collapsed ? 'justify-center' : '',
                    isActive
                      ? 'bg-blue-500/10 dark:bg-blue-400/15 text-blue-700 dark:text-blue-300 font-semibold'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100/90 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100',
                  ].join(' ')}
                >
                  <Icon
                    className={[
                      'w-4 h-4 shrink-0',
                      isActive
                        ? 'text-blue-600 dark:text-blue-400'
                        : 'text-slate-400 dark:text-slate-500',
                    ].join(' ')}
                  />
                  {!collapsed && (
                    <span className="truncate">{tool.shortLabel}</span>
                  )}
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[var(--ld-bg-app)] text-slate-900 dark:text-slate-100">
      {/* Desktop Collapsible Sidebar */}
      <aside
        aria-label="Workspace navigation"
        className={[
          'hidden lg:flex flex-col shrink-0 sticky top-0 h-screen border-r border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-slate-900/75 backdrop-blur-md transition-[width] duration-200',
          sidebarCollapsed ? 'w-[68px]' : 'w-[244px]',
        ].join(' ')}
      >
        <div
          className={[
            'h-14 px-3 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center',
            sidebarCollapsed ? 'justify-center' : 'justify-between',
          ].join(' ')}
        >
          <button
            type="button"
            onClick={handleBackHome}
            className="flex items-center gap-2.5 min-w-0 cursor-pointer"
          >
            <img
              src={localdocLogo}
              alt="PDF & Image Tools"
              className="w-8 h-8 rounded-xl shadow-xs shrink-0 object-cover"
            />
            {!sidebarCollapsed && (
              <div className="text-left min-w-0">
                <p className="text-sm font-bold tracking-tight leading-tight truncate">
                  PDF & Image Tools
                </p>
                <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5 truncate">
                  100% Local Studio
                </p>
              </div>
            )}
          </button>

          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
        </div>

        {renderSidebarLinks(sidebarCollapsed)}

        {sidebarCollapsed && (
          <div className="p-2.5 border-t border-slate-200/80 dark:border-slate-800/80 flex justify-center">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Global Top Header */}
        <header className="sticky top-0 z-30 h-14 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-slate-900/80 backdrop-blur-md">
          <div className="h-full px-2.5 sm:px-5 flex items-center justify-between gap-1.5 sm:gap-2.5">
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                aria-label="Open tool navigation"
                className="lg:hidden w-11 h-11 sm:w-9 sm:h-9 shrink-0 flex items-center justify-center rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <Menu className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={handleBackHome}
                className="lg:hidden flex items-center gap-1.5 min-h-[44px] min-w-0 cursor-pointer"
              >
                <img
                  src={localdocLogo}
                  alt="PDF & Image Tools"
                  className="w-7 h-7 rounded-lg shadow-xs shrink-0 object-cover"
                />
                <span className="text-xs sm:text-sm font-bold tracking-tight leading-tight text-left">
                  PDF & Image Tools
                </span>
              </button>

              {/* Search / Command Palette Trigger */}
              <button
                type="button"
                onClick={handleOpenCommandPalette}
                className="hidden sm:flex items-center justify-between gap-3 w-64 md:w-80 rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-800/60 hover:bg-slate-100/90 dark:hover:bg-slate-800 px-3 py-1.5 text-xs text-slate-500 dark:text-slate-400 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 truncate">
                  <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">Search tools or drop files…</span>
                </span>
                <span className="ld-kbd shrink-0">⌘K</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={handleOpenCommandPalette}
                aria-label="Open command palette"
                className="sm:hidden w-11 h-11 shrink-0 flex items-center justify-center rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <Search className="w-4 h-4" />
              </button>

              <PrivacyPopover />

              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                aria-label="Toggle color theme"
                title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                className="w-11 h-11 sm:w-8 sm:h-8 shrink-0 rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
              >
                {darkMode ? (
                  <Sun className="w-4 h-4 text-amber-400" />
                ) : (
                  <Moon className="w-4 h-4 text-slate-600" />
                )}
              </button>
            </div>
          </div>
        </header>

        {/* Active Workspace */}
        <main className="flex-1">
          {activeTool === 'home' && (
            <SmartDropzoneHome
              onLaunchTool={(toolId, files) => navigateToTool(toolId, files)}
              onOpenCommandPalette={handleOpenCommandPalette}
            />
          )}

          {/* Render visited tools and preserve state across tool switches */}
          {ALL_TOOL_KEYS.map((toolId) => {
            if (!visitedTools.has(toolId)) return null;
            const ToolComponent = TOOL_COMPONENTS[toolId];
            return (
              <section
                key={toolId}
                className={activeTool === toolId ? 'block' : 'hidden'}
              >
                <ToolComponent
                  initialFiles={pendingFilesByTool[toolId]}
                  onConsumeInitialFiles={() => consumeInitialFiles(toolId)}
                  onBackHome={handleBackHome}
                  onSwitchTool={navigateToTool}
                  onOpenCommandPalette={handleOpenCommandPalette}
                  onNotify={notify}
                />
              </section>
            );
          })}
        </main>
      </div>

      {/* Mobile Slide-Over Drawer */}
      {mobileDrawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-[60] flex"
          role="dialog"
          aria-modal="true"
          aria-label="Tool directory drawer"
        >
          <div
            onClick={() => setMobileDrawerOpen(false)}
            className="animate-ld-fade fixed inset-0 bg-slate-950/50 backdrop-blur-[2px]"
          />
          <aside className="relative z-10 w-72 max-w-[82vw] h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl">
            <div className="h-14 px-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src={localdocLogo}
                  alt="PDF & Image Tools"
                  className="w-7 h-7 rounded-lg shadow-xs shrink-0 object-cover"
                />
                <span className="text-sm font-bold truncate">PDF & Image Tools</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close drawer"
                className="w-11 h-11 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderSidebarLinks(false, () => setMobileDrawerOpen(false))}
          </aside>
        </div>
      )}

      {/* Mobile Sticky Bottom Navigation + Camera Scanner FAB */}
      <nav
        aria-label="Mobile quick navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 border-t border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-1 grid grid-cols-5 items-center"
      >
        <button
          type="button"
          onClick={handleBackHome}
          className={[
            'flex flex-col items-center justify-center gap-0.5 min-h-[44px] py-1 text-[10px] font-medium cursor-pointer',
            activeTool === 'home'
              ? 'text-blue-600 dark:text-blue-400'
              : 'text-slate-500 dark:text-slate-400',
          ].join(' ')}
        >
          <Home className="w-4 h-4" />
          <span>Home</span>
        </button>

        <button
          type="button"
          onClick={() => navigateToTool('compress')}
          className={[
            'flex flex-col items-center justify-center gap-0.5 min-h-[44px] py-1 text-[10px] font-medium cursor-pointer',
            activeTool === 'compress'
              ? 'text-blue-600 dark:text-blue-400'
              : 'text-slate-500 dark:text-slate-400',
          ].join(' ')}
        >
          <Minimize2 className="w-4 h-4" />
          <span>Compress</span>
        </button>

        {/* Centered Camera Scanner FAB */}
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => navigateToTool('scan')}
            aria-label="Open Camera Scanner"
            className={[
              '-mt-6 w-12 h-12 rounded-2xl flex items-center justify-center shadow-lg transition-transform active:scale-95 cursor-pointer',
              activeTool === 'scan'
                ? 'bg-blue-700 text-white ring-4 ring-blue-500/25'
                : 'bg-blue-600 hover:bg-blue-700 text-white ring-4 ring-white dark:ring-slate-900',
            ].join(' ')}
          >
            <Camera className="w-5 h-5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => navigateToTool('merge-split')}
          className={[
            'flex flex-col items-center justify-center gap-0.5 min-h-[44px] py-1 text-[10px] font-medium cursor-pointer',
            activeTool === 'merge-split'
              ? 'text-blue-600 dark:text-blue-400'
              : 'text-slate-500 dark:text-slate-400',
          ].join(' ')}
        >
          <Scissors className="w-4 h-4" />
          <span>Merge</span>
        </button>

        <button
          type="button"
          onClick={() => setMobileDrawerOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 min-h-[44px] py-1 text-[10px] font-medium text-slate-500 dark:text-slate-400 cursor-pointer"
        >
          <LayoutGrid className="w-4 h-4" />
          <span>Tools</span>
        </button>
      </nav>

      {/* Command Palette & Toasts */}
      <CommandPalette
        open={commandPaletteOpen}
        activeTool={activeTool}
        onClose={() => setCommandPaletteOpen(false)}
        onSelectTool={(toolId, files) => navigateToTool(toolId, files)}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
