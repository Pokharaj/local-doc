import JSZip from 'jszip';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function computeSavingsPercent(originalBytes: number, compressedBytes: number): number {
  if (originalBytes <= 0) return 0;
  return Math.round(((originalBytes - compressedBytes) / originalBytes) * 100);
}

export function sanitizePdfFilename(raw: string, fallback = 'document'): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\.pdf$/i, '')
    .trim();
  return `${cleaned || fallback}.pdf`;
}

export function replaceExtension(filename: string, newExt: string): string {
  const dotIdx = filename.lastIndexOf('.');
  const base = dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
  const cleanExt =
    newExt.startsWith('.') || newExt.startsWith('-') || newExt.startsWith('_')
      ? newExt
      : `.${newExt}`;
  return `${base}${cleanExt}`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadAsZip(
  entries: Array<{ name: string; blob: Blob }>,
  zipFilename: string,
): Promise<void> {
  const zip = new JSZip();
  const usedNames = new Set<string>();
  for (const entry of entries) {
    let candidate = entry.name;
    let counter = 1;
    while (usedNames.has(candidate)) {
      const dotIdx = entry.name.lastIndexOf('.');
      const stem = dotIdx > 0 ? entry.name.slice(0, dotIdx) : entry.name;
      const ext = dotIdx > 0 ? entry.name.slice(dotIdx) : '';
      candidate = `${stem}-${counter}${ext}`;
      counter += 1;
    }
    usedNames.add(candidate);
    zip.file(candidate, entry.blob);
  }
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  downloadBlob(zipBlob, zipFilename);
}

export function createUid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}
