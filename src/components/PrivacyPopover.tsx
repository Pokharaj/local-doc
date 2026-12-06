import React, { useEffect, useRef, useState } from 'react';
import { Check, Cpu, Lock, ShieldCheck, WifiOff, X } from 'lucide-react';

export const PrivacyPopover: React.FC = () => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="inline-flex items-center justify-center gap-1 sm:gap-1.5 rounded-full border border-emerald-500/25 dark:border-emerald-400/25 bg-emerald-50/90 dark:bg-emerald-950/50 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/50 px-2 sm:px-2.5 py-1 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 shrink-0 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 transition-colors cursor-pointer whitespace-nowrap"
      >
        <span className="relative flex h-1.5 w-1.5 shrink-0">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
          <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500" />
        </span>
        <Lock className="w-3 h-3 shrink-0" />
        <span className="hidden sm:inline">100% Local • Zero Uploads</span>
        <span className="sm:hidden">100% Local</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Local processing privacy details"
          className="animate-ld-palette absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl ld-surface-elevated p-4 z-50 text-left"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Private Browser Studio
                </p>
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                  Zero network file transfers
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close privacy details"
              className="w-11 h-11 sm:w-7 sm:h-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <ul className="mt-3.5 space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
            <li className="flex items-start gap-2">
              <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
              <span>
                Every PDF edit, scan, conversion, and encryption runs directly on your
                device CPU & memory.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <WifiOff className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
              <span>
                Your documents never touch a backend server, cloud bucket, or analytics
                endpoint.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <Cpu className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
              <span>
                Closing or refreshing the tab automatically clears all processed bytes
                from memory.
              </span>
            </li>
          </ul>

          <div className="mt-3.5 pt-3 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap gap-1.5">
            {['PDF.js', 'pdf-lib', 'Canvas 2D', 'AES-256'].map((tech) => (
              <span
                key={tech}
                className="rounded-md bg-slate-100 dark:bg-slate-800/90 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300"
              >
                {tech}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
