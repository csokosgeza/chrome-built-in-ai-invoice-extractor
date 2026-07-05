/**
 * Obsidian Ledger — strict domain types (ARCHITECTURE.md §8).
 *
 * `any` is forbidden across the codebase; every structure here is rigid and
 * narrows the union of values the AI pipeline, the store, and the UI may
 * exchange.
 */

// ---------------------------------------------------------------------------
// Invoice data model
// ---------------------------------------------------------------------------

/** A single invoice line item. `id` is a React key, not business data. */
export interface InvoiceItem {
  id: string;
  description: string;
  quantity: number | string;
  unitPrice: number | string;
  vatRate: number | string;
  totalAmount: number | string;
}

/** The complete invoice form. Currency + totalGrossAmount extend the reference
 *  app's schema to satisfy ARCHITECTURE.md §8.1 (Invoice Meta section). */
export interface InvoiceFormData {
  // Sender
  senderCompany: string;
  senderVat: string;
  iban: string;
  bic: string;
  // Receiver
  receiverCompany: string;
  receiverAddress: string;
  receiverVat: string;
  // Invoice Meta
  invoiceNumber: string;
  issueDate: string;
  dueDate: string;
  currency: string; // ISO 4217, e.g. "EUR"
  totalGrossAmount: number | string;
  // Line items
  items: InvoiceItem[];
}

/**
 * The shape the language model is asked to return (ARCHITECTURE.md §6.2).
 * Identical to `InvoiceFormData` minus `currency`/`totalGrossAmount` which the
 * prompt also requests — kept as a distinct alias so the parser boundary is
 * explicit. The parser coerces this into `InvoiceFormData`.
 */
export type RawAIInvoiceResponse = Partial<InvoiceFormData> & {
  items?: Partial<InvoiceItem>[];
};

// ---------------------------------------------------------------------------
// Field provenance taxonomy (ARCHITECTURE.md §8.2)
// ---------------------------------------------------------------------------

export type FieldProvenance =
  | 'ai' // value came from the model            → "● AI·INFERRED"
  | 'user' // user confirmed / typed / overrode  → clean chalk, no badge
  | 'derived' // auto-calculated total           → chalk + lime underline + "≡ CALC"
  | 'missing' // required field, model returned none → "○ UNVERIFIED"
  | 'none'; // untouched / not applicable

/** Field keys that may carry provenance. Item fields are addressed by id + key. */
export type ScalarFieldKey = keyof Omit<InvoiceFormData, 'items'>;

export type ItemFieldKey = keyof Omit<InvoiceItem, 'id'>;

export type DerivedFieldKey =
  | 'subtotal'
  | 'vatTotal'
  | 'grandTotal';

/** Provenance map for top-level (scalar) fields. */
export type ScalarProvenanceMap = Partial<Record<ScalarFieldKey, FieldProvenance>>;

/** Provenance map for per-item fields, keyed by item id. */
export type ItemProvenanceMap = Record<string, Partial<Record<ItemFieldKey, FieldProvenance>>>;

/** Provenance for the three roll-up derived totals. */
export type DerivedProvenanceMap = Partial<Record<DerivedFieldKey, FieldProvenance>>;

/**
 * Provenance of an editable field plus (for derived fields only) the override
 * state that severs the recalc link for the session (ARCHITECTURE.md §8.2.1).
 */
export interface DerivedOverrideState {
  /** True once the user has manually edited the field this session. */
  overridden: boolean;
  /** The user-supplied effective value (Constraint #1 domino semantics). */
  value: number;
}

// ---------------------------------------------------------------------------
// Computed totals
// ---------------------------------------------------------------------------

export interface ComputedTotals {
  subtotal: number;
  vatTotal: number;
  grandTotal: number;
}

// ---------------------------------------------------------------------------
// Pre-processing result (utils/imageHelpers.ts)
// ---------------------------------------------------------------------------

export interface PreprocessedImage {
  blob: Blob;
  width: number;
  height: number;
  format: 'image/webp' | 'image/jpeg';
  originalSize: number; // bytes
  compressedSize: number; // bytes
  originalWidth: number;
  originalHeight: number;
}

// ---------------------------------------------------------------------------
// Two-layer JSON-repair output (utils/parseAIResponse.ts)
// ---------------------------------------------------------------------------

/** Which mode fired the regex salvager. */
export type LayerBTrigger = 'none' | 'partial' | 'full-text';

export interface ParsedAIResponse {
  /** Always a complete, coercion-safe shape — never partial. */
  data: InvoiceFormData;
  /** True if Layer A or B touched the output. */
  repaired: boolean;
  /** Items salvaged by Layer B (0 if none were needed). */
  recoveredItemCount: number;
  /** Which Layer B trigger mode fired. */
  layerBTrigger: LayerBTrigger;
  /** Human-readable warnings, surfaced as micro-text in the UI. */
  warnings: string[];
}

// ---------------------------------------------------------------------------
// Service layer types (services/chromeAI.service.ts)
// ---------------------------------------------------------------------------

export type AvailabilityState = 'available' | 'downloadable' | 'downloading' | 'unavailable';

/** The raw text the model returned, before parsing. */
export interface RawAIResponse {
  text: string;
  bytes: number;
  /** Elapsed inference time in milliseconds. */
  elapsedMs: number;
}

export interface SessionHandle {
  /** Destroy the underlying LanguageModel session. Idempotent. */
  destroy: () => void;
}

export interface CreateInvoiceSessionOptions {
  onDownloadProgress?: (fraction: number) => void;
  /** Optional abort for the create() call itself. */
  signal?: AbortSignal;
}

// ---------------------------------------------------------------------------
// Typed error model (ARCHITECTURE.md §4.3)
// ---------------------------------------------------------------------------

export type AIErrorCode =
  | 'MODEL_UNAVAILABLE'
  | 'DOWNLOAD_ABORTED'
  | 'MALFORMED_RESPONSE'
  | 'QUOTA_EXCEEDED'
  | 'INSECURE_CONTEXT'
  | 'NOT_SECURE_CONTEXT'
  | 'UNKNOWN';

export interface AIErrorPayload {
  code: AIErrorCode;
  message: string;
  /** Whether the caller may reasonably retry. */
  recoverable: boolean;
  /** Optional underlying cause for diagnostics. */
  cause?: unknown;
}

export class AIError extends Error {
  readonly code: AIErrorCode;
  readonly recoverable: boolean;
  readonly cause?: unknown;

  constructor(payload: AIErrorPayload) {
    super(payload.message);
    this.name = 'AIError';
    this.code = payload.code;
    this.recoverable = payload.recoverable;
    this.cause = payload.cause;
  }

  toJSON(): AIErrorPayload {
    return { code: this.code, message: this.message, recoverable: this.recoverable };
  }
}

// ---------------------------------------------------------------------------
// State-machine enums (ARCHITECTURE.md §11)
// ---------------------------------------------------------------------------

export type AIStatus =
  | 'checking'
  | 'unavailable'
  | 'available'
  | 'downloading'
  | 'queued_inference'
  | 'inferring'
  | 'error';

export type OCRStatus = 'idle' | 'preprocessing' | 'ocr' | 'ai' | 'success' | 'error';

// ---------------------------------------------------------------------------
// Prompt API message shapes (mirror the LanguageModel IDL — skill:
// chrome-built-in-ai / references/prompt-api.md). Defined locally so the
// service layer is strictly typed without depending on `any` casts of the
// experimental global.
// ---------------------------------------------------------------------------

export type LanguageModelMessageRole = 'system' | 'user' | 'assistant';
export type LanguageModelMessageType = 'text' | 'image' | 'audio';

/** The value of a single message content item. Image content requires an
 *  ImageBitmapSource (ImageBitmap, HTMLCanvasElement, Blob, etc.) — never a
 *  raw Blob fed straight to the engine (Correction #1). */
export type LanguageModelMessageValue =
  | ImageBitmapSource
  | BufferSource
  | string;

export interface LanguageModelMessageContent {
  type: LanguageModelMessageType;
  value: LanguageModelMessageValue;
}

export interface LanguageModelMessage {
  role: LanguageModelMessageRole;
  content: string | LanguageModelMessageContent[];
  prefix?: boolean;
}

// ---------------------------------------------------------------------------
// Prompt constants (ARCHITECTURE.md §6) — kept in types for shared access;
//  the service layer imports them. Plain string literals, no logic.
// ---------------------------------------------------------------------------

export const SYSTEM_PROMPT =
  'You are an expert invoice parser. Extract all data from scanned images into ' +
  'structured JSON. Reply with ONLY valid JSON, nothing else.';

export const USER_PROMPT = `Given this scanned invoice image, extract data into JSON.

Return a JSON object with exactly these keys:
- "senderCompany": company that SENT/issued the invoice
- "senderVat": sender VAT/tax ID (if any)
- "iban": bank IBAN (if any)
- "bic": bank BIC/SWIFT (if any)
- "receiverCompany": company/person BILLED TO
- "receiverAddress": billing address
- "receiverVat": receiver VAT ID (if any)
- "invoiceNumber": invoice number
- "issueDate": issue date
- "dueDate": due/payment date
- "currency": ISO 4217 currency code (e.g. "EUR")
- "totalGrossAmount": grand total as a number
- "items": array of objects, one for EACH AND EVERY line item found on the invoice.
  Each object MUST have exactly:
  {"description" (string), "quantity" (number), "unitPrice" (number),
   "vatRate" (number), "totalAmount" (number)}

CRITICAL: You MUST extract ALL items listed on the invoice. Do not skip any line
items. Do not hallucinate.

Use "" for missing string fields, 0 for missing numbers. JSON only, no text.`;
