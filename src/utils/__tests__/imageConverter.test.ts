import { describe, expect, it } from 'vitest';
import {
  TARGET_IMAGE_FORMATS,
  computeTargetDimensions,
  encodeBmpFromRgba,
  encodeIcoFromPngBytes,
  getConvertedImageFilename,
  isHeicFile,
  isSupportedImageInputFile,
  isTiffFile,
} from '../imageConverterCore';

describe('TARGET_IMAGE_FORMATS', () => {
  it('defines metadata for all 8 supported target formats', () => {
    const ids = TARGET_IMAGE_FORMATS.map((f) => f.id);
    expect(ids).toEqual([
      'jpeg',
      'png',
      'webp',
      'gif',
      'avif',
      'bmp',
      'tiff',
      'ico',
    ]);
    for (const fmt of TARGET_IMAGE_FORMATS) {
      expect(fmt.label.length).toBeGreaterThan(0);
      expect(fmt.extension.length).toBeGreaterThan(0);
      expect(fmt.mimeType).toContain('image/');
      expect(fmt.description.length).toBeGreaterThan(0);
    }
  });
});

describe('isHeicFile', () => {
  it('matches HEIC/HEIF file extensions and MIME types', () => {
    expect(isHeicFile({ name: 'IMG_001.HEIC' })).toBe(true);
    expect(isHeicFile({ name: 'portrait.heif' })).toBe(true);
    expect(isHeicFile({ name: 'photo.bin', type: 'image/heic' })).toBe(true);
    expect(isHeicFile({ name: 'photo.bin', type: 'IMAGE/HEIF' })).toBe(true);
    expect(isHeicFile({ name: 'photo.jpg', type: 'image/jpeg' })).toBe(false);
    expect(isHeicFile({ name: 'scan.tiff', type: 'image/tiff' })).toBe(false);
  });
});

describe('isSupportedImageInputFile', () => {
  it('accepts GIF, HEIC/HEIF, AVIF, BMP, TIFF, ICO, SVG, PNG, JPEG, and WebP', () => {
    for (const name of [
      'anim.gif',
      'iphone.HEIC',
      'photo.heif',
      'nextgen.avif',
      'legacy.bmp',
      'scan.tif',
      'scan.tiff',
      'favicon.ico',
      'vector.svg',
      'pic.webp',
      'pic.png',
      'pic.jpeg',
    ]) {
      expect(isSupportedImageInputFile({ name })).toBe(true);
    }
    expect(isSupportedImageInputFile({ name: 'doc.pdf', type: 'application/pdf' })).toBe(
      false,
    );
    expect(isSupportedImageInputFile({ name: 'report.docx' })).toBe(false);
  });
});

describe('isTiffFile', () => {
  it('matches TIFF/TIF file extensions and MIME types', () => {
    expect(isTiffFile({ name: 'scan.tif' })).toBe(true);
    expect(isTiffFile({ name: 'archive.TIFF' })).toBe(true);
    expect(isTiffFile({ name: 'raw.bin', type: 'image/tiff' })).toBe(true);
    expect(isTiffFile({ name: 'raw.bin', type: 'IMAGE/TIFF' })).toBe(true);
    expect(isTiffFile({ name: 'photo.png', type: 'image/png' })).toBe(false);
    expect(isTiffFile({ name: 'photo.heic', type: 'image/heic' })).toBe(false);
  });
});

describe('getConvertedImageFilename', () => {
  it('replaces extensions and sanitizes invalid filename characters', () => {
    expect(getConvertedImageFilename('vacation.HEIC', 'jpeg')).toBe('vacation.jpg');
    expect(getConvertedImageFilename('logo.v2.png', 'webp')).toBe('logo.v2.webp');
    expect(getConvertedImageFilename('my:scan/01.tiff', 'png')).toBe('my-scan-01.png');
    expect(getConvertedImageFilename('favicon.png', 'ico')).toBe('favicon.ico');
    expect(getConvertedImageFilename('bitmap.jpg', 'bmp')).toBe('bitmap.bmp');
    expect(getConvertedImageFilename('frame.png', 'gif')).toBe('frame.gif');
    expect(getConvertedImageFilename('photo.png', 'avif')).toBe('photo.avif');
    expect(getConvertedImageFilename('photo.png', 'tiff')).toBe('photo.tiff');
    expect(getConvertedImageFilename('   ', 'png')).toBe('image.png');
  });
});

describe('computeTargetDimensions', () => {
  it('resizes proportionally and clamps ICO icons to 256px max edge', () => {
    expect(computeTargetDimensions(1920, 1080, 0, 'png')).toEqual({
      width: 1920,
      height: 1080,
    });
    expect(computeTargetDimensions(2000, 1000, 1000, 'jpeg')).toEqual({
      width: 1000,
      height: 500,
    });
    expect(computeTargetDimensions(1024, 512, 0, 'ico')).toEqual({
      width: 256,
      height: 128,
    });
    expect(computeTargetDimensions(1024, 512, 64, 'ico')).toEqual({
      width: 64,
      height: 32,
    });
  });
});

describe('encodeBmpFromRgba', () => {
  it('writes valid 24-bit BMP headers, bottom-up BGR pixels, and 4-byte row padding', () => {
    // 3x2 image -> raw row = 9 bytes, padded row stride = 12 bytes (3 padding bytes per row)
    // Top row (y=0): Red, Green, Blue
    // Bottom row (y=1): White, Black, Yellow
    const rgba = new Uint8ClampedArray([
      255, 0, 0, 255,   0, 255, 0, 255,   0, 0, 255, 255,
      255, 255, 255, 255,  0, 0, 0, 255,  255, 255, 0, 255,
    ]);

    const bmp = encodeBmpFromRgba(rgba, 3, 2);
    const view = new DataView(bmp.buffer, bmp.byteOffset, bmp.byteLength);

    // 54-byte header + 2 rows * 12 bytes = 78 bytes
    expect(bmp.byteLength).toBe(78);
    expect(bmp[0]).toBe(0x42); // 'B'
    expect(bmp[1]).toBe(0x4d); // 'M'
    expect(view.getUint32(2, true)).toBe(78);
    expect(view.getUint32(10, true)).toBe(54);

    // BITMAPINFOHEADER
    expect(view.getUint32(14, true)).toBe(40);
    expect(view.getInt32(18, true)).toBe(3);
    expect(view.getInt32(22, true)).toBe(2);
    expect(view.getUint16(26, true)).toBe(1);
    expect(view.getUint16(28, true)).toBe(24);
    expect(view.getUint32(30, true)).toBe(0);
    expect(view.getUint32(34, true)).toBe(24);

    // First row in BMP is bottom row (srcY=1): White, Black, Yellow (in BGR) + 3 zero pad bytes
    expect(Array.from(bmp.slice(54, 66))).toEqual([
      255, 255, 255, // White (BGR)
      0, 0, 0,       // Black (BGR)
      0, 255, 255,   // Yellow (BGR: B=0, G=255, R=255)
      0, 0, 0,       // 4-byte padding
    ]);

    // Second row in BMP is top row (srcY=0): Red, Green, Blue (in BGR) + 3 zero pad bytes
    expect(Array.from(bmp.slice(66, 78))).toEqual([
      0, 0, 255,     // Red -> BGR
      0, 255, 0,     // Green -> BGR
      255, 0, 0,     // Blue -> BGR
      0, 0, 0,       // 4-byte padding
    ]);
  });

  it('handles 4-byte aligned widths without extra padding', () => {
    // 4x1 image -> raw row = 12 bytes (already multiple of 4) -> total 54 + 12 = 66 bytes
    const rgba = new Uint8Array(4 * 1 * 4);
    const bmp = encodeBmpFromRgba(rgba, 4, 1);
    expect(bmp.byteLength).toBe(66);
  });

  it('rejects invalid dimensions or undersized RGBA buffers', () => {
    expect(() => encodeBmpFromRgba(new Uint8Array(4), 0, 1)).toThrow();
    expect(() => encodeBmpFromRgba(new Uint8Array(4), 2, 2)).toThrow();
  });
});

describe('encodeIcoFromPngBytes', () => {
  it('builds a valid single-entry ICO container with ICONDIR + ICONDIRENTRY + PNG payload', () => {
    const pngPayload = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ico = encodeIcoFromPngBytes(pngPayload, 64, 48);
    const view = new DataView(ico.buffer, ico.byteOffset, ico.byteLength);

    expect(ico.byteLength).toBe(22 + pngPayload.byteLength);
    expect(Array.from(ico.slice(0, 6))).toEqual([0, 0, 1, 0, 1, 0]);
    expect(ico[6]).toBe(64);
    expect(ico[7]).toBe(48);
    expect(ico[8]).toBe(0);
    expect(ico[9]).toBe(0);
    expect(view.getUint16(10, true)).toBe(1);
    expect(view.getUint16(12, true)).toBe(32);
    expect(view.getUint32(14, true)).toBe(pngPayload.byteLength);
    expect(view.getUint32(18, true)).toBe(22);
    expect(Array.from(ico.slice(22))).toEqual(Array.from(pngPayload));
  });

  it('encodes 256px width and height as 0 in ICONDIRENTRY', () => {
    const pngPayload = new Uint8Array([1, 2, 3, 4]);
    const ico = encodeIcoFromPngBytes(pngPayload, 256, 256);
    expect(ico[6]).toBe(0);
    expect(ico[7]).toBe(0);
  });

  it('rejects out-of-range dimensions or empty payloads', () => {
    const pngPayload = new Uint8Array([1, 2, 3, 4]);
    expect(() => encodeIcoFromPngBytes(pngPayload, 0, 32)).toThrow();
    expect(() => encodeIcoFromPngBytes(pngPayload, 257, 32)).toThrow();
    expect(() => encodeIcoFromPngBytes(new Uint8Array(0), 32, 32)).toThrow();
  });
});
