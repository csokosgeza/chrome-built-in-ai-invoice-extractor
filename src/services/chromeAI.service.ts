/**
 * Chrome Prompt API service layer (ARCHITECTURE.md §4).
 *
 * Isolates every LanguageModel interaction behind a typed, logged boundary.
 * The presentation layer never touches the global directly. No `any`.
 *
 * Key contracts:
 *   - Modern surface: top-level `LanguageModel` + `availability()` four-state
 *     enum (legacy `window.ai`/`capabilities()` is bypassed — §14a).
 *   - Multimodal session created with expectedInputs:[{type:'image'}] and the
 *     system prompt bound via initialPrompts.
 *   - extractInvoice transforms the preprocessed Blob into an ImageBitmap via
 *     createImageBitmap(blob) BEFORE the prompt payload (Correction #1) — a
 *     Blob is not a valid LanguageModel image input.
 *   - Structured output via responseConstraint + omitResponseConstraintInput.
 */

import type {
  AvailabilityState,
  CreateInvoiceSessionOptions,
  LanguageModelMessage,
  LanguageModelMessageContent,
  PreprocessedImage,
  RawAIResponse,
  SessionHandle,
} from '@/types/invoice.types';
import { AIError, SYSTEM_PROMPT } from '@/types/invoice.types';

// ---------------------------------------------------------------------------
// Typing the experimental global
// ---------------------------------------------------------------------------
//
// `@types/dom-chromium-ai` ships the canonical IDL, but its global declarations
// depend on lib version drift. We compose a minimal local interface that mirrors
// the IDL surface we actually use (prompt-api.md) and cast the runtime global
// through it. This keeps the public functions strictly typed without resorting
// to `any`.

type DownloadProgressEvent = Event & {
  loaded: number;
  total: number;
};

interface AICreateMonitor {
  addEventListener(
    type: 'downloadprogress',
    listener: (event: DownloadProgressEvent) => void,
  ): void;
}

interface AICreateMonitorCallback {
  (monitor: AICreateMonitor): void;
}

interface AIResponseConstraintOptions {
  responseConstraint?: object;
  omitResponseConstraintInput?: boolean;
}

interface AISession extends SessionHandle {
  prompt(
    input: LanguageModelMessage[] | string,
    options?: AIResponseConstraintOptions,
  ): Promise<string>;
  destroy(): void;
  readonly contextUsage: number;
  readonly contextWindow: number;
}

interface AISessionCreateOptions {
  expectedInputs?: ReadonlyArray<{ type: string; languages?: string[] }>;
  expectedOutputs?: ReadonlyArray<{ type: string; languages?: string[] }>;
  initialPrompts?: ReadonlyArray<LanguageModelMessage>;
  monitor?: AICreateMonitorCallback;
  signal?: AbortSignal;
}

interface LanguageModelGlobal {
  create(options?: AISessionCreateOptions): Promise<AISession>;
  availability(options?: {
    expectedInputs?: ReadonlyArray<{ type: string; languages?: string[] }>;
  }): Promise<AvailabilityState>;
}

// ---------------------------------------------------------------------------
// Logging (gated behind import.meta.env.DEV per ARCHITECTURE.md §4.4)
// ---------------------------------------------------------------------------

const DEBUG = import.meta.env?.DEV ?? false;

function log(label: string, payload?: unknown): void {
  if (!DEBUG) return;
  if (payload === undefined) {
    // eslint-disable-next-line no-console
    console.debug(`[chromeAI] ${label}`);
  } else {
    // eslint-disable-next-line no-console
    console.debug(`[chromeAI] ${label}`, payload);
  }
}

// ---------------------------------------------------------------------------
// Capability bootstrap
// ---------------------------------------------------------------------------

/**
 * Returns the LanguageModel global if present, else undefined
 * (ARCHITECTURE.md §4.1).
 *
 * Reads from `window` (not a bare `LanguageModel` identifier) so the reference
 * is stable under TS module typing and tree-shaking.
 */
export function getLanguageModelAPI(): LanguageModelGlobal | undefined {
  if (typeof window === 'undefined') return undefined;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const w = window as unknown as { LanguageModel?: LanguageModelGlobal };
  return w.LanguageModel;
}

/** True when the document is in a secure context (localhost or https). */
export function isSecureContext(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext === true;
}

/**
 * Probe availability for a multimodal (image) session. Same options shape is
 * passed to availability() and create() — the Prompt API requires alignment
 * (skill: chrome-built-in-ai).
 */
export async function checkAvailability(): Promise<AvailabilityState> {
  if (!isSecureContext()) {
    throw new AIError({
      code: 'NOT_SECURE_CONTEXT',
      message: 'Prompt API requires a secure context (localhost or https).',
      recoverable: false,
    });
  }
  const api = getLanguageModelAPI();
  if (!api) {
    return 'unavailable';
  }
  const options = {
    expectedInputs: [{ type: 'image' }, { type: 'text', languages: ['en'] }],
    expectedOutputs: [{ type: 'text', languages: ['en'] }],
  };
  try {
    const state = await api.availability(options);
    log('availability', state);
    return state;
  } catch (err) {
    // Some builds throw if the multimodal combination is unsupported.
    log('availability threw', err);
    return 'unavailable';
  }
}

// ---------------------------------------------------------------------------
// Structured-output schema (responseConstraint) — ARCHITECTURE.md §6.3
// ---------------------------------------------------------------------------

const INVOICE_SCHEMA = {
  type: 'object',
  properties: {
    senderCompany: { type: 'string' },
    senderVat: { type: 'string' },
    iban: { type: 'string' },
    bic: { type: 'string' },
    receiverCompany: { type: 'string' },
    receiverAddress: { type: 'string' },
    receiverVat: { type: 'string' },
    invoiceNumber: { type: 'string' },
    issueDate: { type: 'string' },
    dueDate: { type: 'string' },
    currency: { type: 'string' },
    totalGrossAmount: { type: 'number' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          description: { type: 'string' },
          quantity: { type: 'number' },
          unitPrice: { type: 'number' },
          vatRate: { type: 'number' },
          totalAmount: { type: 'number' },
        },
        required: ['description', 'quantity', 'unitPrice', 'vatRate', 'totalAmount'],
      },
    },
  },
  required: [
    'senderCompany',
    'senderVat',
    'iban',
    'bic',
    'receiverCompany',
    'receiverAddress',
    'receiverVat',
    'invoiceNumber',
    'issueDate',
    'dueDate',
    'currency',
    'totalGrossAmount',
    'items',
  ],
} as const;

/**
 * The text portion of the user message. The rich JSON-key instruction set
 * (USER_PROMPT in types/invoice.types.ts) is injected by the hook layer so the
 * service stays schema-driven; here we send a minimal pointer that defers to
 * the responseConstraint for the schema. Kept non-empty to satisfy prompt-shape
 * validation rule 7 (message arrays must be non-empty).
 */
const TEXT_INSTRUCTION_CONTENT: LanguageModelMessageContent = {
  type: 'text',
  value:
    'Extract the invoice data from the attached image into the JSON shape ' +
    'defined by the response constraint. Reply with JSON only.',
};

// ---------------------------------------------------------------------------
// Error mapping
// ---------------------------------------------------------------------------

function mapCreateError(err: unknown): AIError {
  const domName = (err as { name?: string } | null)?.name ?? '';
  const msg = err instanceof Error ? err.message : String(err);

  if (domName === 'QuotaExceededError' || /quota/i.test(msg)) {
    return new AIError({
      code: 'QUOTA_EXCEEDED',
      message: 'Model context window exceeded. Try a smaller or lower-resolution image.',
      recoverable: true,
      cause: err,
    });
  }
  if (domName === 'AbortError' || /abort/i.test(msg)) {
    return new AIError({
      code: 'DOWNLOAD_ABORTED',
      message: 'Model download or session creation was aborted.',
      recoverable: true,
      cause: err,
    });
  }
  return new AIError({
    code: 'MODEL_UNAVAILABLE',
    message: `Could not create a Prompt API session: ${msg}`,
    recoverable: false,
    cause: err,
  });
}

function mapPromptError(err: unknown): AIError {
  const domName = (err as { name?: string } | null)?.name ?? '';
  const msg = err instanceof Error ? err.message : String(err);

  if (domName === 'QuotaExceededError' || /quota|context/i.test(msg)) {
    return new AIError({
      code: 'QUOTA_EXCEEDED',
      message: 'Context window exceeded during inference.',
      recoverable: true,
      cause: err,
    });
  }
  return new AIError({
    code: 'MALFORMED_RESPONSE',
    message: `Inference failed: ${msg}`,
    recoverable: false,
    cause: err,
  });
}

// ---------------------------------------------------------------------------
// Session creation
// ---------------------------------------------------------------------------

/**
 * Create a multimodal invoice-parsing session with the system prompt bound and
 * a download-progress monitor wired (ARCHITECTURE.md §4.1).
 */
export async function createInvoiceSession(
  opts: CreateInvoiceSessionOptions = {},
): Promise<AISession> {
  if (!isSecureContext()) {
    throw new AIError({
      code: 'NOT_SECURE_CONTEXT',
      message: 'Prompt API requires a secure context (localhost or https).',
      recoverable: false,
    });
  }
  const api = getLanguageModelAPI();
  if (!api) {
    throw new AIError({
      code: 'MODEL_UNAVAILABLE',
      message: 'Prompt API (LanguageModel global) is not available in this browser.',
      recoverable: false,
    });
  }

  const options: AISessionCreateOptions = {
    expectedInputs: [{ type: 'image' }, { type: 'text', languages: ['en'] }],
    expectedOutputs: [{ type: 'text', languages: ['en'] }],
    initialPrompts: [{ role: 'system', content: SYSTEM_PROMPT }],
    signal: opts.signal,
  };

  if (opts.onDownloadProgress) {
    options.monitor = (monitor) => {
      monitor.addEventListener('downloadprogress', (event) => {
        const fraction =
          typeof event.total === 'number' && event.total > 0
            ? event.loaded / event.total
            : event.loaded >= 0 && event.loaded <= 1
              ? event.loaded
              : 0;
        opts.onDownloadProgress?.(fraction);
      });
    };
  }

  try {
    log('create session');
    const session = await api.create(options);
    log('session ready', {
      contextWindow: session.contextWindow,
      contextUsage: session.contextUsage,
    });
    return session;
  } catch (err) {
    throw mapCreateError(err);
  }
}

// ---------------------------------------------------------------------------
// Inference
// ---------------------------------------------------------------------------

/**
 * Run inference over a preprocessed invoice image (ARCHITECTURE.md §4.1).
 *
 * Correction #1: the preprocessed payload arrives as a Blob (output of
 * utils/imageHelpers). A Blob is NOT a valid LanguageModel image input — it
 * MUST be transformed into an ImageBitmap via createImageBitmap(blob) first.
 * The ImageBitmap is close()'d in finally to prevent GPU/heap leaks.
 */
export async function extractInvoice(
  preprocessed: PreprocessedImage,
  onProgress?: (fraction: number) => void,
): Promise<RawAIResponse> {
  const session = await createInvoiceSession({ onDownloadProgress: onProgress });
  const startedAt = performance.now();

  // Correction #1 — Blob → ImageBitmap bridge.
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(preprocessed.blob);
    log('bitmap decoded', {
      width: bitmap.width,
      height: bitmap.height,
      format: preprocessed.format,
    });

    // Build the multimodal user message. `value` for image content is an
    // ImageBitmapSource (ImageBitmap qualifies per the IDL typedef).
    const imageContent: LanguageModelMessageContent = {
      type: 'image',
      value: bitmap,
    };

    const response = await session.prompt(
      [
        {
          role: 'user',
          content: [
            // text + image content items in one user turn.
            TEXT_INSTRUCTION_CONTENT,
            imageContent,
          ],
        },
      ],
      {
        // Structured-output upgrade (§6.3) — JSON Schema constraint.
        responseConstraint: INVOICE_SCHEMA as unknown as object,
        omitResponseConstraintInput: true,
      },
    );

    const elapsedMs = Math.round(performance.now() - startedAt);
    const bytes = new Blob([response]).size;
    log('inference complete', { elapsedMs, bytes });

    return { text: response, bytes, elapsedMs };
  } catch (err) {
    throw mapPromptError(err);
  } finally {
    bitmap?.close();
    session.destroy();
  }
}

// ---------------------------------------------------------------------------
// Re-exports for the hook/UI layer
// ---------------------------------------------------------------------------

export type {
  AvailabilityState,
  PreprocessedImage,
  RawAIResponse,
  SessionHandle,
} from '@/types/invoice.types';
