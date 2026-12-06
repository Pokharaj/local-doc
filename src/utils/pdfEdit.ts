import * as pdfjsLib from 'pdfjs-dist';
import { ensurePdfWorker } from './pdf';

export * from './pdfEditCore';

export async function renderAllPdfThumbnails(
  file: File,
  scale = 0.35,
  onPage?: (pageNum: number, total: number, dataUrl: string) => void,
): Promise<{ pageCount: number; thumbnails: string[] }> {
  ensurePdfWorker();
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data }).promise;
  const pageCount = pdf.numPages;
  const thumbnails: string[] = [];

  for (let i = 1; i <= pageCount; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    let url = '';
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      url = canvas.toDataURL('image/jpeg', 0.78);
    }
    thumbnails.push(url);
    onPage?.(i, pageCount, url);
  }

  await pdf.destroy();
  return { pageCount, thumbnails };
}

export async function renderSinglePdfPagePreview(
  file: File,
  pageNumber: number,
  scale = 1.1,
): Promise<{ dataUrl: string; width: number; height: number; pageCount: number }> {
  ensurePdfWorker();
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data }).promise;
  const pageCount = pdf.numPages;
  const clamped = Math.min(Math.max(1, pageNumber), pageCount);
  const page = await pdf.getPage(clamped);
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  }

  const origVp = page.getViewport({ scale: 1 });
  const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
  await pdf.destroy();
  return {
    dataUrl,
    width: origVp.width,
    height: origVp.height,
    pageCount,
  };
}
