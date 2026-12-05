import type { MarginPreset, OrientationMode, PageSizePreset } from '../types';

export const PAGE_DIMENSIONS_PT = {
  a4: { width: 595.28, height: 841.89 },
  letter: { width: 612, height: 792 },
} as const;

export const MARGIN_POINTS: Record<MarginPreset, number> = {
  none: 0,
  small: 20,
  medium: 42,
};

export interface ComputedPageGeometry {
  pageWidth: number;
  pageHeight: number;
  drawX: number;
  drawY: number;
  drawWidth: number;
  drawHeight: number;
}

export function computePdfPageGeometry(
  imgWidth: number,
  imgHeight: number,
  pageSize: PageSizePreset,
  orientation: OrientationMode,
  margin: MarginPreset,
): ComputedPageGeometry {
  const safeW = Math.max(1, imgWidth);
  const safeH = Math.max(1, imgHeight);
  const marginPt = MARGIN_POINTS[margin];

  if (pageSize === 'fit') {
    const baseW = safeW * 0.75;
    const baseH = safeH * 0.75;
    const pageWidth = baseW + marginPt * 2;
    const pageHeight = baseH + marginPt * 2;
    return {
      pageWidth,
      pageHeight,
      drawX: marginPt,
      drawY: marginPt,
      drawWidth: baseW,
      drawHeight: baseH,
    };
  }

  const base = PAGE_DIMENSIONS_PT[pageSize];
  const useLandscape =
    orientation === 'landscape' || (orientation === 'auto' && safeW > safeH);

  const pageWidth = useLandscape ? base.height : base.width;
  const pageHeight = useLandscape ? base.width : base.height;

  const availW = Math.max(10, pageWidth - marginPt * 2);
  const availH = Math.max(10, pageHeight - marginPt * 2);
  const scale = Math.min(availW / safeW, availH / safeH);
  const drawWidth = safeW * scale;
  const drawHeight = safeH * scale;

  return {
    pageWidth,
    pageHeight,
    drawX: (pageWidth - drawWidth) / 2,
    drawY: (pageHeight - drawHeight) / 2,
    drawWidth,
    drawHeight,
  };
}
