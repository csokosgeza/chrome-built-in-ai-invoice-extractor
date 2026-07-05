/**
 * Two-layer JSON repair pipeline (ARCHITECTURE.md §7 / Amendment #5 + Constraint #2).
 *
 * LLM output is untrusted and frequently malformed. This module NEVER throws on
 * garbled output — it degrades gracefully through two layers:
 *
 *   Layer A — structural repair: trim, strip ```json fences, extract the first
 *             {...} brace span, strip trailing commas, JSON.parse.
 *
 *   Layer B — regex salvager, two trigger modes:
 *     (a) partial  — Layer A parsed but `items` is missing / not an array / empty.
 *     (b) full-text — Layer A's JSON.parse crashed outright; scan the raw
 *                     unparsed text directly to recover items + scalar fields.
 */

import type {
  InvoiceFormData,
  InvoiceItem,
  LayerBTrigger,
  ParsedAIResponse,
  RawAIInvoiceResponse,
} from '@/types/invoice.types';

// ---------------------------------------------------------------------------
// Empty / default shapes
// ---------------------------------------------------------------------------

export function createEmptyInvoiceItem(): InvoiceItem {
  return {
    id: generateId(),
    description: '',
    quantity: 1,
    unitPrice: 0,
    vatRate: 19, // German default rate, matches the reference app
    totalAmount: 0,
  };
}

export function createEmptyFormData(): InvoiceFormData {
  return {
    senderCompany: '',
    senderVat: '',
    iban: '',
    bic: '',
    receiverCompany: '',
    receiverAddress: '',
    receiverVat: '',
    invoiceNumber: '',
    issueDate: '',
    dueDate: '',
    currency: 'EUR',
    totalGrossAmount: 0,
    items: [],
  };
}

/** crypto.randomUUID with a safe fallback for non-secure contexts. */
export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// ---------------------------------------------------------------------------
// Coercion helpers
// ---------------------------------------------------------------------------

/** Coerce anything to a string; objects/arrays become "" unless stringifiable. */
function coerceString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return fallback;
}

/** Coerce anything to a finite number; non-numeric → fallback (default 0). */
function coerceNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value === 'string') {
    const normalized = value.replace(/[, ]/g, '').trim();
    if (normalized === '') return fallback;
    const n = Number(normalized);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

/** Coerce an unknown value into a valid InvoiceItem, applying safe defaults. */
function coerceInvoiceItem(raw: unknown): InvoiceItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  return {
    id: generateId(),
    description: coerceString(obj.description),
    quantity: coerceNumber(obj.quantity, 0),
    unitPrice: coerceNumber(obj.unitPrice, 0),
    vatRate: coerceNumber(obj.vatRate, 0),
    totalAmount: coerceNumber(obj.totalAmount, 0),
  };
}

// ---------------------------------------------------------------------------
// Layer A — structural repair
// ---------------------------------------------------------------------------

/** Result of Layer A extraction — the body and whether it was modified. */
interface ExtractResult {
  body: string | null;
  /** True if any Layer A step altered the raw input (fence strip, brace
   *  extraction, or trailing-comma removal). Drives the `repaired` flag
   *  (ARCHITECTURE.md §7: "repaired: true if Layer A or B touched the output"). */
  touched: boolean;
}

/**
 * Strip ```json ... ``` fences, extract the first {...} brace span if needed,
 * and remove trailing commas. Returns the cleaned JSON string (or null if no
 * braces are present at all) plus whether any step modified the input.
 */
function extractJsonBody(raw: string): ExtractResult {
  let s = raw.trim();
  let touched = false;

  // Strip a single set of fenced code blocks (```json ... ``` or ``` ... ```).
  const fenceMatch = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    s = fenceMatch[1].trim();
    touched = true;
  }

  if (!s.startsWith('{')) {
    // Pull the first {...} span out of surrounding chatter.
    const braceMatch = s.match(/\{[\s\S]*\}/);
    if (!braceMatch) return { body: null, touched };
    s = braceMatch[0];
    touched = true;
  }

  // Remove trailing commas before `}` or `]` (common LLM artefact).
  const cleaned = s.replace(/,\s*([}\]])/g, '$1');
  if (cleaned !== s) touched = true;

  return { body: cleaned, touched };
}

// ---------------------------------------------------------------------------
// Layer B — regex salvager
// ---------------------------------------------------------------------------

/**
 * Object-pattern that matches a single invoice line item, tolerant of key
 * order and whitespace. Keys: description, quantity, unitPrice, vatRate,
 * totalAmount. Designed to run over EITHER a serialized object OR raw text.
 *
 * Strategy: match each `"description": ...` anchor, then greedily consume up
 * to the next `description` anchor or end-of-object, capturing the surrounding
 * `{ ... }` so we can pull sibling fields out of the same window.
 */
const ITEM_ANCHOR =
  /\{\s*"(?:description)"\s*:\s*"([^"]*)"[^}]*?"(?:quantity)"\s*:\s*([0-9eE.,\-]+)[^}]*?"(?:unitPrice)"\s*:\s*([0-9eE.,\-]+)[^}]*?"(?:vatRate)"\s*:\s*([0-9eE.,\-]+)[^}]*?"(?:totalAmount)"\s*:\s*([0-9eE.,\-]+)[^}]*?\}/gi;

/**
 * A more permissive salvager that accepts ANY ordering of the five keys by
 * scanning a `{ ... }` window and extracting each key individually. Used when
 * the strict anchor fails (e.g. reordered keys, extra fields interleaved).
 */
const OBJECT_WINDOW = /\{[^{}]*\}/g;

const FIELD_PATTERNS: ReadonlyArray<[keyof InvoiceItem, RegExp]> = [
  ['description', /"(?:description)"\s*:\s*"([^"]*)"/i],
  ['quantity', /"(?:quantity)"\s*:\s*([0-9eE.,\-]+)/i],
  ['unitPrice', /"(?:unitPrice)"\s*:\s*([0-9eE.,\-]+)/i],
  ['vatRate', /"(?:vatRate)"\s*:\s*([0-9eE.,\-]+)/i],
  ['totalAmount', /"(?:totalAmount)"\s*:\s*([0-9eE.,\-]+)/i],
];

/** A window counts as an item only if it mentions description + at least total. */
function windowLooksLikeItem(window: string): boolean {
  const hasDescription = /"description"/i.test(window);
  const hasTotal = /"totalAmount"/i.test(window);
  return hasDescription && hasTotal;
}

/** Pull one InvoiceItem out of an arbitrary `{ ... }` window of text. */
function salvageItemFromWindow(window: string): InvoiceItem | null {
  const partial: Record<string, string> = {};
  for (const [key, pattern] of FIELD_PATTERNS) {
    const m = window.match(pattern);
    if (m) partial[key] = m[1];
  }
  if (partial.description === undefined && partial.totalAmount === undefined) {
    return null;
  }
  return coerceInvoiceItem({
    description: partial.description ?? '',
    quantity: partial.quantity ?? 0,
    unitPrice: partial.unitPrice ?? 0,
    vatRate: partial.vatRate ?? 0,
    totalAmount: partial.totalAmount ?? 0,
  });
}

/**
 * Run the regex salvager over an arbitrary blob of text and return recovered
 * items. Used by both Layer B trigger modes (partial + full-text).
 */
function salvageItemsFromText(text: string): InvoiceItem[] {
  const found: InvoiceItem[] = [];
  const seen = new Set<string>();

  // Pass 1 — strict anchor (preserves order, fast).
  for (const match of text.matchAll(ITEM_ANCHOR)) {
    const [, description, quantity, unitPrice, vatRate, totalAmount] = match;
    const item = coerceInvoiceItem({ description, quantity, unitPrice, vatRate, totalAmount });
    if (item && !seen.has(item.description)) {
      seen.add(item.description);
      found.push(item);
    }
  }
  if (found.length > 0) return found;

  // Pass 2 — permissive window scan (handles reordered / interleaved keys).
  for (const windowMatch of text.matchAll(OBJECT_WINDOW)) {
    const window = windowMatch[0];
    if (!windowLooksLikeItem(window)) continue;
    const item = salvageItemFromWindow(window);
    if (item && !seen.has(item.description)) {
      seen.add(item.description);
      found.push(item);
    }
  }
  return found;
}

/** Recover scalar top-level fields from raw text (mode b only). */
function salvageScalarFields(text: string): Partial<InvoiceFormData> {
  const out: Partial<InvoiceFormData> = {};
  const scalarSpec: ReadonlyArray<[keyof InvoiceFormData, 'string' | 'number', RegExp]> = [
    ['senderCompany', 'string', /"(?:senderCompany)"\s*:\s*"([^"]*)"/i],
    ['senderVat', 'string', /"(?:senderVat)"\s*:\s*"([^"]*)"/i],
    ['iban', 'string', /"(?:iban)"\s*:\s*"([^"]*)"/i],
    ['bic', 'string', /"(?:bic)"\s*:\s*"([^"]*)"/i],
    ['receiverCompany', 'string', /"(?:receiverCompany)"\s*:\s*"([^"]*)"/i],
    ['receiverAddress', 'string', /"(?:receiverAddress)"\s*:\s*"([^"]*)"/i],
    ['receiverVat', 'string', /"(?:receiverVat)"\s*:\s*"([^"]*)"/i],
    ['invoiceNumber', 'string', /"(?:invoiceNumber)"\s*:\s*"([^"]*)"/i],
    ['issueDate', 'string', /"(?:issueDate)"\s*:\s*"([^"]*)"/i],
    ['dueDate', 'string', /"(?:dueDate)"\s*:\s*"([^"]*)"/i],
    ['currency', 'string', /"(?:currency)"\s*:\s*"([A-Za-z]{3})"/i],
    ['totalGrossAmount', 'number', /"(?:totalGrossAmount)"\s*:\s*([0-9eE.,\-]+)/i],
  ];

  for (const [key, kind, pattern] of scalarSpec) {
    const m = text.match(pattern);
    if (!m) continue;
    if (kind === 'string') {
      (out as Record<string, unknown>)[key] = coerceString(m[1]);
    } else {
      (out as Record<string, unknown>)[key] = coerceNumber(m[1], 0);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

/**
 * Parse raw model output into a complete, coercion-safe InvoiceFormData.
 * Never throws (ARCHITECTURE.md §7).
 */
export function parseAIResponse(raw: string): ParsedAIResponse {
  const warnings: string[] = [];
  let repaired = false;
  let layerBTrigger: LayerBTrigger = 'none';

  const base = createEmptyFormData();

  // -- Layer A: structural repair -------------------------------------------
  const { body, touched: layerATouched } = extractJsonBody(raw);
  if (layerATouched) repaired = true;

  let parsed: RawAIInvoiceResponse | null = null;

  if (body !== null) {
    try {
      parsed = JSON.parse(body) as RawAIInvoiceResponse;
    } catch {
      // Layer A crashed — fall to Layer B trigger mode (b): full-text salvage.
      repaired = true;
      layerBTrigger = 'full-text';
      warnings.push('Layer A JSON.parse failed; ran full-text regex salvage.');
    }
  } else {
    repaired = true;
    layerBTrigger = 'full-text';
    warnings.push('No JSON object body found; ran full-text regex salvage.');
  }

  // -- Apply scalar fields ---------------------------------------------------
  if (parsed) {
    base.senderCompany = coerceString(parsed.senderCompany);
    base.senderVat = coerceString(parsed.senderVat);
    base.iban = coerceString(parsed.iban);
    base.bic = coerceString(parsed.bic);
    base.receiverCompany = coerceString(parsed.receiverCompany);
    base.receiverAddress = coerceString(parsed.receiverAddress);
    base.receiverVat = coerceString(parsed.receiverVat);
    base.invoiceNumber = coerceString(parsed.invoiceNumber);
    base.issueDate = coerceString(parsed.issueDate);
    base.dueDate = coerceString(parsed.dueDate);
    base.currency = coerceString(parsed.currency, 'EUR').slice(0, 3).toUpperCase() || 'EUR';
    base.totalGrossAmount = coerceNumber(parsed.totalGrossAmount, 0);
  } else if (layerBTrigger === 'full-text') {
    // Mode (b) — recover scalars from the raw text too.
    const salvaged = salvageScalarFields(raw);
    Object.assign(base, salvaged);
    if (!base.currency) base.currency = 'EUR';
  }

  // -- Apply items -----------------------------------------------------------
  let items: InvoiceItem[] = [];

  if (parsed && Array.isArray(parsed.items) && parsed.items.length > 0) {
    items = parsed.items
      .map((item) => coerceInvoiceItem(item))
      .filter((item): item is InvoiceItem => item !== null);
  }

  // -- Layer B trigger mode (a): partial salvage -----------------------------
  // Invoked whenever Layer A parsed but items are absent/malformed/empty,
  // regardless of whether the salvager ultimately recovers anything. The
  // trigger describes invocation, not success.
  if (parsed && items.length === 0) {
    if (layerBTrigger === 'none') layerBTrigger = 'partial';
    repaired = true;
    const salvaged = salvageItemsFromText(body ?? raw);
    if (salvaged.length > 0) {
      warnings.push(`items[] array was missing/empty; salvaged ${salvaged.length} item(s).`);
      items = salvaged;
    } else if (Array.isArray(parsed.items)) {
      warnings.push('items[] present but no valid item objects could be coerced.');
    } else {
      warnings.push('items[] key missing from model output.');
    }
  }

  // -- Layer B trigger mode (b) already populated items via full-text scan --
  if (!parsed && layerBTrigger === 'full-text') {
    const salvaged = salvageItemsFromText(raw);
    if (salvaged.length > 0) {
      warnings.push(`Full-text salvage recovered ${salvaged.length} item(s).`);
      items = salvaged;
    } else {
      warnings.push('Full-text salvage recovered no line items.');
    }
  }

  base.items = items;

  return {
    data: base,
    repaired,
    recoveredItemCount: layerBTrigger === 'none' ? 0 : items.length,
    layerBTrigger,
    warnings,
  };
}
