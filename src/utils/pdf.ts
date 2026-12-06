import { PDFDocument } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { MarginPreset, OrientationMode, PageSizePreset } from '../types';
import { loadImageElement } from './imageProcessing';
import { computePdfPageGeometry } from './pdfGeometry';

export { computePdfPageGeometry, PAGE_DIMENSIONS_PT } from './pdfGeometry';

let workerConfigured = false;

export function ensurePdfWorker(): void {
  if (!workerConfigured) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    workerConfigured = true;
  }
}

export interface PdfImageInput {
  src: string;
  rotation?: 0 | 90 | 180 | 270;
  mimeHint?: string;
}

async function rasterizeImageForPdf(
  src: string,
  rotation: 0 | 90 | 180 | 270 = 0,
  preservePngAlpha = false,
): Promise<{ bytes: Uint8Array; format: 'png' | 'jpeg'; width: number; height: number }> {
  const img = await loadImageElement(src);
  const srcW = img.naturalWidth || 1000;
  const srcH = img.naturalHeight || 1000;
  const swap = rotation === 90 || rotation === 270;
  const outW = swap ? srcH : srcW;
  const outH = swap ? srcW : srcH;

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  if (!preservePngAlpha) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
  }

  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(img, -srcW / 2, -srcH / 2, srcW, srcH);
  ctx.restore();

  const mime = preservePngAlpha ? 'image/png' : 'image/jpeg';
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode image for PDF'))),
      mime,
      preservePngAlpha ? undefined : 0.92,
    );
  });

  const buffer = await blob.arrayBuffer();
  return {
    bytes: new Uint8Array(buffer),
    format: preservePngAlpha ? 'png' : 'jpeg',
    width: outW,
    height: outH,
  };
}

export interface BuildPdfOptions {
  pageSize: PageSizePreset;
  orientation: OrientationMode;
  margin: MarginPreset;
  onProgress?: (current: number, total: number) => void;
}

export async function buildPdfFromImages(
  items: PdfImageInput[],
  options: BuildPdfOptions,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setCreator('PDF & Image Tools (100% Client-Side)');
  pdfDoc.setProducer('PDF & Image Tools');

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    options.onProgress?.(i + 1, items.length);

    const isPngLike =
      item.mimeHint === 'image/png' ||
      item.mimeHint === 'image/svg+xml' ||
      item.mimeHint === 'image/webp' ||
      item.mimeHint === 'image/gif' ||
      item.mimeHint === 'image/avif' ||
      item.mimeHint === 'image/x-icon' ||
      item.mimeHint === 'image/vnd.microsoft.icon';

    const raster = await rasterizeImageForPdf(item.src, item.rotation ?? 0, isPngLike);
    const embedded =
      raster.format === 'png'
        ? await pdfDoc.embedPng(raster.bytes)
        : await pdfDoc.embedJpg(raster.bytes);

    const geom = computePdfPageGeometry(
      raster.width,
      raster.height,
      options.pageSize,
      options.orientation,
      options.margin,
    );

    const page = pdfDoc.addPage([geom.pageWidth, geom.pageHeight]);
    page.drawImage(embedded, {
      x: geom.drawX,
      y: geom.drawY,
      width: geom.drawWidth,
      height: geom.drawHeight,
    });
  }

  return pdfDoc.save({ useObjectStreams: true });
}

export async function buildPdfFromCanvases(
  canvases: HTMLCanvasElement[],
  jpegQuality = 0.9,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setCreator('PDF & Image Tools (100% Client-Side)');
  pdfDoc.setProducer('PDF & Image Tools');

  for (const canvas of canvases) {
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode page canvas'))),
        'image/jpeg',
        jpegQuality,
      );
    });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const embedded = await pdfDoc.embedJpg(bytes);
    // Keep standard 72 pt/in layout scaled from 2x/96dpi canvas
    const ptW = (canvas.width * 72) / 144;
    const ptH = (canvas.height * 72) / 144;
    const page = pdfDoc.addPage([ptW, ptH]);
    page.drawImage(embedded, { x: 0, y: 0, width: ptW, height: ptH });
  }

  return pdfDoc.save({ useObjectStreams: true });
}

export async function renderPdfInfoAndThumbnail(
  file: File,
): Promise<{ pageCount: number; thumbnailUrl: string | null }> {
  ensurePdfWorker();
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({ data });
  const pdf = await loadingTask.promise;
  const pageCount = pdf.numPages;

  let thumbnailUrl: string | null = null;
  if (pageCount > 0) {
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 0.45 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      thumbnailUrl = canvas.toDataURL('image/jpeg', 0.8);
    }
  }
  await pdf.destroy();
  return { pageCount, thumbnailUrl };
}

export interface SmartPdfCompressionOptions {
  dpi: number; // e.g. 72, 110, 150, 200
  quality: number; // 0.25 - 0.95
  onProgress?: (page: number, total: number) => void;
}

export async function compressPdfSmart(
  file: File,
  options: SmartPdfCompressionOptions,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  ensurePdfWorker();
  const raw = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({ data: raw });
  const srcPdf = await loadingTask.promise;
  const outPdf = await PDFDocument.create();
  outPdf.setCreator('PDF & Image Tools Compressor');
  outPdf.setProducer('PDF & Image Tools');

  const scale = Math.max(0.5, options.dpi / 72);

  for (let pageNum = 1; pageNum <= srcPdf.numPages; pageNum++) {
    options.onProgress?.(pageNum, srcPdf.numPages);
    const page = await srcPdf.getPage(pageNum);
    const origViewport = page.getViewport({ scale: 1 });
    const renderViewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(renderViewport.width));
    canvas.height = Math.max(1, Math.round(renderViewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: renderViewport, canvas }).promise;

    const jpegBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('JPEG encoding failed'))),
        'image/jpeg',
        Math.min(0.95, Math.max(0.2, options.quality)),
      );
    });

    const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
    const embedded = await outPdf.embedJpg(jpegBytes);
    const outPage = outPdf.addPage([origViewport.width, origViewport.height]);
    outPage.drawImage(embedded, {
      x: 0,
      y: 0,
      width: origViewport.width,
      height: origViewport.height,
    });
  }

  const pageCount = srcPdf.numPages;
  await srcPdf.destroy();
  const bytes = await outPdf.save({ useObjectStreams: true });
  return { bytes, pageCount };
}

export async function compressPdfLossless(
  file: File,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const raw = new Uint8Array(await file.arrayBuffer());
  const pdfDoc = await PDFDocument.load(raw, { ignoreEncryption: true });
  pdfDoc.setTitle('');
  pdfDoc.setAuthor('');
  pdfDoc.setSubject('');
  pdfDoc.setKeywords([]);
  pdfDoc.setCreator('PDF & Image Tools');
  pdfDoc.setProducer('PDF & Image Tools');
  const bytes = await pdfDoc.save({ useObjectStreams: true });
  return { bytes, pageCount: pdfDoc.getPageCount() };
}
