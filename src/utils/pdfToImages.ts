import * as pdfjsLib from 'pdfjs-dist';
import { ensurePdfWorker } from './pdf';
import { parsePageRangeExpression } from './pdfEditCore';
import { formatPageImageFilename, type ImageExportFormat } from './pdfToImagesCore';

export { formatPageImageFilename, type ImageExportFormat } from './pdfToImagesCore';

export type PdfToImagesOptions = {
  format: ImageExportFormat;
  quality: number;
  dpi: number;
  pageRange?: string;
  onProgress?: (page: number, total: number) => void;
};

export interface RenderedPdfImage {
  pageNumber: number;
  blob: Blob;
  filename: string;
  width: number;
  height: number;
  previewUrl: string;
}

/**
 * Renders selected (or all) pages of a PDF file into image blobs and object URLs.
 * Callers are responsible for revoking each item's `previewUrl` when no longer needed.
 */
export async function renderPdfPagesToImages(
  file: File,
  options: PdfToImagesOptions,
): Promise<RenderedPdfImage[]> {
  ensurePdfWorker();
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data }).promise;

  try {
    const totalPages = pdf.numPages;
    if (totalPages === 0) {
      if (options.pageRange && options.pageRange.trim()) {
        parsePageRangeExpression(options.pageRange, 0, false);
      }
      return [];
    }

    const targetIndices =
      options.pageRange && options.pageRange.trim()
        ? parsePageRangeExpression(options.pageRange, totalPages, false)
        : Array.from({ length: totalPages }, (_, i) => i);

    const safeDpi = Number.isFinite(options.dpi) && options.dpi > 0 ? options.dpi : 150;
    const scale = Math.min(8, Math.max(0.25, safeDpi / 72));
    const clampedQuality = Math.min(
      1,
      Math.max(0.1, Number.isFinite(options.quality) ? options.quality : 0.92),
    );

    const results: RenderedPdfImage[] = [];

    for (let i = 0; i < targetIndices.length; i++) {
      const pageNumber = targetIndices[i] + 1;
      options.onProgress?.(i + 1, targetIndices.length);

      const page = await pdf.getPage(pageNumber);
      try {
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Canvas 2D context unavailable');
        }

        // PDF pages assume a white paper backdrop when rasterized
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({ canvasContext: ctx, viewport, canvas }).promise;

        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) =>
              b
                ? resolve(b)
                : reject(new Error(`Failed to encode page ${pageNumber} as ${options.format}`)),
            options.format,
            options.format === 'image/png' ? undefined : clampedQuality,
          );
        });

        const width = canvas.width;
        const height = canvas.height;
        canvas.width = 0;
        canvas.height = 0;

        results.push({
          pageNumber,
          blob,
          filename: formatPageImageFilename(file.name, pageNumber, totalPages, options.format),
          width,
          height,
          previewUrl: URL.createObjectURL(blob),
        });
      } finally {
        page.cleanup();
      }
    }

    return results;
  } finally {
    await pdf.destroy();
  }
}
