import {
  computeTargetDimensions,
  encodeBmpFromRgba,
  encodeIcoFromPngBytes,
  getConvertedImageFilename,
  getTargetImageFormatMeta,
  isHeicFile,
  isTiffFile,
  type TargetImageFormatId,
} from './imageConverterCore';

export * from './imageConverterCore';

export interface ImageConvertOptions {
  targetFormat: TargetImageFormatId;
  quality: number;
  maxDimension: number;
  backgroundColor?: string;
}

export interface ConvertedImageResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  width: number;
  height: number;
  previewUrl: string;
}

let avifSupportPromise: Promise<boolean> | null = null;

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error(`Failed to encode image as ${mimeType}.`));
        }
      },
      mimeType,
      quality,
    );
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image file.'));
    img.src = src;
  });
}

type Heic2AnyFn = (typeof import('heic2any'))['default'];

async function loadHeic2Any(): Promise<Heic2AnyFn> {
  const mod = await import('heic2any');
  return (
    (mod as unknown as { default?: Heic2AnyFn }).default ??
    (mod as unknown as Heic2AnyFn)
  );
}

async function loadUtif() {
  const mod = await import('utif');
  return (mod as unknown as { default?: typeof mod }).default ?? mod;
}

async function decodeHeicToPngBlob(file: File): Promise<Blob> {
  const heic2any = await loadHeic2Any();
  const decoded = await heic2any({
    blob: file,
    toType: 'image/png',
  });
  const first = Array.isArray(decoded) ? decoded[0] : decoded;
  if (!(first instanceof Blob)) {
    throw new Error('Failed to decode HEIC/HEIF image.');
  }
  return first;
}

async function decodeTiffToCanvas(file: File): Promise<HTMLCanvasElement> {
  const UTIF = await loadUtif();
  const buffer = await file.arrayBuffer();
  const ifds = UTIF.decode(buffer);
  if (!ifds || ifds.length === 0) {
    throw new Error('Could not decode TIFF image: no image frames found.');
  }

  const ifd = ifds[0];
  UTIF.decodeImage(buffer, ifd, ifds);

  if (!ifd.width || !ifd.height) {
    throw new Error('Could not decode TIFF image: invalid frame dimensions.');
  }

  const rgba = UTIF.toRGBA8(ifd);
  const canvas = document.createElement('canvas');
  canvas.width = ifd.width;
  canvas.height = ifd.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable.');
  }

  const imageData = ctx.createImageData(ifd.width, ifd.height);
  imageData.data.set(rgba);
  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

async function decodeFileToDrawable(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (isHeicFile(file)) {
    const pngBlob = await decodeHeicToPngBlob(file);
    const url = URL.createObjectURL(pngBlob);
    try {
      const img = await loadImageElement(url);
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (!width || !height) {
        throw new Error('Decoded HEIC image has invalid dimensions.');
      }
      return {
        source: img,
        width,
        height,
        cleanup: () => URL.revokeObjectURL(url),
      };
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
  }

  if (isTiffFile(file)) {
    const canvas = await decodeTiffToCanvas(file);
    return {
      source: canvas,
      width: canvas.width,
      height: canvas.height,
      cleanup: () => {},
    };
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(url);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) {
      throw new Error('Unable to determine image dimensions.');
    }
    return {
      source: img,
      width,
      height,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/**
 * Probes and caches whether the current browser supports encoding AVIF via Canvas.toBlob.
 */
export function detectAvifEncodeSupport(): Promise<boolean> {
  if (avifSupportPromise) {
    return avifSupportPromise;
  }

  avifSupportPromise = new Promise<boolean>((resolve) => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(false);
        return;
      }
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, 1, 1);

      canvas.toBlob(
        (blob) => {
          resolve(Boolean(blob && blob.type === 'image/avif'));
        },
        'image/avif',
        0.8,
      );
    } catch {
      resolve(false);
    }
  });

  return avifSupportPromise;
}

/**
 * Decodes an input image file (including HEIC/HEIF and TIFF) into a browser-displayable
 * object URL and reports its natural dimensions. Caller is responsible for revoking `url`.
 */
export async function decodeImagePreviewUrl(
  file: File,
): Promise<{ url: string; width: number; height: number }> {
  if (isHeicFile(file)) {
    const pngBlob = await decodeHeicToPngBlob(file);
    const url = URL.createObjectURL(pngBlob);
    try {
      const img = await loadImageElement(url);
      return {
        url,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
      };
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
  }

  if (isTiffFile(file)) {
    const canvas = await decodeTiffToCanvas(file);
    const pngBlob = await canvasToBlob(canvas, 'image/png');
    const url = URL.createObjectURL(pngBlob);
    return {
      url,
      width: canvas.width,
      height: canvas.height,
    };
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(url);
    return {
      url,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

function hasAnyTransparency(rgba: Uint8ClampedArray): boolean {
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] < 128) {
      return true;
    }
  }
  return false;
}

async function encodeCanvasToGifBlob(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<Blob> {
  const { GIFEncoder, quantize, applyPalette } = await import('gifenc');
  const transparent = hasAnyTransparency(rgba);

  const palette = transparent
    ? quantize(rgba, 256, { format: 'rgba4444', oneBitAlpha: true })
    : quantize(rgba, 256, { format: 'rgb565' });

  const index = applyPalette(
    rgba,
    palette,
    transparent ? 'rgba4444' : 'rgb565',
  );

  const transparentIndex = transparent
    ? palette.findIndex((color) => (color[3] ?? 255) === 0)
    : -1;

  const gif = GIFEncoder();
  gif.writeFrame(index, width, height, {
    palette,
    transparent: transparentIndex >= 0,
    transparentIndex: transparentIndex >= 0 ? transparentIndex : 0,
    repeat: -1,
  });
  gif.finish();

  const bytes = new Uint8Array(gif.bytes());
  return new Blob([bytes], { type: 'image/gif' });
}

export async function convertImageFile(
  file: File,
  options: ImageConvertOptions,
): Promise<ConvertedImageResult> {
  const meta = getTargetImageFormatMeta(options.targetFormat);
  const clampedQuality = Math.min(
    1,
    Math.max(0.01, Number.isFinite(options.quality) ? options.quality : 0.9),
  );

  const decoded = await decodeFileToDrawable(file);

  try {
    const { width: targetWidth, height: targetHeight } = computeTargetDimensions(
      decoded.width,
      decoded.height,
      options.maxDimension,
      options.targetFormat,
    );

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable.');
    }

    if (!meta.supportsTransparency) {
      ctx.fillStyle = options.backgroundColor || '#ffffff';
      ctx.fillRect(0, 0, targetWidth, targetHeight);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(decoded.source, 0, 0, targetWidth, targetHeight);

    let blob: Blob;

    switch (options.targetFormat) {
      case 'png': {
        blob = await canvasToBlob(canvas, 'image/png');
        break;
      }
      case 'jpeg': {
        blob = await canvasToBlob(canvas, 'image/jpeg', clampedQuality);
        break;
      }
      case 'webp': {
        blob = await canvasToBlob(canvas, 'image/webp', clampedQuality);
        break;
      }
      case 'avif': {
        const avifSupported = await detectAvifEncodeSupport();
        if (!avifSupported) {
          throw new Error(
            'This browser does not support AVIF encoding. Try WebP or PNG instead.',
          );
        }
        const avifBlob = await canvasToBlob(canvas, 'image/avif', clampedQuality);
        if (avifBlob.type !== 'image/avif') {
          throw new Error(
            'This browser does not support AVIF encoding. Try WebP or PNG instead.',
          );
        }
        blob = avifBlob;
        break;
      }
      case 'gif': {
        const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);
        blob = await encodeCanvasToGifBlob(
          imageData.data,
          targetWidth,
          targetHeight,
        );
        break;
      }
      case 'bmp': {
        const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);
        const bmpBytes = encodeBmpFromRgba(
          imageData.data,
          targetWidth,
          targetHeight,
        );
        blob = new Blob([bmpBytes], { type: 'image/bmp' });
        break;
      }
      case 'tiff': {
        const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);
        const UTIF = await loadUtif();
        const tiffBuffer = UTIF.encodeImage(
          imageData.data,
          targetWidth,
          targetHeight,
        );
        blob = new Blob([tiffBuffer], { type: 'image/tiff' });
        break;
      }
      case 'ico': {
        const pngBlob = await canvasToBlob(canvas, 'image/png');
        const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
        const icoBytes = encodeIcoFromPngBytes(
          pngBytes,
          targetWidth,
          targetHeight,
        );
        blob = new Blob([icoBytes], { type: 'image/x-icon' });
        break;
      }
    }

    // Most browsers (notably Chrome/Firefox) cannot render image/tiff in <img>,
    // so generate a PNG thumbnail preview URL when the output blob is TIFF.
    const previewUrl =
      options.targetFormat === 'tiff'
        ? URL.createObjectURL(await canvasToBlob(canvas, 'image/png'))
        : URL.createObjectURL(blob);

    return {
      blob,
      filename: getConvertedImageFilename(file.name, options.targetFormat),
      mimeType: meta.mimeType,
      width: targetWidth,
      height: targetHeight,
      previewUrl,
    };
  } finally {
    decoded.cleanup();
  }
}
