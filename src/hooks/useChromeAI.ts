/**
 * Chrome Prompt API orchestration hook (ARCHITECTURE.md §11.1).
 *
 * State machine:
 *   aiStatus: checking | unavailable | available | downloading
 *           | queued_inference | inferring | error
 *   ocrStatus: idle | preprocessing | ocr | ai | success | error
 *
 * - On mount: probe availability via the service layer.
 * - `scanFile(file)`: preprocess → if model ready, run inference immediately;
 *   if `downloading`, enter `queued_inference`, buffer the preprocessed image,
 *   and auto-dequeue once the model becomes available (single-slot queue — a
 *   newer drop replaces a buffered one).
 * - **Memory-leak guard (Correction #3):** on `aiStatus → 'error'`, the
 *   buffered payload is null'd out, object URLs revoked, and `ocrStatus` reset
 *   to `idle`.
 * - Calls `onResult(parsed)` on success with the repaired+coerced invoice data.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import {
  checkAvailability,
  extractInvoice,
  getLanguageModelAPI,
  isSecureContext,
} from '@/services/chromeAI.service';
import { preprocessForInference } from '@/utils/imageHelpers';
import { parseAIResponse } from '@/utils/parseAIResponse';
import type {
  AIError,
  AvailabilityState,
  OCRStatus,
  PreprocessedImage,
} from '@/types/invoice.types';
import type { ParsedAIResponse } from '@/types/invoice.types';
import { AIError as AIErrorClass } from '@/types/invoice.types';

// ---------------------------------------------------------------------------
// Hook options & exposed state
// ---------------------------------------------------------------------------

export interface UseChromeAIOptions {
  /** Fired with a fully repaired+coerced invoice payload on a successful scan. */
  onResult?: (parsed: ParsedAIResponse) => void;
}

export interface QueuedPayload {
  preprocessed: PreprocessedImage;
  /** Object URL for previewing the queued image. */
  previewUrl: string;
  fileName: string;
}

export interface UseChromeAI {
  aiStatus: AIStatusVisible;
  ocrStatus: OCRStatus;
  availability: AvailabilityState | null;
  downloadProgress: number; // 0..1
  error: AIError | null;
  /** The image URL currently being processed/previewed. */
  currentImageUrl: string | null;
  /** A buffered scan waiting for the model to finish downloading. */
  queued: QueuedPayload | null;
  /** Begin the scan pipeline for a user-dropped file. */
  scanFile: (file: File) => Promise<void>;
  /** Cancel any buffered/in-flight work. */
  cancel: () => void;
}

import type { AIStatus } from '@/types/invoice.types';

/** Public aiStatus mirror (kept narrow so components can't drive it directly). */
type AIStatusVisible = AIStatus;

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useChromeAI(options: UseChromeAIOptions = {}): UseChromeAI {
  const { onResult } = options;

  const [aiStatus, setAiStatus] = useState<AIStatus>('checking');
  const [ocrStatus, setOcrStatus] = useState<OCRStatus>('idle');
  const [availability, setAvailability] = useState<AvailabilityState | null>(null);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [error, setError] = useState<AIError | null>(null);
  const [currentImageUrl, setCurrentImageUrl] = useState<string | null>(null);
  const [queued, setQueued] = useState<QueuedPayload | null>(null);

  // Refs hold the latest values for use inside long-lived async closures
  // without re-subscribing effects.
  const availabilityRef = useRef<AvailabilityState | null>(null);
  const queuedRef = useRef<QueuedPayload | null>(null);
  const onResultRef = useRef(onResult);
  const cancelledRef = useRef(false);
  const previewUrlRef = useRef<string | null>(null);

  useEffect(() => {
    onResultRef.current = onResult;
  }, [onResult]);

  /** Revoke any object URL we hold, then drop the ref. */
  const revokePreviewUrl = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  }, []);

  /** Tear down the queued buffer (memory-leak guard, Correction #3). */
  const purgeQueue = useCallback(() => {
    if (queuedRef.current) {
      URL.revokeObjectURL(queuedRef.current.previewUrl);
    }
    queuedRef.current = null;
    setQueued(null);
  }, []);

  // ------------------------------------------------------------------
  // Bootstrap: probe availability on mount.
  // ------------------------------------------------------------------
  useEffect(() => {
    let active = true;
    cancelledRef.current = false;

    async function bootstrap() {
      if (!isSecureContext()) {
        if (!active) return;
        setAiStatus('unavailable');
        setError(
          new AIErrorClass({
            code: 'NOT_SECURE_CONTEXT',
            message: 'A secure context (localhost or https) is required.',
            recoverable: false,
          }),
        );
        return;
      }
      if (!getLanguageModelAPI()) {
        if (!active) return;
        setAiStatus('unavailable');
        setAvailability('unavailable');
        return;
      }

      try {
        const state = await checkAvailability();
        if (!active) return;
        availabilityRef.current = state;
        setAvailability(state);
        if (state === 'available') {
          setAiStatus('available');
        } else if (state === 'downloadable' || state === 'downloading') {
          setAiStatus('downloading');
        } else {
          setAiStatus('unavailable');
        }
      } catch (err) {
        if (!active) return;
        setAiStatus('unavailable');
        const e =
          err instanceof AIErrorClass
            ? err
            : new AIErrorClass({
                code: 'UNKNOWN',
                message: 'Availability probe failed.',
                recoverable: false,
                cause: err,
              });
        setError(e);
      }
    }

    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  // ------------------------------------------------------------------
  // Auto-dequeue: when availability flips to 'available' and we have a
  // buffered payload, run it.
  // ------------------------------------------------------------------
  const runInference = useCallback(
    async (payload: QueuedPayload) => {
      if (cancelledRef.current) return;
      setAiStatus('inferring');
      setOcrStatus('ocr');
      try {
        setOcrStatus('ai');
        const response = await extractInvoice(payload.preprocessed, (fraction) => {
          setDownloadProgress(fraction);
        });
        if (cancelledRef.current) return;

        const parsed = parseAIResponse(response.text);
        setOcrStatus('success');
        onResultRef.current?.(parsed);
      } catch (err) {
        if (cancelledRef.current) return;
        setOcrStatus('error');
        setAiStatus('error');
        const e =
          err instanceof AIErrorClass
            ? err
            : new AIErrorClass({
                code: 'UNKNOWN',
                message: 'Inference failed.',
                recoverable: false,
                cause: err,
              });
        setError(e);

        // Memory-leak guard (Correction #3): destroy buffer + reset ocrStatus.
        purgeQueue();
        setOcrStatus('idle');
      }
    },
    [purgeQueue],
  );

  useEffect(() => {
    // When availability becomes available, fire the queued payload once.
    if (availability === 'available' && queuedRef.current && aiStatus !== 'inferring') {
      const payload = queuedRef.current;
      purgeQueue(); // clears the slot; payload retained by closure
      void runInference(payload);
    }
    // Note: we intentionally do NOT re-run when aiStatus churns; availability
    // is the single trigger for dequeue.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availability, runInference]);

  // ------------------------------------------------------------------
  // scanFile: the public entry point.
  // ------------------------------------------------------------------
  const scanFile = useCallback(
    async (file: File) => {
      cancelledRef.current = false;
      setError(null);
      setOcrStatus('preprocessing');

      // Refresh the preview URL for the viewer.
      revokePreviewUrl();
      const url = URL.createObjectURL(file);
      previewUrlRef.current = url;
      setCurrentImageUrl(url);

      let preprocessed: PreprocessedImage;
      try {
        preprocessed = await preprocessForInference(file);
      } catch (err) {
        setOcrStatus('error');
        const e = new AIErrorClass({
          code: 'UNKNOWN',
          message:
            err instanceof Error ? err.message : 'Image pre-processing failed.',
          recoverable: true,
          cause: err,
        });
        setError(e);
        return;
      }

      if (cancelledRef.current) return;

      // Build a payload handle (with its own preview URL — separate from the
      // raw-file preview so the viewer keeps showing the source doc).
      const previewUrl = URL.createObjectURL(preprocessed.blob);
      const payload: QueuedPayload = { preprocessed, previewUrl, fileName: file.name };

      const state = availabilityRef.current;
      if (state === 'available') {
        setOcrStatus('ocr');
        await runInference(payload);
      } else if (state === 'downloadable' || state === 'downloading' || aiStatus === 'downloading') {
        // Buffer it — single-slot queue: a newer drop replaces the older one.
        if (queuedRef.current) {
          URL.revokeObjectURL(queuedRef.current.previewUrl);
        }
        queuedRef.current = payload;
        setQueued(payload);
        setAiStatus('queued_inference');
        setOcrStatus('idle');

        // If the model is merely downloadable, nudge availability so the
        // download (and subsequent dequeue) kicks off.
        if (state === 'downloadable') {
          void checkAvailability().then((s) => {
            availabilityRef.current = s;
            setAvailability(s);
          });
        }
      } else {
        setOcrStatus('error');
        setAiStatus('error');
        setError(
          new AIErrorClass({
            code: 'MODEL_UNAVAILABLE',
            message: 'The Prompt API is unavailable in this browser.',
            recoverable: false,
          }),
        );
        purgeQueue();
        setOcrStatus('idle');
      }
    },
    [aiStatus, runInference, purgeQueue, revokePreviewUrl],
  );

  // ------------------------------------------------------------------
  // cancel: tear down everything in flight.
  // ------------------------------------------------------------------
  const cancel = useCallback(() => {
    cancelledRef.current = true;
    purgeQueue();
    revokePreviewUrl();
    setCurrentImageUrl(null);
    setOcrStatus('idle');
    // Restore aiStatus from availability if we know it.
    const s = availabilityRef.current;
    if (s === 'available') setAiStatus('available');
    else if (s === 'downloadable' || s === 'downloading') setAiStatus('downloading');
    else if (s === 'unavailable') setAiStatus('unavailable');
    setError(null);
  }, [purgeQueue, revokePreviewUrl]);

  // ------------------------------------------------------------------
  // Unmount cleanup: revoke any held URLs.
  // ------------------------------------------------------------------
  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      if (queuedRef.current) URL.revokeObjectURL(queuedRef.current.previewUrl);
    };
  }, []);

  return {
    aiStatus,
    ocrStatus,
    availability,
    downloadProgress,
    error,
    currentImageUrl,
    queued,
    scanFile,
    cancel,
  };
}
