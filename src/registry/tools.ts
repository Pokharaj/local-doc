import type React from 'react';
import {
  Camera,
  Droplets,
  FileImage,
  FileText,
  Images,
  KeyRound,
  Layers,
  Minimize2,
  RefreshCw,
  ScanText,
  Scissors,
} from 'lucide-react';
import { isOfficeDocumentExtension } from '../utils/officeFormatsCore';
import type { ToolCategory, ToolId } from '../types';

export type AcceptedFileKind = 'image' | 'pdf' | 'office';

export interface ToolCategoryMeta {
  id: ToolCategory;
  label: string;
  description: string;
}

export interface ToolMeta {
  id: Exclude<ToolId, 'home'>;
  category: ToolCategory;
  label: string;
  shortLabel: string;
  description: string;
  icon: React.FC<{ className?: string }>;
  accentBg: string;
  accentText: string;
  acceptsKinds: AcceptedFileKind[];
  acceptsLabel: string;
  keywords: string[];
}

export const TOOL_CATEGORIES: ToolCategoryMeta[] = [
  {
    id: 'create',
    label: 'Create & Scan',
    description: 'Capture paper docs or assemble images into PDFs',
  },
  {
    id: 'convert',
    label: 'Convert',
    description: 'Transform Office decks, Word docs, and PDFs',
  },
  {
    id: 'optimize',
    label: 'Optimize & Edit',
    description: 'Compress, merge, split, organize, and watermark',
  },
  {
    id: 'security',
    label: 'Security & Extract',
    description: 'Encrypt, unlock, and extract text locally',
  },
];

export const TOOLS: ToolMeta[] = [
  {
    id: 'scan',
    category: 'create',
    label: 'Camera Scanner',
    shortLabel: 'Scan',
    description: 'Capture multi-page docs with perspective crop and filters',
    icon: Camera,
    accentBg: 'bg-blue-500/10 dark:bg-blue-400/10',
    accentText: 'text-blue-600 dark:text-blue-400',
    acceptsKinds: ['image'],
    acceptsLabel: 'Camera / Images',
    keywords: ['camera', 'scan', 'capture', 'perspective', 'crop', 'receipt', 'document'],
  },
  {
    id: 'images',
    category: 'create',
    label: 'Images to PDF',
    shortLabel: 'Images to PDF',
    description: 'Combine PNG, JPEG, WebP, GIF, HEIC/HEIF, AVIF, BMP, TIFF, ICO & SVG into a PDF',
    icon: Images,
    accentBg: 'bg-indigo-500/10 dark:bg-indigo-400/10',
    accentText: 'text-indigo-600 dark:text-indigo-400',
    acceptsKinds: ['image'],
    acceptsLabel: 'HEIC, PNG, JPG, GIF…',
    keywords: [
      'image',
      'photo',
      'png',
      'jpg',
      'jpeg',
      'webp',
      'gif',
      'heic',
      'heif',
      'avif',
      'bmp',
      'tiff',
      'ico',
      'svg',
      'combine',
      'pdf',
    ],
  },
  {
    id: 'office',
    category: 'convert',
    label: 'Word & Slides to PDF',
    shortLabel: 'Office to PDF',
    description: 'Convert Word (DOCX, DOC, ODT, RTF, MD) & Presentations (PPTX, PPT, ODP)',
    icon: FileText,
    accentBg: 'bg-sky-500/10 dark:bg-sky-400/10',
    accentText: 'text-sky-600 dark:text-sky-400',
    acceptsKinds: ['office'],
    acceptsLabel: 'DOCX, DOC, PPTX, PPT…',
    keywords: [
      'word',
      'doc',
      'docx',
      'docm',
      'odt',
      'rtf',
      'markdown',
      'md',
      'txt',
      'html',
      'powerpoint',
      'ppt',
      'pptx',
      'ppsx',
      'odp',
      'slides',
      'presentation',
      'office',
      'convert',
      'pdf',
    ],
  },
  {
    id: 'pdf-to-images',
    category: 'convert',
    label: 'PDF to Images',
    shortLabel: 'PDF to Images',
    description: 'Render PDF pages to PNG, JPEG, or WebP at custom DPI',
    icon: FileImage,
    accentBg: 'bg-violet-500/10 dark:bg-violet-400/10',
    accentText: 'text-violet-600 dark:text-violet-400',
    acceptsKinds: ['pdf'],
    acceptsLabel: 'PDF',
    keywords: ['pdf', 'export', 'png', 'jpeg', 'webp', 'render', 'dpi', 'rasterize'],
  },
  {
    id: 'image-convert',
    category: 'convert',
    label: 'Image Format Converter',
    shortLabel: 'Image Converter',
    description: 'Batch convert HEIC/HEIF, PNG, JPEG, WebP, GIF, AVIF, BMP, TIFF & ICO',
    icon: RefreshCw,
    accentBg: 'bg-fuchsia-500/10 dark:bg-fuchsia-400/10',
    accentText: 'text-fuchsia-600 dark:text-fuchsia-400',
    acceptsKinds: ['image'],
    acceptsLabel: 'HEIC, PNG, JPG, GIF…',
    keywords: [
      'heic',
      'heif',
      'jpeg',
      'jpg',
      'png',
      'webp',
      'gif',
      'avif',
      'bmp',
      'tiff',
      'ico',
      'convert',
      'batch',
      'image',
    ],
  },
  {
    id: 'compress',
    category: 'optimize',
    label: 'Compress Image & PDF',
    shortLabel: 'Compress',
    description: 'Shrink image and PDF file sizes with presets & comparison',
    icon: Minimize2,
    accentBg: 'bg-emerald-500/10 dark:bg-emerald-400/10',
    accentText: 'text-emerald-600 dark:text-emerald-400',
    acceptsKinds: ['image', 'pdf'],
    acceptsLabel: 'PDF, Images',
    keywords: ['compress', 'shrink', 'reduce', 'size', 'optimize', 'quality', 'pdf', 'image'],
  },
  {
    id: 'merge-split',
    category: 'optimize',
    label: 'Merge & Split PDF',
    shortLabel: 'Merge & Split',
    description: 'Combine multiple PDFs or split by page ranges and intervals',
    icon: Scissors,
    accentBg: 'bg-amber-500/10 dark:bg-amber-400/10',
    accentText: 'text-amber-600 dark:text-amber-400',
    acceptsKinds: ['pdf'],
    acceptsLabel: 'PDF',
    keywords: ['merge', 'combine', 'join', 'split', 'extract', 'pages', 'range', 'pdf'],
  },
  {
    id: 'organize-pages',
    category: 'optimize',
    label: 'Rotate & Reorder Pages',
    shortLabel: 'Organize Pages',
    description: 'Drag to reorder, rotate, or delete individual PDF pages',
    icon: Layers,
    accentBg: 'bg-orange-500/10 dark:bg-orange-400/10',
    accentText: 'text-orange-600 dark:text-orange-400',
    acceptsKinds: ['pdf'],
    acceptsLabel: 'PDF',
    keywords: ['rotate', 'reorder', 'organize', 'delete', 'arrange', 'pages', 'pdf'],
  },
  {
    id: 'watermark',
    category: 'optimize',
    label: 'Watermark PDF',
    shortLabel: 'Watermark',
    description: 'Stamp custom text watermarks with angle, opacity & tiling',
    icon: Droplets,
    accentBg: 'bg-cyan-500/10 dark:bg-cyan-400/10',
    accentText: 'text-cyan-600 dark:text-cyan-400',
    acceptsKinds: ['pdf'],
    acceptsLabel: 'PDF',
    keywords: ['watermark', 'stamp', 'draft', 'confidential', 'text', 'overlay', 'pdf'],
  },
  {
    id: 'security',
    category: 'security',
    label: 'Lock / Unlock PDF',
    shortLabel: 'Lock / Unlock',
    description: 'Password-encrypt (AES-256) or remove PDF passwords locally',
    icon: KeyRound,
    accentBg: 'bg-rose-500/10 dark:bg-rose-400/10',
    accentText: 'text-rose-600 dark:text-rose-400',
    acceptsKinds: ['pdf'],
    acceptsLabel: 'PDF',
    keywords: ['lock', 'unlock', 'password', 'encrypt', 'decrypt', 'aes', 'protect', 'security'],
  },
  {
    id: 'extract-text',
    category: 'security',
    label: 'Extract Text / OCR',
    shortLabel: 'Extract Text',
    description: 'Pull clean plain text or Markdown from PDFs with search',
    icon: ScanText,
    accentBg: 'bg-teal-500/10 dark:bg-teal-400/10',
    accentText: 'text-teal-600 dark:text-teal-400',
    acceptsKinds: ['pdf'],
    acceptsLabel: 'PDF',
    keywords: ['extract', 'text', 'ocr', 'markdown', 'copy', 'txt', 'md', 'pdf'],
  },
];

export function getToolMeta(id: ToolId): ToolMeta | undefined {
  if (id === 'home') return undefined;
  return TOOLS.find((t) => t.id === id);
}

export function getCategoryMeta(category: ToolCategory): ToolCategoryMeta | undefined {
  return TOOL_CATEGORIES.find((c) => c.id === category);
}

export function getToolsByCategory(category: ToolCategory): ToolMeta[] {
  return TOOLS.filter((t) => t.category === category);
}

export function detectFileKind(file: File): AcceptedFileKind | 'unknown' {
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();

  if (type === 'application/pdf' || name.endsWith('.pdf')) {
    return 'pdf';
  }
  if (
    type.startsWith('image/') ||
    /\.(png|jpe?g|webp|svg|gif|bmp|avif|heic|heif|tiff?|ico)$/i.test(name)
  ) {
    return 'image';
  }
  if (
    isOfficeDocumentExtension(name) ||
    type.includes('word') ||
    type.includes('powerpoint') ||
    type.includes('presentation') ||
    type.includes('opendocument.text') ||
    type.includes('opendocument.presentation') ||
    type === 'application/rtf' ||
    type === 'text/rtf' ||
    type === 'text/markdown' ||
    type === 'text/plain' ||
    type === 'text/html'
  ) {
    return 'office';
  }
  return 'unknown';
}

export interface FileClassificationResult {
  detectedKinds: AcceptedFileKind[];
  counts: Record<AcceptedFileKind | 'unknown', number>;
  matchingTools: ToolMeta[];
  primaryTool: ToolMeta | null;
}

const TOOL_PRIORITY_BY_KIND: Record<AcceptedFileKind, Array<Exclude<ToolId, 'home'>>> = {
  image: ['image-convert', 'compress', 'images', 'scan'],
  pdf: [
    'compress',
    'merge-split',
    'organize-pages',
    'pdf-to-images',
    'extract-text',
    'watermark',
    'security',
  ],
  office: ['office'],
};

export function classifyDroppedFiles(files: File[]): FileClassificationResult {
  const counts: Record<AcceptedFileKind | 'unknown', number> = {
    image: 0,
    pdf: 0,
    office: 0,
    unknown: 0,
  };

  for (const file of files) {
    counts[detectFileKind(file)] += 1;
  }

  const detectedKinds: AcceptedFileKind[] = [];
  if (counts.pdf > 0) detectedKinds.push('pdf');
  if (counts.image > 0) detectedKinds.push('image');
  if (counts.office > 0) detectedKinds.push('office');

  if (detectedKinds.length === 0) {
    return {
      detectedKinds: [],
      counts,
      matchingTools: [],
      primaryTool: null,
    };
  }

  // If mixed kinds (e.g. PDF + image), only tools supporting all detected kinds match cleanly
  const matching = TOOLS.filter((tool) =>
    detectedKinds.every((kind) => tool.acceptsKinds.includes(kind)),
  );

  // Sort by kind-specific priority when single kind is detected
  const priorityOrder =
    detectedKinds.length === 1 ? TOOL_PRIORITY_BY_KIND[detectedKinds[0]] : ['compress'];

  const sorted = [...matching].sort((a, b) => {
    const idxA = priorityOrder.indexOf(a.id);
    const idxB = priorityOrder.indexOf(b.id);
    const rankA = idxA === -1 ? 99 : idxA;
    const rankB = idxB === -1 ? 99 : idxB;
    return rankA - rankB;
  });

  return {
    detectedKinds,
    counts,
    matchingTools: sorted,
    primaryTool: sorted[0] ?? null,
  };
}
