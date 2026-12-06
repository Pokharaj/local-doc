export type ToolId = 'scan' | 'images' | 'office' | 'pdf' | 'compress' | 'security';

export interface ChainedPdfPayload {
  id: string;
  file: File;
  sourceTool: Exclude<ToolId, 'compress'>;
}

export type PageSizePreset = 'a4' | 'letter' | 'fit';
export type OrientationMode = 'auto' | 'portrait' | 'landscape';
export type MarginPreset = 'none' | 'small' | 'medium';

export type ScanFilter = 'original' | 'magic' | 'grayscale' | 'bw';

export interface Point2D {
  /** Normalized coordinate in [0, 1] relative to image width/height */
  x: number;
  y: number;
}

export type QuadCorners = [Point2D, Point2D, Point2D, Point2D]; // TL, TR, BR, BL

export interface ScannedPage {
  id: string;
  rawDataUrl: string;
  processedDataUrl: string;
  width: number;
  height: number;
  corners: QuadCorners;
  filter: ScanFilter;
  rotation: 0 | 90 | 180 | 270;
}

export interface ImagePageItem {
  id: string;
  file: File;
  name: string;
  previewUrl: string;
  width: number;
  height: number;
  rotation: 0 | 90 | 180 | 270;
}

export type CompressionPreset = 'balanced' | 'max' | 'high' | 'custom';
export type PdfCompressionMode = 'smart' | 'lossless';
export type ImageOutputFormat = 'original' | 'image/jpeg' | 'image/webp' | 'image/png';
