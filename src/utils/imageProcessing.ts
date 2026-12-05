import type { ImageOutputFormat, QuadCorners, ScanFilter } from '../types';

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = src;
  });
}

export async function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export async function getImageDimensions(
  file: File,
): Promise<{ url: string; width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(url);
    return {
      url,
      width: img.naturalWidth || 1000,
      height: img.naturalHeight || 1000,
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/**
 * Solve an 8x8 linear system Ax = b via Gaussian elimination with partial pivoting.
 */
export function solveLinearSystem8(A: number[][], b: number[]): number[] {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(M[row][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = row;
      }
    }
    if (maxVal < 1e-12) {
      throw new Error('Degenerate perspective corners');
    }
    if (pivotRow !== col) {
      [M[col], M[pivotRow]] = [M[pivotRow], M[col]];
    }

    const pivot = M[col][col];
    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot;
    }

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      if (factor === 0) continue;
      for (let j = col; j <= n; j++) {
        M[row][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row[n]);
}

/**
 * Computes the 3x3 inverse homography coefficients [h0..h7] (h8 = 1)
 * mapping destination rectangle (0,0)-(W,H) to source quad corners [TL, TR, BR, BL].
 */
export function computeRectToQuadHomography(
  width: number,
  height: number,
  srcPts: Array<{ x: number; y: number }>,
): number[] {
  const dstPts = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height },
  ];

  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const u = dstPts[i].x;
    const v = dstPts[i].y;
    const x = srcPts[i].x;
    const y = srcPts[i].y;
    A.push([u, v, 1, 0, 0, 0, -x * u, -x * v]);
    b.push(x);
    A.push([0, 0, 0, u, v, 1, -y * u, -y * v]);
    b.push(y);
  }

  return solveLinearSystem8(A, b);
}

export function isFullRectCorners(corners: QuadCorners): boolean {
  const eps = 0.002;
  return (
    Math.abs(corners[0].x) < eps &&
    Math.abs(corners[0].y) < eps &&
    Math.abs(corners[1].x - 1) < eps &&
    Math.abs(corners[1].y) < eps &&
    Math.abs(corners[2].x - 1) < eps &&
    Math.abs(corners[2].y - 1) < eps &&
    Math.abs(corners[3].x) < eps &&
    Math.abs(corners[3].y - 1) < eps
  );
}

/**
 * Apply in-place document enhancement filter on RGBA ImageData.
 */
export function applyScanFilterToImageData(imageData: ImageData, filter: ScanFilter): void {
  if (filter === 'original') return;

  const { data, width, height } = imageData;
  const totalPixels = width * height;

  if (filter === 'grayscale') {
    let minL = 255;
    let maxL = 0;
    const lum = new Uint8Array(totalPixels);
    for (let i = 0, p = 0; i < totalPixels; i++, p += 4) {
      const y = Math.round(0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]);
      lum[i] = y;
      if (y < minL) minL = y;
      if (y > maxL) maxL = y;
    }
    const range = Math.max(32, maxL - minL);
    for (let i = 0, p = 0; i < totalPixels; i++, p += 4) {
      const v = Math.min(255, Math.max(0, Math.round(((lum[i] - minL) / range) * 255)));
      data[p] = v;
      data[p + 1] = v;
      data[p + 2] = v;
    }
    return;
  }

  if (filter === 'magic') {
    // Boost contrast & brighten paper background while keeping ink/colors vivid
    let minV = 255;
    let maxV = 0;
    for (let p = 0; p < data.length; p += 4) {
      const y = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
      if (y < minV) minV = y;
      if (y > maxV) maxV = y;
    }
    const low = minV + (maxV - minV) * 0.04;
    const high = Math.max(low + 40, maxV - (maxV - minV) * 0.06);
    const scale = 255 / (high - low);

    for (let p = 0; p < data.length; p += 4) {
      let r = (data[p] - low) * scale;
      let g = (data[p + 1] - low) * scale;
      let b = (data[p + 2] - low) * scale;
      // Gentle S-curve / white-lift for clean paper
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum > 185) {
        const boost = (lum - 185) * 0.35;
        r += boost;
        g += boost;
        b += boost;
      }
      data[p] = Math.min(255, Math.max(0, Math.round(r)));
      data[p + 1] = Math.min(255, Math.max(0, Math.round(g)));
      data[p + 2] = Math.min(255, Math.max(0, Math.round(b)));
    }
    return;
  }

  if (filter === 'bw') {
    // Bradley-Roth adaptive threshold using an integral image
    const gray = new Uint8Array(totalPixels);
    for (let i = 0, p = 0; i < totalPixels; i++, p += 4) {
      gray[i] = Math.round(0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]);
    }

    const integral = new Float64Array((width + 1) * (height + 1));
    const stride = width + 1;
    for (let y = 1; y <= height; y++) {
      let rowSum = 0;
      const srcRow = (y - 1) * width;
      const dstRow = y * stride;
      const prevRow = (y - 1) * stride;
      for (let x = 1; x <= width; x++) {
        rowSum += gray[srcRow + x - 1];
        integral[dstRow + x] = integral[prevRow + x] + rowSum;
      }
    }

    const s = Math.max(12, Math.round(Math.min(width, height) / 16));
    const halfS = Math.floor(s / 2);
    const t = 0.13; // threshold sensitivity

    for (let y = 0; y < height; y++) {
      const y1 = Math.max(0, y - halfS);
      const y2 = Math.min(height - 1, y + halfS);
      for (let x = 0; x < width; x++) {
        const x1 = Math.max(0, x - halfS);
        const x2 = Math.min(width - 1, x + halfS);
        const count = (x2 - x1 + 1) * (y2 - y1 + 1);
        const sum =
          integral[(y2 + 1) * stride + (x2 + 1)] -
          integral[y1 * stride + (x2 + 1)] -
          integral[(y2 + 1) * stride + x1] +
          integral[y1 * stride + x1];
        const idx = y * width + x;
        const out = gray[idx] * count < sum * (1 - t) ? 0 : 255;
        const p = idx * 4;
        data[p] = out;
        data[p + 1] = out;
        data[p + 2] = out;
      }
    }
  }
}

export async function processScannedPage(
  rawDataUrl: string,
  corners: QuadCorners,
  filter: ScanFilter,
  rotation: 0 | 90 | 180 | 270,
  maxEdge = 1800,
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await loadImageElement(rawDataUrl);
  const srcW = img.naturalWidth;
  const srcH = img.naturalHeight;

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) throw new Error('Canvas 2D context unavailable');
  srcCtx.drawImage(img, 0, 0);

  let workCanvas: HTMLCanvasElement;

  if (isFullRectCorners(corners)) {
    const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));
    workCanvas = document.createElement('canvas');
    workCanvas.width = dstW;
    workCanvas.height = dstH;
    const wCtx = workCanvas.getContext('2d', { willReadFrequently: true });
    if (!wCtx) throw new Error('Canvas 2D context unavailable');
    wCtx.drawImage(srcCanvas, 0, 0, dstW, dstH);
  } else {
    const pxCorners = corners.map((c) => ({ x: c.x * srcW, y: c.y * srcH }));
    const topW = Math.hypot(pxCorners[1].x - pxCorners[0].x, pxCorners[1].y - pxCorners[0].y);
    const botW = Math.hypot(pxCorners[2].x - pxCorners[3].x, pxCorners[2].y - pxCorners[3].y);
    const leftH = Math.hypot(pxCorners[3].x - pxCorners[0].x, pxCorners[3].y - pxCorners[0].y);
    const rightH = Math.hypot(pxCorners[2].x - pxCorners[1].x, pxCorners[2].y - pxCorners[1].y);

    let dstW = Math.max(16, Math.round(Math.max(topW, botW)));
    let dstH = Math.max(16, Math.round(Math.max(leftH, rightH)));
    const scale = Math.min(1, maxEdge / Math.max(dstW, dstH));
    dstW = Math.max(16, Math.round(dstW * scale));
    dstH = Math.max(16, Math.round(dstH * scale));

    workCanvas = document.createElement('canvas');
    workCanvas.width = dstW;
    workCanvas.height = dstH;
    const wCtx = workCanvas.getContext('2d', { willReadFrequently: true });
    if (!wCtx) throw new Error('Canvas 2D context unavailable');

    const srcImageData = srcCtx.getImageData(0, 0, srcW, srcH);
    const dstImageData = wCtx.createImageData(dstW, dstH);
    const sData = srcImageData.data;
    const dData = dstImageData.data;

    try {
      const h = computeRectToQuadHomography(dstW, dstH, pxCorners);
      for (let v = 0; v < dstH; v++) {
        for (let u = 0; u < dstW; u++) {
          const denom = h[6] * u + h[7] * v + 1;
          const sx = (h[0] * u + h[1] * v + h[2]) / denom;
          const sy = (h[3] * u + h[4] * v + h[5]) / denom;

          const outIdx = (v * dstW + u) * 4;
          if (sx < 0 || sx >= srcW - 1 || sy < 0 || sy >= srcH - 1) {
            dData[outIdx] = 255;
            dData[outIdx + 1] = 255;
            dData[outIdx + 2] = 255;
            dData[outIdx + 3] = 255;
            continue;
          }

          const x0 = Math.floor(sx);
          const y0 = Math.floor(sy);
          const dx = sx - x0;
          const dy = sy - y0;
          const w00 = (1 - dx) * (1 - dy);
          const w10 = dx * (1 - dy);
          const w01 = (1 - dx) * dy;
          const w11 = dx * dy;

          const i00 = (y0 * srcW + x0) * 4;
          const i10 = i00 + 4;
          const i01 = i00 + srcW * 4;
          const i11 = i01 + 4;

          dData[outIdx] = Math.round(
            sData[i00] * w00 + sData[i10] * w10 + sData[i01] * w01 + sData[i11] * w11,
          );
          dData[outIdx + 1] = Math.round(
            sData[i00 + 1] * w00 +
              sData[i10 + 1] * w10 +
              sData[i01 + 1] * w01 +
              sData[i11 + 1] * w11,
          );
          dData[outIdx + 2] = Math.round(
            sData[i00 + 2] * w00 +
              sData[i10 + 2] * w10 +
              sData[i01 + 2] * w01 +
              sData[i11 + 2] * w11,
          );
          dData[outIdx + 3] = 255;
        }
      }
      wCtx.putImageData(dstImageData, 0, 0);
    } catch {
      // Fallback to straight resize if corners were collapsed into a line
      wCtx.drawImage(srcCanvas, 0, 0, dstW, dstH);
    }
  }

  // Apply filter
  if (filter !== 'original') {
    const wCtx = workCanvas.getContext('2d', { willReadFrequently: true });
    if (wCtx) {
      const imgData = wCtx.getImageData(0, 0, workCanvas.width, workCanvas.height);
      applyScanFilterToImageData(imgData, filter);
      wCtx.putImageData(imgData, 0, 0);
    }
  }

  // Apply rotation
  let finalCanvas = workCanvas;
  if (rotation !== 0) {
    finalCanvas = document.createElement('canvas');
    const swap = rotation === 90 || rotation === 270;
    finalCanvas.width = swap ? workCanvas.height : workCanvas.width;
    finalCanvas.height = swap ? workCanvas.width : workCanvas.height;
    const fCtx = finalCanvas.getContext('2d');
    if (fCtx) {
      fCtx.translate(finalCanvas.width / 2, finalCanvas.height / 2);
      fCtx.rotate((rotation * Math.PI) / 180);
      fCtx.drawImage(workCanvas, -workCanvas.width / 2, -workCanvas.height / 2);
    }
  }

  return {
    dataUrl: finalCanvas.toDataURL('image/jpeg', 0.92),
    width: finalCanvas.width,
    height: finalCanvas.height,
  };
}

export interface ImageCompressionOptions {
  quality: number; // 0.1 - 1.0
  maxDimension: number; // 0 means no resize
  outputFormat: ImageOutputFormat;
}

export async function compressImageFile(
  file: File,
  options: ImageCompressionOptions,
): Promise<{ blob: Blob; mimeType: string; width: number; height: number; previewUrl: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const origW = img.naturalWidth || 1;
    const origH = img.naturalHeight || 1;

    let targetW = origW;
    let targetH = origH;
    if (options.maxDimension > 0 && Math.max(origW, origH) > options.maxDimension) {
      const ratio = options.maxDimension / Math.max(origW, origH);
      targetW = Math.max(1, Math.round(origW * ratio));
      targetH = Math.max(1, Math.round(origH * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    let targetMime =
      options.outputFormat === 'original'
        ? file.type || 'image/jpeg'
        : options.outputFormat;

    if (targetMime !== 'image/jpeg' && targetMime !== 'image/webp' && targetMime !== 'image/png') {
      targetMime = 'image/jpeg';
    }

    if (targetMime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result);
          else reject(new Error('Failed to encode compressed image'));
        },
        targetMime,
        targetMime === 'image/png' ? undefined : Math.min(1, Math.max(0.1, options.quality)),
      );
    });

    const previewUrl = URL.createObjectURL(blob);
    return { blob, mimeType: targetMime, width: targetW, height: targetH, previewUrl };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
