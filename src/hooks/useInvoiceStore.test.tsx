/**
 * Tests for the central invoice store (ARCHITECTURE.md §11.2 + §8.2.1).
 *
 * Focuses on the calculated dependency chain (Constraint #1 domino effect):
 *   - Effective value = override ?? computed.
 *   - Overriding subtotal flows through to grand total.
 *   - Editing qty/unitPrice/vatRate recomputes the line total (derived).
 *   - APPLY_SCAN resets overrides and recomputes every line.
 *
 * Plus the provenance taxonomy transitions and the provenanceForScan logic.
 */

import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import {
  InvoiceStoreProvider,
  useInvoiceStore,
  computeEffectiveTotals,
  computeTotalsFromItems,
  computeLineTotal,
} from './useInvoiceStore';
import type { InvoiceItem } from '@/types/invoice.types';
import { parseAIResponse } from '@/utils/parseAIResponse';
import { FIXTURES } from '@/test/chromeAIMock';

function wrapper({ children }: { children: React.ReactNode }) {
  return <InvoiceStoreProvider>{children}</InvoiceStoreProvider>;
}

function renderStore() {
  return renderHook(() => useInvoiceStore(), { wrapper });
}

const item = (overrides: Partial<InvoiceItem> = {}): InvoiceItem => ({
  id: `id-${Math.random().toString(36).slice(2)}`,
  description: 'Item',
  quantity: 1,
  unitPrice: 100,
  vatRate: 19,
  totalAmount: 0,
  ...overrides,
});

describe('computeLineTotal', () => {
  it('applies qty × price × (1 + vat/100)', () => {
    expect(computeLineTotal(item({ quantity: 2, unitPrice: 50, vatRate: 19 }))).toBeCloseTo(
      119,
      5,
    );
    expect(computeLineTotal(item({ quantity: 1, unitPrice: 100, vatRate: 0 }))).toBe(100);
  });

  it('coerces string numerics the same way the store does', () => {
    expect(
      computeLineTotal(item({ quantity: '3', unitPrice: '10.50', vatRate: '19' })),
    ).toBeCloseTo(37.485, 5);
  });
});

describe('computeTotalsFromItems', () => {
  it('rolls up subtotal, vatTotal, grandTotal across items', () => {
    const items = [
      item({ quantity: 2, unitPrice: 50, vatRate: 19 }), // net 100, vat 19
      item({ quantity: 1, unitPrice: 200, vatRate: 0 }), // net 200, vat 0
    ];
    const totals = computeTotalsFromItems(items);
    expect(totals.subtotal).toBe(300);
    expect(totals.vatTotal).toBe(19);
    expect(totals.grandTotal).toBe(319);
  });
});

describe('computeEffectiveTotals — domino chain (Constraint #1)', () => {
  const items = [item({ quantity: 2, unitPrice: 50, vatRate: 19 })]; // subtotal 100, vat 19

  it('returns computed values when no overrides are set', () => {
    const t = computeEffectiveTotals(items, {});
    expect(t.subtotal).toBe(100);
    expect(t.vatTotal).toBe(19);
    expect(t.grandTotal).toBe(119);
    expect(t.computed.subtotal).toBe(100);
  });

  it('subtotal override changes subtotal but NOT grandTotal directly... unless it reads effective', () => {
    // Overriding subtotal to 150: effective subtotal = 150.
    // grandTotal reads effective(subtotal) + effective(vatTotal) = 150 + 19 = 169.
    const t = computeEffectiveTotals(items, {
      subtotal: { overridden: true, value: 150 },
    });
    expect(t.subtotal).toBe(150);
    expect(t.vatTotal).toBe(19); // not overridden → computed
    expect(t.grandTotal).toBe(169); // domino effect from subtotal override
  });

  it('grandTotal override takes precedence over the domino sum', () => {
    const t = computeEffectiveTotals(items, {
      grandTotal: { overridden: true, value: 999 },
    });
    expect(t.grandTotal).toBe(999);
    expect(t.subtotal).toBe(100); // still computed
  });

  it('chained subtotal + vatTotal overrides both flow into grandTotal', () => {
    const t = computeEffectiveTotals(items, {
      subtotal: { overridden: true, value: 200 },
      vatTotal: { overridden: true, value: 50 },
    });
    expect(t.grandTotal).toBe(250);
  });
});

describe('useInvoiceStore reducer', () => {
  it('starts empty with derived totals of zero', () => {
    const { result } = renderStore();
    expect(result.current.state.data.items).toEqual([]);
    expect(result.current.totals.grandTotal).toBe(0);
    expect(result.current.derivedProvenance.grandTotal).toBe('derived');
  });

  it('APPLY_SCAN populates scalars + items, tags everything ai, recomputes lines', () => {
    const { result } = renderStore();
    const parsed = parseAIResponse(FIXTURES.cleanInvoice);

    act(() => {
      result.current.dispatch({ type: 'APPLY_SCAN', parsed });
    });

    expect(result.current.state.data.senderCompany).toBe('Acme GmbH');
    expect(result.current.state.data.items).toHaveLength(2);
    expect(result.current.state.scalarProvenance.senderCompany).toBe('ai');
    expect(result.current.state.itemProvenance[result.current.state.data.items[0].id].description).toBe(
      'ai',
    );
    // Line totals were recomputed by the reducer (derived), even though the
    // model returned 1190 / 1.19. qty×price×(1+vat/100) = 40×25×1.19 = 1190.
    expect(result.current.state.data.items[0].totalAmount).toBe(1190);
    expect(result.current.state.lastScan?.repaired).toBe(false);
  });

  it('SET_ITEM_FIELD on unitPrice recomputes the line total and flips prov to user', () => {
    const { result } = renderStore();
    const parsed = parseAIResponse(FIXTURES.cleanInvoice);
    act(() => result.current.dispatch({ type: 'APPLY_SCAN', parsed }));

    const targetId = result.current.state.data.items[0].id;
    act(() => {
      result.current.dispatch({
        type: 'SET_ITEM_FIELD',
        id: targetId,
        key: 'unitPrice',
        value: 30,
      });
    });

    const line = result.current.state.data.items.find((i) => i.id === targetId)!;
    // 40 × 30 × 1.19 = 1428
    expect(line.totalAmount).toBe(1428);
    expect(result.current.state.itemProvenance[targetId].unitPrice).toBe('user');
    expect(result.current.state.itemProvenance[targetId].totalAmount).toBe('derived');
  });

  it('SET_DERIVED_OVERRIDE severs the recalc link and flips derived prov to user', () => {
    const { result } = renderStore();
    const parsed = parseAIResponse(FIXTURES.cleanInvoice);
    act(() => result.current.dispatch({ type: 'APPLY_SCAN', parsed }));

    act(() => {
      result.current.dispatch({ type: 'SET_DERIVED_OVERRIDE', key: 'subtotal', value: 500 });
    });

    expect(result.current.totals.subtotal).toBe(500);
    expect(result.current.derivedProvenance.subtotal).toBe('user');
    // Domino: grandTotal reads effective subtotal + effective vat.
    expect(result.current.totals.grandTotal).toBe(500 + result.current.totals.vatTotal);
  });

  it('REVERT_DERIVED_OVERRIDE restores the derived link', () => {
    const { result } = renderStore();
    const parsed = parseAIResponse(FIXTURES.cleanInvoice);
    act(() => result.current.dispatch({ type: 'APPLY_SCAN', parsed }));
    const computedSubtotal = result.current.totals.subtotal;

    act(() => result.current.dispatch({ type: 'SET_DERIVED_OVERRIDE', key: 'subtotal', value: 1 }));
    expect(result.current.totals.subtotal).toBe(1);

    act(() => result.current.dispatch({ type: 'REVERT_DERIVED_OVERRIDE', key: 'subtotal' }));
    expect(result.current.totals.subtotal).toBe(computedSubtotal);
    expect(result.current.derivedProvenance.subtotal).toBe('derived');
  });

  it('APPLY_SCAN resets all derived overrides', () => {
    const { result } = renderStore();
    const parsed = parseAIResponse(FIXTURES.cleanInvoice);
    act(() => result.current.dispatch({ type: 'APPLY_SCAN', parsed }));
    act(() => result.current.dispatch({ type: 'SET_DERIVED_OVERRIDE', key: 'grandTotal', value: 1 }));

    act(() => result.current.dispatch({ type: 'APPLY_SCAN', parsed }));
    expect(result.current.state.derivedOverrides.grandTotal).toBeUndefined();
    expect(result.current.derivedProvenance.grandTotal).toBe('derived');
  });

  it('ADD_ITEM / REMOVE_ITEM maintain the items array + provenance map', () => {
    const { result } = renderStore();

    act(() => result.current.dispatch({ type: 'ADD_ITEM', id: 'fixed-id' }));
    expect(result.current.state.data.items).toHaveLength(1);
    expect(result.current.state.data.items[0].id).toBe('fixed-id');
    expect(result.current.state.itemProvenance['fixed-id'].totalAmount).toBe('derived');

    act(() => result.current.dispatch({ type: 'REMOVE_ITEM', id: 'fixed-id' }));
    expect(result.current.state.data.items).toHaveLength(0);
    expect(result.current.state.itemProvenance['fixed-id']).toBeUndefined();
  });

  it('RESET returns to the empty initial state', () => {
    const { result } = renderStore();
    const parsed = parseAIResponse(FIXTURES.cleanInvoice);
    act(() => result.current.dispatch({ type: 'APPLY_SCAN', parsed }));

    act(() => result.current.dispatch({ type: 'RESET' }));
    expect(result.current.state.data.items).toEqual([]);
    expect(result.current.state.lastScan).toBeNull();
    expect(result.current.totals.grandTotal).toBe(0);
  });
});
