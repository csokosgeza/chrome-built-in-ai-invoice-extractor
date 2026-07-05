/**
 * Central invoice form state (ARCHITECTURE.md §11.2 + §8.2.1).
 *
 * - Form data + parallel per-field provenance maps (5-state taxonomy).
 * - Per-line auto-calc of `totalAmount = qty × price × (1 + vat/100)` → `derived`.
 * - Roll-up totals: subtotal / vatTotal / grandTotal, all `derived` by default.
 * - **Calculated Dependency Chain (Constraint #1 domino effect):** each derived
 *   field carries an `effective(field) = override ?? computed` value, and
 *   downstream formulas consume the *effective* upstream value, not the raw
 *   computed one. Editing a derived field severs its recalc link (`derived →
 *   user`) for the session; `revertFieldOverride` clears it.
 *
 * Implemented as a Context-backed reducer so the whole workspace reads from a
 * single source of truth without prop-drilling.
 */

import { createContext, useContext, useMemo, useReducer } from 'react';
import type { ReactNode } from 'react';

import type {
  ComputedTotals,
  DerivedFieldKey,
  DerivedOverrideState,
  FieldProvenance,
  InvoiceFormData,
  InvoiceItem,
  ItemFieldKey,
  ItemProvenanceMap,
  ParsedAIResponse,
  ScalarFieldKey,
  ScalarProvenanceMap,
} from '@/types/invoice.types';
import { createEmptyFormData } from '@/utils/parseAIResponse';

// ---------------------------------------------------------------------------
// State shape
// ---------------------------------------------------------------------------

export interface InvoiceStoreState {
  data: InvoiceFormData;
  scalarProvenance: ScalarProvenanceMap;
  itemProvenance: ItemProvenanceMap;
  derivedOverrides: Partial<Record<DerivedFieldKey, DerivedOverrideState>>;
  /** Last successful scan metadata, surfaced in the UI. */
  lastScan: {
    repaired: boolean;
    layerBTrigger: ParsedAIResponse['layerBTrigger'];
    recoveredItemCount: number;
    warnings: string[];
  } | null;
  /**
   * AI-influx flash signal (Phase 4, Task 1). Bumped on every APPLY_SCAN;
   * components use it as a React key/effect dependency to trigger a 300ms
   * lime flash on fields that just entered the `ai` provenance.
   */
  pulseGeneration: number;
  /** Item ids that entered the `ai` provenance on the most recent scan. */
  pulsedItemIds: ReadonlySet<string>;
}

const REQUIRED_SCALAR_FIELDS: ReadonlySet<ScalarFieldKey> = new Set<ScalarFieldKey>([
  'senderCompany',
  'receiverCompany',
  'receiverAddress',
  'invoiceNumber',
  'issueDate',
]);

const DERIVED_FIELDS: ReadonlySet<DerivedFieldKey> = new Set<DerivedFieldKey>([
  'subtotal',
  'vatTotal',
  'grandTotal',
]);

function createInitialState(): InvoiceStoreState {
  return {
    data: createEmptyFormData(),
    scalarProvenance: {},
    itemProvenance: {},
    derivedOverrides: {},
    lastScan: null,
    pulseGeneration: 0,
    pulsedItemIds: new Set<string>(),
  };
}

// ---------------------------------------------------------------------------
// Derived math
// ---------------------------------------------------------------------------

/** Coerce a numeric-or-string invoice value to a finite number. */
function toNumber(value: number | string): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const n = Number(String(value).replace(/[, ]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

/** The per-line formula mandated by ARCHITECTURE.md §8.2.1. */
function computeLineTotal(item: InvoiceItem): number {
  const qty = toNumber(item.quantity);
  const price = toNumber(item.unitPrice);
  const vat = toNumber(item.vatRate);
  return qty * price * (1 + vat / 100);
}

/** Raw computed totals from the line items (net of overrides). */
function computeTotalsFromItems(items: InvoiceItem[]): ComputedTotals {
  let subtotal = 0;
  let vatTotal = 0;
  for (const item of items) {
    const qty = toNumber(item.quantity);
    const price = toNumber(item.unitPrice);
    const vat = toNumber(item.vatRate);
    subtotal += qty * price;
    vatTotal += qty * price * (vat / 100);
  }
  return { subtotal, vatTotal, grandTotal: subtotal + vatTotal };
}

/**
 * Effective totals honoring the domino rule (Constraint #1):
 *   subtotal   = override ?? computedSubtotal
 *   vatTotal   = override ?? computedVatTotal
 *   grandTotal = override ?? effective(subtotal) + effective(vatTotal)
 *
 * Grand total reads the EFFECTIVE subtotal/vatTotal, so overriding subtotal
 * flows through to grand total automatically.
 */
export function computeEffectiveTotals(
  items: InvoiceItem[],
  overrides: Partial<Record<DerivedFieldKey, DerivedOverrideState>>,
): ComputedTotals & { computed: ComputedTotals } {
  const computed = computeTotalsFromItems(items);

  const effectiveSubtotal =
    overrides.subtotal?.overridden ? overrides.subtotal.value : computed.subtotal;
  const effectiveVatTotal =
    overrides.vatTotal?.overridden ? overrides.vatTotal.value : computed.vatTotal;
  const grandBase = effectiveSubtotal + effectiveVatTotal;
  const effectiveGrandTotal =
    overrides.grandTotal?.overridden ? overrides.grandTotal.value : grandBase;

  return {
    subtotal: effectiveSubtotal,
    vatTotal: effectiveVatTotal,
    grandTotal: effectiveGrandTotal,
    computed,
  };
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export type InvoiceAction =
  | {
      type: 'SET_SCALAR';
      key: ScalarFieldKey;
      value: string | number;
      provenance?: FieldProvenance;
    }
  | { type: 'SET_ITEM_FIELD'; id: string; key: ItemFieldKey; value: string | number }
  | { type: 'ADD_ITEM'; id?: string }
  | { type: 'REMOVE_ITEM'; id: string }
  | {
      type: 'SET_DERIVED_OVERRIDE';
      key: DerivedFieldKey;
      value: number;
    }
  | { type: 'REVERT_DERIVED_OVERRIDE'; key: DerivedFieldKey }
  | { type: 'APPLY_SCAN'; parsed: ParsedAIResponse }
  | { type: 'RESET' };

// ---------------------------------------------------------------------------
// Reducer helpers
// ---------------------------------------------------------------------------

/** Recompute every line's `totalAmount` and tag it `derived` (unless overridden). */
function recomputeLineTotals(state: InvoiceStoreState): InvoiceStoreState {
  const items = state.data.items.map((item) => ({ ...item }));
  const itemProvenance: ItemProvenanceMap = { ...state.itemProvenance };

  for (const item of items) {
    const prov = itemProvenance[item.id] ?? {};
    // Only recompute if the user hasn't frozen this line's total.
    if (prov.totalAmount !== 'user') {
      item.totalAmount = round2(computeLineTotal(item));
      prov.totalAmount = 'derived';
    }
    itemProvenance[item.id] = prov;
  }

  return { ...state, data: { ...state.data, items }, itemProvenance };
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Build the provenance map for a freshly scanned object. */
function provenanceForScan(parsed: ParsedAIResponse): {
  scalar: ScalarProvenanceMap;
  items: ItemProvenanceMap;
} {
  const scalar: ScalarProvenanceMap = {};
  // Iterate the scalar fields explicitly — `Object.keys` would widen to include
  // 'items' which is not part of ScalarFieldKey.
  const scalarKeys: readonly ScalarFieldKey[] = [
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
  ];
  for (const key of scalarKeys) {
    const value = parsed.data[key];
    const hasValue =
      typeof value === 'string' ? value.trim() !== '' : Number(value) !== 0;
    if (!hasValue && REQUIRED_SCALAR_FIELDS.has(key)) {
      scalar[key] = 'missing';
    } else if (hasValue) {
      scalar[key] = 'ai';
    }
  }

  const items: ItemProvenanceMap = {};
  const aiProvenance: Partial<Record<ItemFieldKey, FieldProvenance>> = {
    description: 'ai',
    quantity: 'ai',
    unitPrice: 'ai',
    vatRate: 'ai',
    totalAmount: 'ai',
  };
  for (const item of parsed.data.items) {
    items[item.id] = { ...aiProvenance };
  }

  return { scalar, items };
}

// ---------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------

function reducer(state: InvoiceStoreState, action: InvoiceAction): InvoiceStoreState {
  switch (action.type) {
    case 'SET_SCALAR': {
      const value = action.value;
      const data = { ...state.data, [action.key]: value };
      const scalarProvenance = {
        ...state.scalarProvenance,
        [action.key]: action.provenance ?? 'user',
      };
      return { ...state, data, scalarProvenance };
    }

    case 'SET_ITEM_FIELD': {
      const items = state.data.items.map((item) =>
        item.id === action.id ? { ...item, [action.key]: action.value } : item,
      );
      const itemProvenance = {
        ...state.itemProvenance,
        [action.id]: {
          ...(state.itemProvenance[action.id] ?? {}),
          [action.key]: 'user',
        },
      };
      let next: InvoiceStoreState = {
        ...state,
        data: { ...state.data, items },
        itemProvenance,
      };
      // Editing qty/unitPrice/vatRate invalidates the line's derived total.
      if (
        action.key === 'quantity' ||
        action.key === 'unitPrice' ||
        action.key === 'vatRate'
      ) {
        next = recomputeLineTotals(next);
      }
      return next;
    }

    case 'ADD_ITEM': {
      const newItem: InvoiceItem = {
        id: action.id ?? crypto.randomUUID(),
        description: '',
        quantity: 1,
        unitPrice: 0,
        vatRate: 19,
        totalAmount: 0,
      };
      const items = [...state.data.items, newItem];
      const newItemProvenance: Partial<Record<ItemFieldKey, FieldProvenance>> = {
        description: 'none',
        quantity: 'none',
        unitPrice: 'none',
        vatRate: 'none',
        totalAmount: 'derived',
      };
      const itemProvenance: ItemProvenanceMap = {
        ...state.itemProvenance,
        [newItem.id]: newItemProvenance,
      };
      return { ...state, data: { ...state.data, items }, itemProvenance };
    }

    case 'REMOVE_ITEM': {
      const items = state.data.items.filter((item) => item.id !== action.id);
      const itemProvenance = { ...state.itemProvenance };
      delete itemProvenance[action.id];
      return { ...state, data: { ...state.data, items }, itemProvenance };
    }

    case 'SET_DERIVED_OVERRIDE': {
      // Sever the recalc link for this field; downstream reads effective value.
      const derivedOverrides = {
        ...state.derivedOverrides,
        [action.key]: { overridden: true, value: round2(action.value) },
      };
      return { ...state, derivedOverrides };
    }

    case 'REVERT_DERIVED_OVERRIDE': {
      const derivedOverrides = { ...state.derivedOverrides };
      delete derivedOverrides[action.key];
      return { ...state, derivedOverrides };
    }

    case 'APPLY_SCAN': {
      const { scalar, items } = provenanceForScan(action.parsed);
      const scanned = action.parsed.data;
      const data: InvoiceFormData = {
        ...state.data,
        ...scanned,
        items: scanned.items,
      };
      // Record which item ids just entered `ai` provenance, to drive the
      // influx flash (Phase 4, Task 1).
      const pulsedItemIds = new Set<string>(scanned.items.map((item) => item.id));
      let next: InvoiceStoreState = {
        ...state,
        data,
        scalarProvenance: scalar,
        itemProvenance: items,
        // Reset derived overrides — a fresh scan recomputes everything.
        derivedOverrides: {},
        lastScan: {
          repaired: action.parsed.repaired,
          layerBTrigger: action.parsed.layerBTrigger,
          recoveredItemCount: action.parsed.recoveredItemCount,
          warnings: action.parsed.warnings,
        },
        pulseGeneration: state.pulseGeneration + 1,
        pulsedItemIds,
      };
      next = recomputeLineTotals(next);
      return next;
    }

    case 'RESET':
      return createInitialState();

    default:
      return state;
  }
}

// ---------------------------------------------------------------------------
// Public hook
// ---------------------------------------------------------------------------

export interface UseInvoiceStore {
  state: InvoiceStoreState;
  /** Effective totals honoring the domino chain (Constraint #1). */
  totals: ReturnType<typeof computeEffectiveTotals>;
  /** Per-field derived provenance (derived unless overridden → user). */
  derivedProvenance: Partial<Record<DerivedFieldKey, FieldProvenance>>;
  dispatch: React.Dispatch<InvoiceAction>;
}

const InvoiceStoreContext = createContext<UseInvoiceStore | null>(null);

export function InvoiceStoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, createInitialState);

  const value = useMemo<UseInvoiceStore>(() => {
    const totals = computeEffectiveTotals(state.data.items, state.derivedOverrides);
    const derivedProvenance: Partial<Record<DerivedFieldKey, FieldProvenance>> = {
      subtotal: state.derivedOverrides.subtotal?.overridden ? 'user' : 'derived',
      vatTotal: state.derivedOverrides.vatTotal?.overridden ? 'user' : 'derived',
      grandTotal: state.derivedOverrides.grandTotal?.overridden ? 'user' : 'derived',
    };
    return { state, totals, derivedProvenance, dispatch };
  }, [state]);

  return <InvoiceStoreContext.Provider value={value}>{children}</InvoiceStoreContext.Provider>;
}

export function useInvoiceStore(): UseInvoiceStore {
  const ctx = useContext(InvoiceStoreContext);
  if (!ctx) {
    throw new Error('useInvoiceStore must be used within an InvoiceStoreProvider.');
  }
  return ctx;
}

// ---------------------------------------------------------------------------
// Re-exports for convenience
// ---------------------------------------------------------------------------

export { computeTotalsFromItems, computeLineTotal };
export { DERIVED_FIELDS, REQUIRED_SCALAR_FIELDS };
