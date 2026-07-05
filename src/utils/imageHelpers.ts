/**
 * Image pre-processing — token-exhaustion guard (ARCHITECTURE.md §5 / Amendment #1).
 *
 * Raw 4K scans blow up Gemini Nano's context window and throw QuotaExceededError.
 * Every image is downscale-compressed BEFORE it reaches the service layer.
 *
 * Pure browser APIs only: createImageBitmap, OffscreenCanvas (with
 * HTMLCanvasElement fallback), canvas.toBlob.
 */

import type { PreprocessedImage } from '@/types/invoice.types';

/** Maximum bounding-box dimension fed to the model. */
const MAX_BOUNDING_BOX = 1024;
/** WebP encode quality. */
const WEBP_QUALITY = 0.85;
/** JPEG fallback quality (used only if WebP encode yields nothing). */
const JPEG_QUALITY = 0.82;

/**
 * Validate that the supplied File is a decodable image.
 * Throws a typed Error on rejection — callers map to AIError as needed.
 */
export function assertImageFile(file: File): void {
  if (!file.type.startsWith('image/')) {
    throw new Error(`Expected an image file, received "${file.type || 'unknown'}".`);
  }
}

/**
 * Compute the scale factor that brings the larger dimension down to
 * MAX_BOUNDING_BOX, preserving aspect ratio. Returns 1 when no downscale is
 * needed.
 */
export function computeScale(width: number, height: number): number {
  const longest = Math.max(width, height);
  if (longest <= 0 || longest <= MAX_BOUNDING_BOX) return 1;
  return MAX_BOUNDING_BOX / longest;
}

/** Format a byte count as a human-readable string (e.g. "4.2MB"). */
export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, i);
  const digits = i === 0 ? 0 : value < 10 ? 1 : 0;
  return `${value.toFixed(digits)}${units[i]}`;
}

/** A canvas that exposes a 2D context — abstracts over Offscreen/HTML canvas. */
interface CanvasSurface {
  readonly width: number;
  readonly height: number;
  getContext: () => CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  toBlob: (callback: (blob: Blob | null) => void, type: string, quality?: number) => void;
}

function createSurface(width: number, height: number): CanvasSurface {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    return {
      get width() {
        return width;
      },
      get height() {
        return height;
      },
      getContext: () => ctx,
      toBlob: (callback, type, quality) => {
        // OffscreenCanvas.convertToBlob returns a Promise; adapt to the
        // callback shape used by the HTMLCanvasElement path.
        canvas
          .convertToBlob({ type, quality })
          .then((blob) => callback(blob))
          .catch(() => callback(null));
      },
    };
  }

  // Fallback for browsers without OffscreenCanvas.
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return {
    get width() {
      return canvas.width;
    },
    get height() {
      return canvas.height;
    },
    getContext: () => canvas.getContext('2d'),
    toBlob: (callback, type, quality) => canvas.toBlob(callback, type, quality),
  };
}

/** canvas.toBlob wrapped as a Promise. */
function toBlobPromise(
  surface: CanvasSurface,
  type: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => surface.toBlob(resolve, type, quality));
}

/**
 * Downscale + re-encode an image File for inference (ARCHITECTURE.md §5.2).
 *
 * - max(width, height) is clamped to 1024px, aspect ratio preserved.
 * - Re-encoded as WebP (~0.85) with JPEG fallback.
 * - Images already inside the bounding box are still re-encoded (the encode
 *   step itself shrinks payload size meaningfully vs. raw PNG).
 *
 * Never throws on encode failure alone — falls back through the format chain.
 * Throws only on fundamentally undecodable input.
 */
export async function preprocessForInference(file: File): Promise<PreprocessedImage> {
  assertImageFile(file);

  // Decode the source. createImageBitmap accepts a Blob directly.
  const sourceBitmap = await createImageBitmap(file);
  const originalWidth = sourceBitmap.width;
  const originalHeight = sourceBitmap.height;
  const originalSize = file.size;

  try {
    const scale = computeScale(originalWidth, originalHeight);
    const targetWidth = Math.max(1, Math.round(originalWidth * scale));
    const targetHeight = Math.max(1, Math.round(originalHeight * scale));

    const surface = createSurface(targetWidth, targetHeight);
    const ctx = surface.getContext();
    if (!ctx) {
      throw new Error('Failed to acquire a 2D canvas context for pre-processing.');
    }

    // White backdrop so transparent PNGs don't render as black on the model's
    // side (Gemini Nano expects photographed documents).
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(sourceBitmap, 0, 0, targetWidth, targetHeight);

    // Format chain: WebP first, JPEG fallback.
    let blob = await toBlobPromise(surface, 'image/webp', WEBP_QUALITY);
    let format: PreprocessedImage['format'] = 'image/webp';

    if (!blob || blob.size === 0) {
      blob = await toBlobPromise(surface, 'image/jpeg', JPEG_QUALITY);
      format = 'image/jpeg';
    }

    if (!blob || blob.size === 0) {
      throw new Error('Image re-encode produced no payload for either WebP or JPEG.');
    }

    return {
      blob,
      width: targetWidth,
      height: targetHeight,
      format,
      originalSize,
      compressedSize: blob.size,
      originalWidth,
      originalHeight,
    };
  } finally {
    // Always release the decoded source bitmap.
    sourceBitmap.close();
  }
}

/**
 * Build the micro-indicator string shown beneath the viewer
 * (ARCHITECTURE.md §5.3): `IMG 4032×3024 → 1024×768 · 4.2MB→180KB · WEBP`
 */
export function formatPreprocessMetrics(p: PreprocessedImage): string {
  const fmt = p.format === 'image/webp' ? 'WEBP' : 'JPEG';
  return (
    `IMG ${p.originalWidth}×${p.originalHeight} → ${p.width}×${p.height} · ` +
    `${formatBytes(p.originalSize)}→${formatBytes(p.compressedSize)} · ${fmt}`
  );
}
