declare module 'gifenc' {
  export type GifQuantizeFormat = 'rgb565' | 'rgb444' | 'rgba4444';

  export interface GifQuantizeOptions {
    format?: GifQuantizeFormat;
    oneBitAlpha?: boolean | number;
    clearAlpha?: boolean;
    clearAlphaThreshold?: number;
    clearAlphaColor?: number;
  }

  export interface GifWriteFrameOptions {
    palette?: number[][];
    first?: boolean;
    transparent?: boolean;
    transparentIndex?: number;
    delay?: number;
    repeat?: number;
    colorDepth?: number;
    dispose?: number;
  }

  export interface GifEncoderInstance {
    reset(): void;
    finish(): void;
    bytes(): Uint8Array;
    bytesView(): Uint8Array;
    readonly buffer: ArrayBuffer;
    writeHeader(): void;
    writeFrame(
      index: Uint8Array,
      width: number,
      height: number,
      opts?: GifWriteFrameOptions,
    ): void;
  }

  export function GIFEncoder(opt?: {
    initialCapacity?: number;
    auto?: boolean;
  }): GifEncoderInstance;

  export function quantize(
    rgba: Uint8ClampedArray | Uint8Array,
    maxColors: number,
    options?: GifQuantizeOptions,
  ): number[][];

  export function applyPalette(
    rgba: Uint8ClampedArray | Uint8Array,
    palette: number[][],
    format?: GifQuantizeFormat,
  ): Uint8Array;

  export default GIFEncoder;
}

declare module 'utif' {
  export interface UtifIfd {
    width: number;
    height: number;
    data: Uint8Array;
    [tag: string]: unknown;
  }

  export function decode(buffer: ArrayBuffer): UtifIfd[];
  export function decodeImage(
    buffer: ArrayBuffer,
    ifd: UtifIfd,
    ifds?: UtifIfd[],
  ): void;
  export function toRGBA8(ifd: UtifIfd): Uint8Array;
  export function encodeImage(
    rgba: ArrayBuffer | Uint8Array | Uint8ClampedArray,
    width: number,
    height: number,
    metadata?: Record<string, unknown>,
  ): ArrayBuffer;
  export function encode(ifds: Record<string, unknown>[]): ArrayBuffer;

  const UTIF: {
    decode: typeof decode;
    decodeImage: typeof decodeImage;
    toRGBA8: typeof toRGBA8;
    encodeImage: typeof encodeImage;
    encode: typeof encode;
  };

  export default UTIF;
}
