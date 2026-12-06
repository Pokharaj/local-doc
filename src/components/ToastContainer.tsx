import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import type { ToastItem } from '../types';

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

const VARIANT_STYLES = {
  info: {
    icon: Info,
    iconColor: 'text-blue-600 dark:text-blue-400',
    ring: 'border-slate-200/90 dark:border-slate-700/80',
  },
  success: {
    icon: CheckCircle2,
    iconColor: 'text-emerald-600 dark:text-emerald-400',
    ring: 'border-emerald-500/30 dark:border-emerald-400/25',
  },
  error: {
    icon: AlertCircle,
    iconColor: 'text-rose-600 dark:text-rose-400',
    ring: 'border-rose-500/30 dark:border-rose-400/25',
  },
};

export const ToastContainer: React.FC<ToastContainerProps> = ({
  toasts,
  onDismiss,
}) => {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Notifications"
      className="fixed bottom-20 lg:bottom-5 right-4 sm:right-5 z-40 flex flex-col gap-2 w-[calc(100vw-2rem)] max-w-sm pointer-events-none"
    >
      {toasts.map((toast) => {
        const cfg = VARIANT_STYLES[toast.variant];
        const Icon = cfg.icon;
        return (
          <div
            key={toast.id}
            role="status"
            className={[
              'animate-ld-toast pointer-events-auto flex items-start gap-2.5 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border px-3.5 py-2.5 shadow-lg',
              cfg.ring,
            ].join(' ')}
          >
            <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${cfg.iconColor}`} />
            <p className="flex-1 text-xs font-medium text-slate-800 dark:text-slate-100 leading-relaxed">
              {toast.message}
            </p>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
              className="p-0.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
