import * as pdfjsLib from 'pdfjs-dist';
import { ensurePdfWorker } from './pdf';
import { parsePageRangeExpression } from './pdfEditCore';
import {
  buildExtractedMarkdown,
  buildExtractedPlainText,
  type ExtractedPageText,
  LOW_TEXT_CHAR_THRESHOLD,
  reconstructPageText,
} from './textExtractCore';

export {
  buildExtractedMarkdown,
  buildExtractedPlainText,
  type ExtractedPageText,
  LOW_TEXT_CHAR_THRESHOLD,
  reconstructPageText,
} from './textExtractCore';

export interface ExtractTextOptions {
  pageRange?: string;
  onProgress?: (page: number, total: number) => void;
}

export interface PdfTextExtractionResult {
  pages: ExtractedPageText[];
  combinedText: string;
  combinedMarkdown: string;
  hasLowTextPages: boolean;
  totalPages: number;
}

/**
 * Extracts structured text from selected (or all) pages of a PDF entirely client-side.
 */
export async function extractTextFromPdf(
  file: File,
  options?: ExtractTextOptions,
): Promise<PdfTextExtractionResult> {
  ensurePdfWorker();
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data }).promise;

  try {
    const totalPages = pdf.numPages;
    if (totalPages === 0) {
      if (options?.pageRange && options.pageRange.trim()) {
        parsePageRangeExpression(options.pageRange, 0, false);
      }
      return {
        pages: [],
        combinedText: '',
        combinedMarkdown: '',
        hasLowTextPages: false,
        totalPages: 0,
      };
    }

    const targetIndices =
      options?.pageRange && options.pageRange.trim()
        ? parsePageRangeExpression(options.pageRange, totalPages, false)
        : Array.from({ length: totalPages }, (_, i) => i);

    const pages: ExtractedPageText[] = [];

    for (let i = 0; i < targetIndices.length; i++) {
      const pageNumber = targetIndices[i] + 1;
      options?.onProgress?.(i + 1, targetIndices.length);

      const page = await pdf.getPage(pageNumber);
      try {
        const textContent = await page.getTextContent();
        const text = reconstructPageText(textContent.items);
        const nonWhitespaceCount = text.replace(/\s+/g, '').length;
        pages.push({
          pageNumber,
          text,
          charCount: nonWhitespaceCount,
        });
      } finally {
        page.cleanup();
      }
    }

    const combinedText = buildExtractedPlainText(pages);
    const combinedMarkdown = buildExtractedMarkdown(pages, file.name);
    const hasLowTextPages = pages.some((p) => p.charCount < LOW_TEXT_CHAR_THRESHOLD);

    return {
      pages,
      combinedText,
      combinedMarkdown,
      hasLowTextPages,
      totalPages,
    };
  } finally {
    await pdf.destroy();
  }
}
