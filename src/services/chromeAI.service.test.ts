/**
 * Tests for the Chrome Prompt API service wrapper (ARCHITECTURE.md §4 + §12.2).
 *
 * Verifies the service correctly drives the (mocked) LanguageModel global across
 * the scenarios the mock factory is built to express: availability probing,
 * session creation, the download-progress monitor, Blob→ImageBitmap inference,
 * and the structured AIError mapping for QuotaExceededError / missing API /
 * insecure context.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  checkAvailability,
  createInvoiceSession,
  extractInvoice,
  getLanguageModelAPI,
  isSecureContext,
} from './chromeAI.service';
import { AIError } from '@/types/invoice.types';
import {
  installLanguageModelMock,
  removeLanguageModelMock,
  quotaExceededError,
  FIXTURES,
  calls,
  resetCalls,
} from '@/test/chromeAIMock';
import type { PreprocessedImage } from '@/types/invoice.types';

function makePreprocessedImage(): PreprocessedImage {
  return {
    blob: new Blob(['fake-image'], { type: 'image/webp' }),
    width: 1024,
    height: 768,
    format: 'image/webp',
    originalSize: 4_200_000,
    compressedSize: 180_000,
    originalWidth: 4032,
    originalHeight: 3024,
  };
}

describe('chromeAI.service', () => {
  beforeEach(() => {
    resetCalls();
    installLanguageModelMock();
  });

  afterEach(() => {
    installLanguageModelMock();
    vi.restoreAllMocks();
  });

  // -------------------------------------------------------------------------
  // Capability bootstrap
  // -------------------------------------------------------------------------

  describe('getLanguageModelAPI / isSecureContext', () => {
    it('returns the installed global when present', () => {
      expect(getLanguageModelAPI()).toBeDefined();
    });

    it('returns undefined when the global is absent (missing-API scenario)', () => {
      removeLanguageModelMock();
      expect(getLanguageModelAPI()).toBeUndefined();
    });

    it('reports the secure-context flag', () => {
      // happy-dom defaults to a secure context.
      expect(typeof isSecureContext()).toBe('boolean');
    });
  });

  // -------------------------------------------------------------------------
  // Availability
  // -------------------------------------------------------------------------

  describe('checkAvailability', () => {
    it('returns "available" when the mock says so', async () => {
      installLanguageModelMock({ availability: 'available' });
      await expect(checkAvailability()).resolves.toBe('available');
    });

    it('returns "downloadable" when the model is fetchable', async () => {
      installLanguageModelMock({ availability: 'downloadable' });
      await expect(checkAvailability()).resolves.toBe('downloadable');
    });

    it('returns "unavailable" when the API is absent', async () => {
      removeLanguageModelMock();
      await expect(checkAvailability()).resolves.toBe('unavailable');
    });

    it('returns "unavailable" when availability() throws', async () => {
      installLanguageModelMock({ availability: 'available' });
      const api = getLanguageModelAPI()!;
      vi.spyOn(api, 'availability').mockRejectedValue(new Error('boom'));
      await expect(checkAvailability()).resolves.toBe('unavailable');
    });
  });

  // -------------------------------------------------------------------------
  // Session creation
  // -------------------------------------------------------------------------

  describe('createInvoiceSession', () => {
    it('creates a session and exposes context diagnostics', async () => {
      installLanguageModelMock({ contextWindow: 8192, contextUsage: 100 });
      const session = await createInvoiceSession();
      expect(session.contextWindow).toBe(8192);
      expect(session.contextUsage).toBe(100);
      expect(calls.create).toBe(1);
    });

    it('wires the download-progress monitor when a callback is supplied', async () => {
      const onProgress = vi.fn();
      installLanguageModelMock({
        availability: 'available',
        downloadProgress: [0.25, 0.5, 1],
      });
      await createInvoiceSession({ onDownloadProgress: onProgress });
      expect(onProgress).toHaveBeenCalledTimes(3);
      expect(onProgress).toHaveBeenLastCalledWith(1);
    });

    it('maps a missing API to MODEL_UNAVAILABLE', async () => {
      removeLanguageModelMock();
      await expect(createInvoiceSession()).rejects.toMatchObject({
        code: 'MODEL_UNAVAILABLE',
      });
    });

    it('maps a QuotaExceededError to QUOTA_EXCEEDED (recoverable)', async () => {
      installLanguageModelMock({
        availability: 'available',
        createError: quotaExceededError('out of room'),
      });
      await expect(createInvoiceSession()).rejects.toMatchObject({
        code: 'QUOTA_EXCEEDED',
        recoverable: true,
      });
    });
  });

  // -------------------------------------------------------------------------
  // Inference end-to-end (Blob → ImageBitmap → prompt → repair-able text)
  // -------------------------------------------------------------------------

  describe('extractInvoice', () => {
    it('runs inference and returns the raw text + timing metadata', async () => {
      installLanguageModelMock({ response: FIXTURES.cleanInvoice });
      const result = await extractInvoice(makePreprocessedImage());
      expect(result.text).toBe(FIXTURES.cleanInvoice);
      expect(typeof result.bytes).toBe('number');
      expect(result.bytes).toBeGreaterThan(0);
      expect(typeof result.elapsedMs).toBe('number');
      expect(result.elapsedMs).toBeGreaterThanOrEqual(0);
      // The session must be torn down after inference.
      expect(calls.destroy).toBe(1);
    });

    it('maps a QuotaExceededError during prompt() to QUOTA_EXCEEDED', async () => {
      installLanguageModelMock({
        availability: 'available',
        promptError: quotaExceededError('window overflow'),
      });
      await expect(extractInvoice(makePreprocessedImage())).rejects.toMatchObject({
        code: 'QUOTA_EXCEEDED',
        recoverable: true,
      });
    });

    it('maps a generic prompt failure to MALFORMED_RESPONSE', async () => {
      installLanguageModelMock({
        availability: 'available',
        promptError: new Error('inference exploded'),
      });
      await expect(extractInvoice(makePreprocessedImage())).rejects.toMatchObject({
        code: 'MALFORMED_RESPONSE',
      });
    });

    it('still destroys the session when inference throws', async () => {
      installLanguageModelMock({
        availability: 'available',
        promptError: new Error('boom'),
      });
      await expect(extractInvoice(makePreprocessedImage())).rejects.toBeDefined();
      expect(calls.destroy).toBe(1);
    });
  });

  // -------------------------------------------------------------------------
  // Error model
  // -------------------------------------------------------------------------

  describe('AIError', () => {
    it('carries code + recoverable + cause through toJSON()', () => {
      const cause = new Error('underlying');
      const err = new AIError({
        code: 'MODEL_UNAVAILABLE',
        message: 'nope',
        recoverable: false,
        cause,
      });
      expect(err.code).toBe('MODEL_UNAVAILABLE');
      expect(err.recoverable).toBe(false);
      expect(err.cause).toBe(cause);
      expect(err.toJSON()).toEqual({
        code: 'MODEL_UNAVAILABLE',
        message: 'nope',
        recoverable: false,
      });
    });
  });
});
