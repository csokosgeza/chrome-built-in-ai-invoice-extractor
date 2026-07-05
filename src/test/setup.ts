/**
 * Global Vitest setup (ARCHITECTURE.md §12.2 mock framework).
 *
 * Runs once before the test suite. Responsibilities:
 *   - Register @testing-library/jest-dom DOM matchers.
 *   - Polyfill the bits of the experimental Prompt API surface that happy-dom
 *     does not ship (window.LanguageModel, createImageBitmap, the download
 *     progress monitor event target, navigator.clipboard). Individual tests can
 *     override these via `installLanguageModelMock(...)` from `./chromeAIMock`.
 *
 * The intent is a deterministic baseline: every test starts with a known,
 * scriptable fake browser, and opts INTO richer behavior only when its scenario
 * needs it.
 */

import '@testing-library/jest-dom/vitest';
import { installLanguageModelMock } from './chromeAIMock';

// ---------------------------------------------------------------------------
// Secure context — the service layer guards every Prompt API entry point on
// `window.isSecureContext`. happy-dom defaults to false (it is neither
// localhost nor https), which would short-circuit every service test into a
// NOT_SECURE_CONTEXT error. The dev workstation runs on http://localhost, which
// IS a secure context per the spec, so we model that here.
// ---------------------------------------------------------------------------
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'isSecureContext', {
    value: true,
    configurable: true,
  });
}

// ---------------------------------------------------------------------------
// navigator.clipboard — backed by an in-memory string so components that
// `navigator.clipboard.writeText` (the Phase 5 export button) work headlessly.
// ---------------------------------------------------------------------------
const clipboardStore = { text: '' };

if (!('clipboard' in navigator) || !navigator.clipboard) {
  Object.defineProperty(navigator, 'clipboard', {
    value: {
      writeText: async (text: string): Promise<void> => {
        clipboardStore.text = text;
      },
      readText: async (): Promise<string> => clipboardStore.text,
    },
    configurable: true,
    writable: true,
  });
}

// ---------------------------------------------------------------------------
// createImageBitmap — happy-dom ships its own, but it strictly validates the
// input and rejects the synthetic Blobs tests construct. The service uses it
// purely as a Blob → ImageBitmap bridge; a lenient stub is sufficient because
// the mock LanguageModel never inspects the bitmap contents. We OVERRIDE the
// built-in unconditionally so tests get a permissive bridge.
// ---------------------------------------------------------------------------
Object.defineProperty(globalThis, 'createImageBitmap', {
  value: async (_blob: Blob): Promise<ImageBitmap> =>
    ({
      width: 0,
      height: 0,
      close: () => {},
    }) as unknown as ImageBitmap,
  configurable: true,
  writable: true,
});
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'createImageBitmap', {
    value: globalThis.createImageBitmap,
    configurable: true,
    writable: true,
  });
}

// ---------------------------------------------------------------------------
// Default LanguageModel mock — "available", echoes a canned clean JSON.
// Tests override with installLanguageModelMock({ ... }) for specific scenarios.
// ---------------------------------------------------------------------------
installLanguageModelMock();
