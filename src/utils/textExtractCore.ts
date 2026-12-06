export interface ExtractedPageText {
  pageNumber: number;
  text: string;
  charCount: number;
}

export interface TextLayoutItem {
  str: string;
  transform?: number[];
  width?: number;
  height?: number;
  hasEOL?: boolean;
}

export const LOW_TEXT_CHAR_THRESHOLD = 20;

function getItemFontHeight(item: TextLayoutItem, fallback: number): number {
  if (typeof item.height === 'number' && Number.isFinite(item.height) && item.height > 0) {
    return item.height;
  }
  const t = item.transform;
  if (Array.isArray(t) && t.length >= 4) {
    const scaleY = Math.hypot(Number(t[2]) || 0, Number(t[3]) || 0);
    if (Number.isFinite(scaleY) && scaleY > 0) {
      return scaleY;
    }
  }
  return fallback || 12;
}

/**
 * Reconstructs readable lines and paragraphs from PDF.js `getTextContent().items`
 * using both `hasEOL` markers and item transform coordinates.
 */
export function reconstructPageText(
  items: ReadonlyArray<TextLayoutItem | Record<string, unknown>>,
): string {
  const lines: string[] = [];
  let currentLine = '';
  let prevY: number | null = null;
  let prevEndX: number | null = null;
  let prevLineHeight = 12;
  let prevHadEOL = false;

  const flushLine = () => {
    const trimmed = currentLine.trimEnd();
    if (trimmed.length > 0) {
      lines.push(trimmed);
    }
    currentLine = '';
  };

  const ensureBlankLine = () => {
    if (lines.length > 0 && lines[lines.length - 1] !== '') {
      lines.push('');
    }
  };

  for (const raw of items) {
    if (!raw || typeof raw !== 'object' || typeof (raw as TextLayoutItem).str !== 'string') {
      continue;
    }

    const item = raw as TextLayoutItem;
    const str = item.str;
    const hasEOL = Boolean(item.hasEOL);
    const t = item.transform;
    const hasCoords =
      Array.isArray(t) && t.length >= 6 && Number.isFinite(t[4]) && Number.isFinite(t[5]);

    const currX = hasCoords ? Number(t![4]) : null;
    const currY = hasCoords ? Number(t![5]) : null;
    const currHeight = getItemFontHeight(item, prevLineHeight);
    const currWidth = typeof item.width === 'number' && Number.isFinite(item.width) ? item.width : 0;

    if (str.length === 0) {
      if (hasEOL) {
        if (currentLine.trim().length > 0) {
          flushLine();
        } else {
          ensureBlankLine();
        }
        prevHadEOL = true;
      }
      continue;
    }

    if (prevHadEOL) {
      if (prevY !== null && currY !== null) {
        const dy = Math.abs(currY - prevY);
        const refHeight = Math.max(8, Math.max(prevLineHeight, currHeight));
        if (dy > refHeight * 1.65) {
          ensureBlankLine();
        }
      }
      prevHadEOL = false;
    } else if (prevY !== null && currY !== null) {
      const dy = Math.abs(currY - prevY);
      const refHeight = Math.max(8, Math.min(prevLineHeight, currHeight) || 12);
      const yTol = Math.max(2, refHeight * 0.45);

      if (dy > refHeight * 1.65) {
        flushLine();
        ensureBlankLine();
      } else if (dy > yTol) {
        flushLine();
      } else if (currentLine.length > 0) {
        const gap = currX !== null && prevEndX !== null ? currX - prevEndX : null;
        const needsSpace = !/\s$/.test(currentLine) && !/^\s/.test(str);
        if (needsSpace && (gap === null || gap > Math.max(1.2, refHeight * 0.15))) {
          currentLine += ' ';
        }
      }
    } else if (currentLine.length > 0) {
      if (!/\s$/.test(currentLine) && !/^\s/.test(str)) {
        currentLine += ' ';
      }
    }

    currentLine += currentLine.length === 0 ? str.trimStart() : str;

    if (currY !== null) {
      prevY = currY;
    }
    prevEndX = currX !== null ? currX + currWidth : null;
    prevLineHeight = currHeight;

    if (hasEOL) {
      flushLine();
      prevHadEOL = true;
    }
  }

  flushLine();

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Formats extracted pages as a single plain-text string with page headers for multi-page documents.
 */
export function buildExtractedPlainText(pages: ReadonlyArray<ExtractedPageText>): string {
  if (pages.length === 0) return '';
  if (pages.length === 1) {
    return pages[0].text.trim();
  }

  return pages
    .map((page) => {
      const content = page.text.trim();
      return `--- Page ${page.pageNumber} ---\n${content || '[No extractable text]'}`;
    })
    .join('\n\n');
}

/**
 * Formats extracted pages as Markdown with a document heading and per-page sections.
 */
export function buildExtractedMarkdown(
  pages: ReadonlyArray<ExtractedPageText>,
  filename = 'document.pdf',
): string {
  if (pages.length === 0) return '';

  const title = filename.trim().replace(/\.pdf$/i, '').trim() || 'Extracted Document';
  const sections = pages.map((page) => {
    const content = page.text.trim();
    return `## Page ${page.pageNumber}\n\n${content || '_No extractable text on this page._'}`;
  });

  return `# ${title}\n\n${sections.join('\n\n')}`;
}
