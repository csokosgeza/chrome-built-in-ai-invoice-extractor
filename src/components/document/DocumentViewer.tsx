/**
 * Left-pane document viewer (ARCHITECTURE.md §10).
 *
 * Composes DropZone (when no image) and ImageViewer (when an image is present),
 * threading the OCR pipeline status text into the metrics slot.
 */

import type { AIStatus, OCRStatus, PreprocessedImage } from '@/types/invoice.types';
import { DropZone } from './DropZone';
import { ImageViewer } from './ImageViewer';
import { formatPreprocessMetrics } from '@/utils/imageHelpers';

interface DocumentViewerProps {
  imageUrl: string | null;
  fileName: string | null;
  preprocessed: PreprocessedImage | null;
  aiStatus: AIStatus;
  ocrStatus: OCRStatus;
  onFile: (file: File) => void;
  onCancel: () => void;
}

function statusLine(
  aiStatus: AIStatus,
  ocrStatus: OCRStatus,
): string | null {
  if (aiStatus === 'queued_inference') return '⏸ QUEUED · AWAITING MODEL';
  if (aiStatus === 'inferring' || ocrStatus === 'ai' || ocrStatus === 'ocr') return '⟳ EXTRACTING…';
  if (ocrStatus === 'preprocessing') return '⟳ PREPROCESSING…';
  if (ocrStatus === 'success') return '✓ EXTRACTED';
  if (ocrStatus === 'error') return '✕ FAILED';
  return null;
}

export function DocumentViewer({
  imageUrl,
  fileName,
  preprocessed,
  aiStatus,
  ocrStatus,
  onFile,
}: DocumentViewerProps) {
  if (!imageUrl) {
    return (
      <div className="h-full w-full bg-surface">
        <DropZone onFile={onFile} />
      </div>
    );
  }

  const status = statusLine(aiStatus, ocrStatus);
  const metrics = preprocessed ? formatPreprocessMetrics(preprocessed) : null;

  return (
    <div className="h-full w-full bg-surface">
      <ImageViewer
        imageUrl={imageUrl}
        fileName={fileName}
        metrics={metrics}
        statusText={status}
      />
    </div>
  );
}
