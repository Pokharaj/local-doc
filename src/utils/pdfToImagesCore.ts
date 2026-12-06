export type ImageExportFormat = 'image/png' | 'image/jpeg' | 'image/webp';

const FORMAT_EXTENSION: Record<ImageExportFormat, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

/**
 * Builds a sanitized, zero-padded output image filename for a rendered PDF page.
 * Example: `formatPageImageFilename('doc.pdf', 1, 12, 'image/png')` -> `'doc-page-01.png'`.
 */
export function formatPageImageFilename(
  pdfName: string,
  pageNum: number,
  totalPages: number,
  format: ImageExportFormat,
): string {
  const stem =
    pdfName
      .trim()
      .replace(/\.pdf$/i, '')
      .replace(/[\\/:*?"<>|]+/g, '-')
      .trim() || 'document';

  const safePage = Number.isFinite(pageNum) ? Math.max(1, Math.floor(pageNum)) : 1;
  const safeTotal = Number.isFinite(totalPages)
    ? Math.max(safePage, Math.floor(totalPages))
    : safePage;
  const padWidth = Math.max(2, String(safeTotal).length);
  const paddedPage = String(safePage).padStart(padWidth, '0');
  const ext = FORMAT_EXTENSION[format] ?? 'png';

  return `${stem}-page-${paddedPage}.${ext}`;
}
