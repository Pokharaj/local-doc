import { describe, expect, it } from 'vitest';
import {
  computeSavingsPercent,
  formatBytes,
  replaceExtension,
  sanitizePdfFilename,
} from '../format';
import {
  computeRectToQuadHomography,
  isFullRectCorners,
} from '../imageProcessing';
import { computePdfPageGeometry, PAGE_DIMENSIONS_PT } from '../pdfGeometry';

describe('format utilities', () => {
  it('formats byte sizes cleanly', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(10 * 1024 * 1024)).toBe('10 MB');
  });

  it('computes percentage savings', () => {
    expect(computeSavingsPercent(1000, 250)).toBe(75);
    expect(computeSavingsPercent(1000, 1200)).toBe(-20);
    expect(computeSavingsPercent(0, 100)).toBe(0);
  });

  it('sanitizes PDF filenames and replaces extensions', () => {
    expect(sanitizePdfFilename('my:report/2026.pdf')).toBe('my-report-2026.pdf');
    expect(sanitizePdfFilename('   ', 'fallback')).toBe('fallback.pdf');
    expect(replaceExtension('deck.pptx', '.pdf')).toBe('deck.pdf');
    expect(replaceExtension('sample.pdf', '-locked.pdf')).toBe('sample-locked.pdf');
  });
});

describe('computePdfPageGeometry', () => {
  it('picks landscape orientation automatically for wide images on A4', () => {
    const geom = computePdfPageGeometry(1920, 1080, 'a4', 'auto', 'none');
    expect(geom.pageWidth).toBeCloseTo(PAGE_DIMENSIONS_PT.a4.height, 2);
    expect(geom.pageHeight).toBeCloseTo(PAGE_DIMENSIONS_PT.a4.width, 2);
    expect(geom.drawX).toBeGreaterThanOrEqual(0);
    expect(geom.drawY).toBeGreaterThanOrEqual(0);
  });

  it('respects margins and portrait orientation on Letter', () => {
    const geom = computePdfPageGeometry(1000, 1000, 'letter', 'portrait', 'medium');
    expect(geom.pageWidth).toBe(PAGE_DIMENSIONS_PT.letter.width);
    expect(geom.pageHeight).toBe(PAGE_DIMENSIONS_PT.letter.height);
    expect(geom.drawWidth).toBeLessThanOrEqual(PAGE_DIMENSIONS_PT.letter.width - 84);
    expect(geom.drawWidth).toBeCloseTo(geom.drawHeight, 2);
  });

  it('sizes page to fit image when pageSize is fit', () => {
    const geom = computePdfPageGeometry(800, 600, 'fit', 'auto', 'none');
    expect(geom.pageWidth).toBeCloseTo(600, 2);
    expect(geom.pageHeight).toBeCloseTo(450, 2);
    expect(geom.drawX).toBe(0);
    expect(geom.drawY).toBe(0);
  });
});

describe('homography perspective transform', () => {
  it('maps rectangle corners accurately back to source quad', () => {
    const srcQuad = [
      { x: 100, y: 50 },
      { x: 500, y: 80 },
      { x: 480, y: 720 },
      { x: 80, y: 700 },
    ];
    const h = computeRectToQuadHomography(400, 650, srcQuad);
    const project = (u: number, v: number) => {
      const d = h[6] * u + h[7] * v + 1;
      return {
        x: (h[0] * u + h[1] * v + h[2]) / d,
        y: (h[3] * u + h[4] * v + h[5]) / d,
      };
    };

    expect(project(0, 0).x).toBeCloseTo(100, 4);
    expect(project(0, 0).y).toBeCloseTo(50, 4);
    expect(project(400, 0).x).toBeCloseTo(500, 4);
    expect(project(400, 0).y).toBeCloseTo(80, 4);
    expect(project(400, 650).x).toBeCloseTo(480, 4);
    expect(project(400, 650).y).toBeCloseTo(720, 4);
    expect(project(0, 650).x).toBeCloseTo(80, 4);
    expect(project(0, 650).y).toBeCloseTo(700, 4);
  });

  it('detects full-frame uncropped corners', () => {
    expect(
      isFullRectCorners([
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ]),
    ).toBe(true);
    expect(
      isFullRectCorners([
        { x: 0.1, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ]),
    ).toBe(false);
  });
});
