import React, { useRef, useState } from 'react';
import { UploadCloud } from 'lucide-react';

interface DropZoneProps {
  accept: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  title: string;
  subtitle: string;
  compact?: boolean;
  disabled?: boolean;
}

export const DropZone: React.FC<DropZoneProps> = ({
  accept,
  multiple = true,
  onFiles,
  title,
  subtitle,
  compact = false,
  disabled = false,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || disabled) return;
    onFiles(Array.from(fileList));
    if (inputRef.current) inputRef.current.value = '';
  };

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      onClick={() => !disabled && inputRef.current?.click()}
      onKeyDown={(e) => {
        if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setIsDragging(true);
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        setIsDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        handleFiles(e.dataTransfer.files);
      }}
      className={[
        'group relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed text-center transition-all cursor-pointer select-none',
        compact ? 'px-4 py-5' : 'px-6 py-10',
        isDragging
          ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30 scale-[0.995]'
          : 'border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-900/50 hover:border-blue-400 dark:hover:border-blue-500 hover:bg-blue-50/30 dark:hover:bg-slate-900',
        disabled ? 'opacity-50 pointer-events-none' : '',
      ].join(' ')}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />
      <div
        className={[
          'flex items-center justify-center rounded-xl bg-blue-100/80 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 transition-transform group-hover:scale-105',
          compact ? 'w-10 h-10 mb-2' : 'w-12 h-12 mb-3',
        ].join(' ')}
      >
        <UploadCloud className={compact ? 'w-5 h-5' : 'w-6 h-6'} />
      </div>
      <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</p>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md">{subtitle}</p>
    </div>
  );
};
