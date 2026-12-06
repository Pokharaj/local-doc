import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import {
  applyPdfWatermark,
  buildSplitPlan,
  exportEditedPdfPages,
  mergePdfSources,
  parsePageRangeExpression,
  splitPdfByPlan,
} from '../pdfEditCore';

async function makePdf(numPages: number, labelPrefix = 'Page'): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= numPages; i++) {
    const page = doc.addPage([400, 600]);
    page.drawText(`${labelPrefix} ${i}`, { x: 40, y: 500, size: 16 });
  }
  return doc.save();
}

describe('page range & split planning', () => {
  it('parses comma-separated ranges and deduplicates', () => {
    expect(parsePageRangeExpression('1-3, 5, 2', 6)).toEqual([0, 1, 2, 4]);
  });

  it('rejects out-of-bounds or malformed ranges', () => {
    expect(() => parsePageRangeExpression('1-8', 5)).toThrow(/exceeds/i);
    expect(() => parsePageRangeExpression('abc', 5)).toThrow(/invalid/i);
  });

  it('builds split plans for every, fixed, and ranges modes', () => {
    expect(buildSplitPlan(3, 'every', 1, '').map((c) => c.indices)).toEqual([
      [0],
      [1],
      [2],
    ]);
    expect(buildSplitPlan(5, 'fixed', 2, '').map((c) => c.indices)).toEqual([
      [0, 1],
      [2, 3],
      [4],
    ]);
    expect(buildSplitPlan(6, 'ranges', 1, '1-2, 4-6').map((c) => c.indices)).toEqual([
      [0, 1],
      [3, 4, 5],
    ]);
  });
});

describe('merge, split, edit pages, and watermark', () => {
  it('merges multiple PDFs including optional page ranges', async () => {
    const pdfA = await makePdf(3, 'A');
    const pdfB = await makePdf(2, 'B');
    const merged = await mergePdfSources([
      { bytes: pdfA, pageRange: '1, 3' },
      { bytes: pdfB },
    ]);
    expect(merged.pageCount).toBe(4);
  });

  it('deletes, extracts, and rotates pages accurately', async () => {
    const src = await makePdf(4, 'Doc');
    // Keep pages 2 and 4 (indices 1 and 3), rotate page 2 by 90 deg
    const edited = await exportEditedPdfPages(src, [
      { sourceIndex: 1, extraRotationDeg: 90 },
      { sourceIndex: 3, extraRotationDeg: 180 },
    ]);
    expect(edited.pageCount).toBe(2);
    const loaded = await PDFDocument.load(edited.bytes);
    expect(loaded.getPage(0).getRotation().angle).toBe(90);
    expect(loaded.getPage(1).getRotation().angle).toBe(180);
  });

  it('splits a PDF into multiple part PDFs', async () => {
    const src = await makePdf(5, 'Split');
    const plan = buildSplitPlan(5, 'fixed', 2, '');
    const parts = await splitPdfByPlan(src, plan);
    expect(parts.length).toBe(3);
    expect(parts.map((p) => p.pageCount)).toEqual([2, 2, 1]);
  });

  it('applies watermark to all or specified pages', async () => {
    const src = await makePdf(3, 'WM');
    const res = await applyPdfWatermark(src, {
      text: 'CONFIDENTIAL',
      layout: 'diagonal',
      fontSize: 42,
      opacity: 0.3,
      colorHex: '#dc2626',
      pageRange: '1, 3',
    });
    expect(res.pageCount).toBe(3);
    expect(res.watermarkedPages).toBe(2);
    const loaded = await PDFDocument.load(res.bytes);
    expect(loaded.getPageCount()).toBe(3);
  });
});
