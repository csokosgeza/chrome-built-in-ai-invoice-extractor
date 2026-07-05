/**
 * Chrome Prompt API mock factory (ARCHITECTURE.md §12.2).
 *
 * Headless environments (happy-dom / node) do not ship the experimental
 * `LanguageModel` global. Real Chrome downloads a multi-hundred-MB model and
 * cannot be used in CI. This module installs a scriptable, deterministic fake
 * covering every scenario the architecture calls out:
 *
 *   - Clean parse            → availability 'available', prompt() returns clean JSON
 *   - Garbled JSON           → prompt() returns fenced / trailing-comma text
 *   - Catastrophic corruption → prompt() returns prose-wrapped garbage (Layer B (b))
 *   - Partial salvage        → prompt() returns valid JSON but missing items[]
 *   - Download failure       → availability 'available' but create() rejects
 *   - Missing API            → LanguageModel global absent entirely
 *   - QuotaExceededError     → prompt() rejects with a QuotaExceededError-shaped DOMException
 *   - Downloadable / downloading → availability enum reflects model state
 *
 * Usage:
 *   installLanguageModelMock({ availability: 'available', response: '{...}' });
 *   const session = await LanguageModel.create({ monitor: cb });
 *
 * The download-progress monitor is faked via a tiny EventTarget so the
 * `downloadprogress` listener receives `loaded` / `total` payloads identical in
 * shape to the real spec.
 */

// ---------------------------------------------------------------------------
// Types — mirror what the service layer casts through, kept loose on purpose
// (the real IDL is in @types/dom-chromium-ai; tests do not need to be that strict).
// ---------------------------------------------------------------------------

export type AvailabilityState =
  | 'available'
  | 'downloadable'
  | 'downloading'
  | 'unavailable';

interface DownloadProgressEvent extends Event {
  loaded: number;
  total: number;
}

interface Monitor {
  addEventListener(
    type: 'downloadprogress',
    listener: (event: DownloadProgressEvent) => void,
  ): void;
}

interface PromptOptions {
  responseConstraint?: unknown;
  omitResponseConstraintInput?: boolean;
}

interface MockSession {
  prompt(input: unknown, options?: PromptOptions): Promise<string>;
  destroy(): void;
  readonly contextUsage: number;
  readonly contextWindow: number;
}

interface CreateOptions {
  monitor?: (monitor: Monitor) => void;
  signal?: AbortSignal;
}

interface LanguageModelMock {
  create(options?: CreateOptions): Promise<MockSession>;
  availability(): Promise<AvailabilityState>;
}

// ---------------------------------------------------------------------------
// Configurable behavior
// ---------------------------------------------------------------------------

export interface LanguageModelMockConfig {
  /** Returned by availability(). Defaults to 'available'. */
  availability?: AvailabilityState;
  /**
   * String returned by session.prompt(). Defaults to a clean invoice payload.
   * Provide raw garbage to exercise Layer A/B.
   */
  response?: string;
  /** If set, create() rejects with this error after firing any monitor events. */
  createError?: Error;
  /** If set, prompt() rejects with this error. */
  promptError?: Error;
  /** Fired to the monitor as a fake download-progress sequence (0..1). */
  downloadProgress?: number[];
  /** Stable session diagnostics surfaced by the real API. */
  contextWindow?: number;
  contextUsage?: number;
}

const DEFAULT_RESPONSE = JSON.stringify({
  senderCompany: 'Acme GmbH',
  senderVat: 'DE123456789',
  iban: 'DE89370400440532013000',
  bic: 'COBADEFF',
  receiverCompany: 'Buyer Inc',
  receiverAddress: '1 Main St',
  receiverVat: '',
  invoiceNumber: 'INV-1',
  issueDate: '2026-06-30',
  dueDate: '2026-07-30',
  currency: 'EUR',
  totalGrossAmount: 1191.2,
  items: [
    { description: 'Consultancy', quantity: 40, unitPrice: 25, vatRate: 19, totalAmount: 1190 },
    { description: 'Hosting', quantity: 1, unitPrice: 1, vatRate: 19, totalAmount: 1.19 },
  ],
});

/** Resolved config: every optional field filled with a default. */
type ResolvedMockConfig = Required<
  Omit<LanguageModelMockConfig, 'createError' | 'promptError'>
> &
  Pick<LanguageModelMockConfig, 'createError' | 'promptError'>;

let currentConfig: ResolvedMockConfig;

const callState = {
  lastCreateOptions: undefined as CreateOptions | undefined,
  lastPromptInput: undefined as unknown,
  lastPromptOptions: undefined as PromptOptions | undefined,
  createCallCount: 0,
  promptCallCount: 0,
  destroyCallCount: 0,
};

function resetCallState() {
  callState.lastCreateOptions = undefined;
  callState.lastPromptInput = undefined;
  callState.lastPromptOptions = undefined;
  callState.createCallCount = 0;
  callState.promptCallCount = 0;
  callState.destroyCallCount = 0;
}

/**
 * Build a monitor that records its `downloadprogress` listener so create() can
 * fan fake progress events into it. Returns both the monitor (handed to the
 * service's callback) and the captured listeners list.
 */
function buildMonitorWithListeners(seq: number[]): {
  monitor: Monitor;
  listeners: Array<(e: DownloadProgressEvent) => void>;
  seq: number[];
} {
  const listeners: Array<(e: DownloadProgressEvent) => void> = [];
  const monitor: Monitor = {
    addEventListener(_type: 'downloadprogress', listener) {
      listeners.push(listener);
    },
  };
  return { monitor, listeners, seq };
}

function makeSession(cfg: typeof currentConfig): MockSession {
  return {
    async prompt(input: unknown, options?: PromptOptions) {
      callState.promptCallCount += 1;
      callState.lastPromptInput = input;
      callState.lastPromptOptions = options;
      if (cfg.promptError) throw cfg.promptError;
      return cfg.response;
    },
    destroy() {
      callState.destroyCallCount += 1;
    },
    get contextUsage() {
      return cfg.contextUsage;
    },
    get contextWindow() {
      return cfg.contextWindow;
    },
  };
}

const languageModel: LanguageModelMock = {
  async availability() {
    return currentConfig.availability;
  },

  async create(options) {
    callState.createCallCount += 1;
    callState.lastCreateOptions = options;

    // Drive the download-progress monitor if a sequence was configured.
    if (options?.monitor && currentConfig.downloadProgress.length > 0) {
      const { monitor, listeners, seq } = buildMonitorWithListeners(currentConfig.downloadProgress);
      options.monitor(monitor);
      for (const fraction of seq) {
        const event = {
          type: 'downloadprogress',
          loaded: fraction,
          total: 1,
        } as unknown as DownloadProgressEvent;
        for (const listener of listeners) listener(event);
      }
    }

    if (currentConfig.createError) throw currentConfig.createError;
    return makeSession(currentConfig);
  },
};

// ---------------------------------------------------------------------------
// Public installers
// ---------------------------------------------------------------------------

function resolveConfig(partial?: LanguageModelMockConfig): ResolvedMockConfig {
  return {
    availability: partial?.availability ?? 'available',
    response: partial?.response ?? DEFAULT_RESPONSE,
    downloadProgress: partial?.downloadProgress ?? [],
    contextWindow: partial?.contextWindow ?? 4096,
    contextUsage: partial?.contextUsage ?? 0,
    createError: partial?.createError,
    promptError: partial?.promptError,
  };
}

/**
 * Install (or replace) the LanguageModel global on `window`. Idempotent —
 * calling again with new config swaps behavior without re-creating the global,
 * so the reference identity that the service caches stays valid.
 */
export function installLanguageModelMock(config: LanguageModelMockConfig = {}): void {
  currentConfig = resolveConfig(config);
  resetCallState();

  Object.defineProperty(globalThis, 'LanguageModel', {
    value: languageModel,
    configurable: true,
    writable: true,
  });
  if (typeof window !== 'undefined') {
    Object.defineProperty(window, 'LanguageModel', {
      value: languageModel,
      configurable: true,
      writable: true,
    });
  }
}

/** Remove the LanguageModel global entirely (missing-API scenario). */
export function removeLanguageModelMock(): void {
  try {
    delete (globalThis as unknown as Record<string, unknown>).LanguageModel;
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    try {
      delete (window as unknown as Record<string, unknown>).LanguageModel;
    } catch {
      // ignore
    }
  }
}

// ---------------------------------------------------------------------------
// Convenience constructors for the canonical error shapes
// ---------------------------------------------------------------------------

/** A QuotaExceededError-shaped rejection, as the real API would throw. */
export function quotaExceededError(message = 'Context window exceeded'): Error {
  const err = new Error(message);
  err.name = 'QuotaExceededError';
  return err;
}

/** An AbortError-shaped rejection (download cancelled). */
export function abortError(message = 'Download aborted'): Error {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

// ---------------------------------------------------------------------------
// Canned response payloads for the ARCHITECTURE.md §12.2 scenarios
// ---------------------------------------------------------------------------

export const FIXTURES = {
  cleanInvoice: DEFAULT_RESPONSE,

  /** Fenced ```json block with trailing commas — exercises Layer A. */
  garbledFenced:
    '```json\n' +
    '{ "senderCompany": "Acme", "items": [ { "description": "X", "quantity": 1, ' +
    '"unitPrice": 10, "vatRate": 19, "totalAmount": 11.9, } , ], }\n' +
    '```',

  /** Valid JSON but items[] key is absent — exercises Layer B (a) partial. */
  partialNoItems: JSON.stringify({
    senderCompany: 'Acme',
    invoiceNumber: 'INV-2',
    // items key intentionally absent
  }),

  /**
   * Catastrophic corruption: prose-wrapped JSON with extra garbage that breaks
   * JSON.parse entirely — exercises Layer B (b) full-text salvage. The regex
   * salvager must still pull the sender + the embedded item out of the wreckage.
   */
  catastrophicCorrupt:
    'Here is your invoice data: { "senderCompany": "Acme", "invoiceNumber": "INV-3" } ' +
    'and the items are: { "description": "Consultancy", "quantity": 40, "unitPrice": 25, ' +
    '"vatRate": 19, "totalAmount": 1190 } and then the response broke because of ]]}}} garbage',

  /** Completely empty model output. */
  empty: '',
} as const;

// ---------------------------------------------------------------------------
// Introspection — tests assert on these to confirm wiring.
// ---------------------------------------------------------------------------

export const calls = {
  get create() {
    return callState.createCallCount;
  },
  get prompt() {
    return callState.promptCallCount;
  },
  get destroy() {
    return callState.destroyCallCount;
  },
  get lastCreateOptions() {
    return callState.lastCreateOptions;
  },
  get lastPromptInput() {
    return callState.lastPromptInput;
  },
  get lastPromptOptions() {
    return callState.lastPromptOptions;
  },
};

export function resetCalls() {
  resetCallState();
}
