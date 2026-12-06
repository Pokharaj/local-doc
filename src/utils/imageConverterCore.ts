export type TargetImageFormatId =
  | 'jpeg'
  | 'png'
  | 'webp'
  | 'gif'
  | 'avif'
  | 'bmp'
  | 'tiff'
  | 'ico';

export interface ImageFormatMeta {
  id: TargetImageFormatId;
  label: string;
  extension: string;
  mimeType: string;
  supportsQuality: boolean;
  supportsTransparency: boolean;
  description: string;
}

export const TARGET_IMAGE_FORMATS: ImageFormatMeta[] = [
  {
    id: 'jpeg',
    label: 'JPEG',
    extension: 'jpg',
    mimeType: 'image/jpeg',
    supportsQuality: true,
    supportsTransparency: false,
    description: 'Compact lossy format ideal for photos and sharing',
  },
  {
    id: 'png',
    label: 'PNG',
    extension: 'png',
    mimeType: 'image/png',
    supportsQuality: false,
    supportsTransparency: true,
    description: 'Lossless compression with full alpha transparency',
  },
  {
    id: 'webp',
    label: 'WebP',
    extension: 'webp',
    mimeType: 'image/webp',
    supportsQuality: true,
    supportsTransparency: true,
    description: 'Modern web format with smaller files and transparency',
  },
  {
    id: 'gif',
    label: 'GIF',
    extension: 'gif',
    mimeType: 'image/gif',
    supportsQuality: false,
    supportsTransparency: true,
    description: '256-color palette format with broad compatibility',
  },
  {
    id: 'avif',
    label: 'AVIF',
    extension: 'avif',
    mimeType: 'image/avif',
    supportsQuality: true,
    supportsTransparency: true,
    description: 'Next-gen high-efficiency compression (browser-dependent)',
  },
  {
    id: 'bmp',
    label: 'BMP',
    extension: 'bmp',
    mimeType: 'image/bmp',
    supportsQuality: false,
    supportsTransparency: false,
    description: 'Uncompressed 24-bit Windows bitmap image',
  },
  {
    id: 'tiff',
    label: 'TIFF',
    extension: 'tiff',
    mimeType: 'image/tiff',
    supportsQuality: false,
    supportsTransparency: true,
    description: 'Lossless archival format for print and scanning',
  },
  {
    id: 'ico',
    label: 'ICO',
    extension: 'ico',
    mimeType: 'image/x-icon',
    supportsQuality: false,
    supportsTransparency: true,
    description: 'Windows favicon/app icon (auto-resized up to 256×256)',
  },
];

const FORMAT_META_BY_ID: Record<TargetImageFormatId, ImageFormatMeta> =
  Object.fromEntries(
    TARGET_IMAGE_FORMATS.map((fmt) => [fmt.id, fmt]),
  ) as Record<TargetImageFormatId, ImageFormatMeta>;

const HEIC_MIME_TYPES = new Set([
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
]);

const TIFF_MIME_TYPES = new Set(['image/tiff', 'image/x-tiff']);

export const MAX_ICO_DIMENSION = 256;

export function getTargetImageFormatMeta(
  targetFormat: TargetImageFormatId,
): ImageFormatMeta {
  const meta = FORMAT_META_BY_ID[targetFormat];
  if (!meta) {
    throw new Error(`Unsupported target image format: ${String(targetFormat)}`);
  }
  return meta;
}

export const IMAGE_INPUT_ACCEPT_ATTR =
  'image/*,.heic,.heif,.tif,.tiff,.avif,.bmp,.ico,.svg,.webp,.gif,.png,.jpg,.jpeg';

export function isSupportedImageInputFile(file: { name: string; type?: string }): boolean {
  const mime = (file.type ?? '').trim().toLowerCase();
  if (mime.startsWith('image/')) {
    return true;
  }
  return /\.(png|jpe?g|webp|svg|gif|bmp|avif|heic|heif|tiff?|ico)$/i.test(
    file.name.trim(),
  );
}

export function isHeicFile(file: { name: string; type?: string }): boolean {
  const mime = (file.type ?? '').trim().toLowerCase();
  if (HEIC_MIME_TYPES.has(mime)) {
    return true;
  }
  return /\.(heic|heif)$/i.test(file.name.trim());
}

export function isTiffFile(file: { name: string; type?: string }): boolean {
  const mime = (file.type ?? '').trim().toLowerCase();
  if (TIFF_MIME_TYPES.has(mime)) {
    return true;
  }
  return /\.tiff?$/i.test(file.name.trim());
}

export function getConvertedImageFilename(
  originalName: string,
  targetFormat: TargetImageFormatId,
): string {
  const meta = getTargetImageFormatMeta(targetFormat);
  const trimmed = originalName.trim();
  const withoutExt = trimmed.replace(/\.[^.]+$/, '');
  const sanitizedStem =
    withoutExt.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'image';
  return `${sanitizedStem}.${meta.extension}`;
}

export function computeTargetDimensions(
  width: number,
  height: number,
  maxDimension: number,
  targetFormat?: TargetImageFormatId,
): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`Invalid image dimensions: ${width}x${height}`);
  }

  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));

  const userMax =
    Number.isFinite(maxDimension) && maxDimension > 0 ? Math.floor(maxDimension) : 0;
  const effectiveMax =
    targetFormat === 'ico'
      ? userMax > 0
        ? Math.min(userMax, MAX_ICO_DIMENSION)
        : MAX_ICO_DIMENSION
      : userMax;

  const maxEdge = Math.max(safeW, safeH);
  if (effectiveMax > 0 && maxEdge > effectiveMax) {
    const scale = effectiveMax / maxEdge;
    return {
      width: Math.max(1, Math.round(safeW * scale)),
      height: Math.max(1, Math.round(safeH * scale)),
    };
  }

  return { width: safeW, height: safeH };
}

/**
 * Encodes RGBA pixel data into a 24-bit uncompressed Windows BMP (BITMAPINFOHEADER,
 * bottom-up BGR scanlines, 4-byte aligned row stride).
 */
export function encodeBmpFromRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error(`Invalid BMP dimensions: ${width}x${height}`);
  }
  const expectedLength = width * height * 4;
  if (rgba.length < expectedLength) {
    throw new Error(
      `RGBA buffer too small for ${width}x${height} BMP (expected ${expectedLength} bytes, got ${rgba.length})`,
    );
  }

  const fileHeaderSize = 14;
  const dibHeaderSize = 40;
  const pixelOffset = fileHeaderSize + dibHeaderSize;
  const rawRowBytes = width * 3;
  const rowStride = (rawRowBytes + 3) & ~3;
  const pixelDataSize = rowStride * height;
  const totalSize = pixelOffset + pixelDataSize;

  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);

  // BITMAPFILEHEADER (14 bytes)
  out[0] = 0x42; // 'B'
  out[1] = 0x4d; // 'M'
  view.setUint32(2, totalSize, true);
  view.setUint32(6, 0, true); // reserved
  view.setUint32(10, pixelOffset, true);

  // BITMAPINFOHEADER (40 bytes)
  view.setUint32(14, dibHeaderSize, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // positive height => bottom-up DIB
  view.setUint16(26, 1, true); // planes
  view.setUint16(28, 24, true); // bits per pixel
  view.setUint32(30, 0, true); // BI_RGB (uncompressed)
  view.setUint32(34, pixelDataSize, true);
  view.setInt32(38, 2835, true); // 72 DPI horizontal
  view.setInt32(42, 2835, true); // 72 DPI vertical
  view.setUint32(46, 0, true); // colors in palette
  view.setUint32(50, 0, true); // important colors

  for (let y = 0; y < height; y++) {
    const srcY = height - 1 - y;
    const dstRowOffset = pixelOffset + y * rowStride;
    const srcRowOffset = srcY * width * 4;

    for (let x = 0; x < width; x++) {
      const srcIdx = srcRowOffset + x * 4;
      const dstIdx = dstRowOffset + x * 3;
      out[dstIdx] = rgba[srcIdx + 2]; // B
      out[dstIdx + 1] = rgba[srcIdx + 1]; // G
      out[dstIdx + 2] = rgba[srcIdx]; // R
    }
  }

  return out;
}

/**
 * Wraps PNG-encoded icon bytes inside a single-image Windows ICO container.
 */
export function encodeIcoFromPngBytes(
  pngBytes: Uint8Array,
  width: number,
  height: number,
): Uint8Array<ArrayBuffer> {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > MAX_ICO_DIMENSION ||
    height > MAX_ICO_DIMENSION
  ) {
    throw new Error(
      `ICO dimensions must be integers between 1 and ${MAX_ICO_DIMENSION} (got ${width}x${height})`,
    );
  }
  if (pngBytes.byteLength === 0) {
    throw new Error('Cannot build ICO from empty PNG payload');
  }

  const iconDirSize = 6;
  const iconEntrySize = 16;
  const imageOffset = iconDirSize + iconEntrySize;
  const out = new Uint8Array(imageOffset + pngBytes.byteLength);
  const view = new DataView(out.buffer);

  // ICONDIR (6 bytes): reserved=0, type=1 (icon), count=1
  out[0] = 0;
  out[1] = 0;
  out[2] = 1;
  out[3] = 0;
  out[4] = 1;
  out[5] = 0;

  // ICONDIRENTRY (16 bytes)
  out[6] = width === 256 ? 0 : width;
  out[7] = height === 256 ? 0 : height;
  out[8] = 0; // color palette count (0 for >= 8bpp / PNG)
  out[9] = 0; // reserved
  view.setUint16(10, 1, true); // color planes
  view.setUint16(12, 32, true); // bits per pixel
  view.setUint32(14, pngBytes.byteLength, true); // payload size
  view.setUint32(18, imageOffset, true); // payload offset

  out.set(pngBytes, imageOffset);

  return out;
}
