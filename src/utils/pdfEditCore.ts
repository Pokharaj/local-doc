import { degrees, PDFDocument, rgb, StandardFonts } from 'pdf-lib';

export interface PageRangeChunk {
  label: string;
  indices: number[];
}

export function parsePageRangeExpression(
  expr: string,
  totalPages: number,
  allowDuplicates = false,
): number[] {
  const trimmed = expr.trim();
  if (!trimmed) {
    throw new Error('Page range cannot be empty.');
  }
  if (totalPages <= 0) {
    throw new Error('PDF has no pages.');
  }

  const tokens = trimmed.split(',').map((t) => t.trim()).filter(Boolean);
  if (tokens.length === 0) {
    throw new Error('Enter valid page numbers like "1-3, 5".');
  }

  const result: number[] = [];
  const seen = new Set<number>();

  const pushPage = (oneBased: number) => {
    if (!Number.isInteger(oneBased) || oneBased < 1 || oneBased > totalPages) {
      throw new Error(`Page ${oneBased} is out of range (1–${totalPages}).`);
    }
    const zeroBased = oneBased - 1;
    if (allowDuplicates || !seen.has(zeroBased)) {
      seen.add(zeroBased);
      result.push(zeroBased);
    }
  };

  for (const token of tokens) {
    if (token.includes('-')) {
      const parts = token.split('-').map((p) => p.trim());
      if (parts.length !== 2 || !/^\d+$/.test(parts[0]) || !/^\d+$/.test(parts[1])) {
        throw new Error(`Invalid page range "${token}". Use format like "2-5".`);
      }
      const start = Number(parts[0]);
      const end = Number(parts[1]);
      if (start < 1 || end < 1 || start > totalPages || end > totalPages) {
        throw new Error(`Range "${token}" exceeds document pages (1–${totalPages}).`);
      }
      const step = start <= end ? 1 : -1;
      for (let p = start; step > 0 ? p <= end : p >= end; p += step) {
        pushPage(p);
      }
    } else {
      if (!/^\d+$/.test(token)) {
        throw new Error(`Invalid page number "${token}".`);
      }
      pushPage(Number(token));
    }
  }

  return result;
}

export function buildSplitPlan(
  totalPages: number,
  mode: 'every' | 'fixed' | 'ranges',
  fixedSize: number,
  rangesExpr: string,
): PageRangeChunk[] {
  if (totalPages <= 0) throw new Error('PDF has no pages.');

  if (mode === 'every') {
    return Array.from({ length: totalPages }, (_, i) => ({
      label: `page-${i + 1}`,
      indices: [i],
    }));
  }

  if (mode === 'fixed') {
    const chunk = Math.max(1, Math.floor(fixedSize));
    const plan: PageRangeChunk[] = [];
    for (let start = 0; start < totalPages; start += chunk) {
      const end = Math.min(totalPages, start + chunk);
      const indices: number[] = [];
      for (let i = start; i < end; i++) indices.push(i);
      plan.push({
        label: start + 1 === end ? `page-${end}` : `pages-${start + 1}-${end}`,
        indices,
      });
    }
    return plan;
  }

  const groups = rangesExpr
    .split(',')
    .map((g) => g.trim())
    .filter(Boolean);
  if (groups.length === 0) {
    throw new Error('Enter one or more ranges separated by commas, e.g. "1-3, 4-6".');
  }

  return groups.map((group) => ({
    label: `pages-${group.replace(/[^0-9-]+/g, '') || 'part'}`,
    indices: parsePageRangeExpression(group, totalPages, false),
  }));
}

export interface MergePdfSource {
  bytes: Uint8Array;
  pageRange?: string;
}

export async function mergePdfSources(
  sources: MergePdfSource[],
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  if (sources.length === 0) {
    throw new Error('Add at least one PDF file to merge.');
  }

  const outPdf = await PDFDocument.create();
  outPdf.setCreator('PDF & Image Tools Merger');
  outPdf.setProducer('PDF & Image Tools');

  for (const src of sources) {
    const srcPdf = await PDFDocument.load(src.bytes);
    const total = srcPdf.getPageCount();
    const indices =
      src.pageRange && src.pageRange.trim()
        ? parsePageRangeExpression(src.pageRange, total, true)
        : Array.from({ length: total }, (_, i) => i);

    const copied = await outPdf.copyPages(srcPdf, indices);
    for (const page of copied) {
      outPdf.addPage(page);
    }
  }

  const bytes = await outPdf.save({ useObjectStreams: true });
  return { bytes, pageCount: outPdf.getPageCount() };
}

export interface PageEditInstruction {
  sourceIndex: number;
  extraRotationDeg: 0 | 90 | 180 | 270;
}

export async function exportEditedPdfPages(
  bytes: Uint8Array,
  instructions: PageEditInstruction[],
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  if (instructions.length === 0) {
    throw new Error('At least one page must remain in the exported PDF.');
  }

  const srcPdf = await PDFDocument.load(bytes);
  const outPdf = await PDFDocument.create();
  outPdf.setCreator('PDF & Image Tools Page Editor');
  outPdf.setProducer('PDF & Image Tools');

  const copied = await outPdf.copyPages(
    srcPdf,
    instructions.map((inst) => inst.sourceIndex),
  );

  copied.forEach((page, i) => {
    const extra = instructions[i].extraRotationDeg;
    if (extra !== 0) {
      const current = page.getRotation().angle;
      page.setRotation(degrees((current + extra) % 360));
    }
    outPdf.addPage(page);
  });

  const saved = await outPdf.save({ useObjectStreams: true });
  return { bytes: saved, pageCount: outPdf.getPageCount() };
}

export async function splitPdfByPlan(
  bytes: Uint8Array,
  plan: PageRangeChunk[],
): Promise<Array<{ label: string; bytes: Uint8Array; pageCount: number }>> {
  const srcPdf = await PDFDocument.load(bytes);
  const outputs: Array<{ label: string; bytes: Uint8Array; pageCount: number }> = [];

  for (const chunk of plan) {
    const partPdf = await PDFDocument.create();
    partPdf.setCreator('PDF & Image Tools Splitter');
    partPdf.setProducer('PDF & Image Tools');
    const copied = await partPdf.copyPages(srcPdf, chunk.indices);
    copied.forEach((p) => partPdf.addPage(p));
    const saved = await partPdf.save({ useObjectStreams: true });
    outputs.push({
      label: chunk.label,
      bytes: saved,
      pageCount: copied.length,
    });
  }

  return outputs;
}

export type WatermarkLayout = 'diagonal' | 'center' | 'tiled' | 'footer';

export interface WatermarkOptions {
  text: string;
  layout: WatermarkLayout;
  fontSize: number;
  opacity: number;
  colorHex: string;
  pageRange?: string;
}

export function hexToRgbNormalized(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return { r: 0.3, g: 0.35, b: 0.45 };
  }
  return {
    r: parseInt(clean.slice(0, 2), 16) / 255,
    g: parseInt(clean.slice(2, 4), 16) / 255,
    b: parseInt(clean.slice(4, 6), 16) / 255,
  };
}

export async function applyPdfWatermark(
  bytes: Uint8Array,
  options: WatermarkOptions,
): Promise<{ bytes: Uint8Array; pageCount: number; watermarkedPages: number }> {
  const text = options.text.trim();
  if (!text) {
    throw new Error('Watermark text cannot be empty.');
  }

  const pdfDoc = await PDFDocument.load(bytes);
  const total = pdfDoc.getPageCount();
  const targetIndices = new Set(
    options.pageRange && options.pageRange.trim()
      ? parsePageRangeExpression(options.pageRange, total, false)
      : Array.from({ length: total }, (_, i) => i),
  );

  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const { r, g, b } = hexToRgbNormalized(options.colorHex);
  const color = rgb(r, g, b);
  const opacity = Math.min(1, Math.max(0.05, options.opacity));
  const pages = pdfDoc.getPages();

  for (const idx of targetIndices) {
    const page = pages[idx];
    const { width, height } = page.getSize();
    const size = Math.max(10, Math.min(120, options.fontSize));
    const textWidth = font.widthOfTextAtSize(text, size);
    const textHeight = font.heightAtSize(size);

    if (options.layout === 'footer') {
      page.drawText(text, {
        x: Math.max(18, width - textWidth - 24),
        y: 18,
        size: Math.min(size, 24),
        font,
        color,
        opacity,
      });
    } else if (options.layout === 'center') {
      page.drawText(text, {
        x: (width - textWidth) / 2,
        y: (height - textHeight) / 2,
        size,
        font,
        color,
        opacity,
      });
    } else if (options.layout === 'diagonal') {
      const rad = (45 * Math.PI) / 180;
      const dx = (textWidth / 2) * Math.cos(rad) - (textHeight / 2) * Math.sin(rad);
      const dy = (textWidth / 2) * Math.sin(rad) + (textHeight / 2) * Math.cos(rad);
      page.drawText(text, {
        x: width / 2 - dx,
        y: height / 2 - dy,
        size,
        font,
        color,
        opacity,
        rotate: degrees(45),
      });
    } else if (options.layout === 'tiled') {
      const tileSize = Math.max(12, Math.min(size, 36));
      const tW = font.widthOfTextAtSize(text, tileSize);
      const stepX = Math.max(tW + 60, width / 3);
      const stepY = Math.max(90, height / 4);
      for (let y = stepY * 0.45; y < height; y += stepY) {
        for (let x = 24; x < width; x += stepX) {
          page.drawText(text, {
            x,
            y,
            size: tileSize,
            font,
            color,
            opacity,
            rotate: degrees(35),
          });
        }
      }
    }
  }

  const saved = await pdfDoc.save({ useObjectStreams: true });
  return {
    bytes: saved,
    pageCount: total,
    watermarkedPages: targetIndices.size,
  };
}
