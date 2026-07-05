/**
 * Line-items grid (ARCHITECTURE.md §10 right pane, §8.2.1).
 *
 * Wide-spaced, monospace-numeric table. Editing quantity/unitPrice/vatRate
 * triggers the store to recompute the line's `totalAmount` (→ derived). The
 * total cell is editable too; an edit severs its recalc link (derived → user).
 */

import { useCallback, useEffect, useRef } from 'react';
import { useInvoiceStore } from '@/hooks/useInvoiceStore';
import { useInfluxFlash } from '@/hooks/useInfluxFlash';
import type { InvoiceItem } from '@/types/invoice.types';
import { Section } from './Section';

const COLUMNS = [
  { key: 'description', label: 'DESCRIPTION', width: 'flex-1', numeric: false },
  { key: 'quantity', label: 'QTY', width: 'w-16', numeric: true },
  { key: 'unitPrice', label: 'PRICE', width: 'w-24', numeric: true },
  { key: 'vatRate', label: 'VAT%', width: 'w-16', numeric: true },
  { key: 'totalAmount', label: 'TOTAL', width: 'w-28', numeric: true },
] as const;

function LineItemRow({
  item,
  focusOnMount,
}: {
  item: InvoiceItem;
  focusOnMount: boolean;
}) {
  const { state, dispatch } = useInvoiceStore();
  const prov = state.itemProvenance[item.id] ?? {};
  // Flash the whole row when it just arrived from a scan.
  const flashing = useInfluxFlash(
    state.pulseGeneration,
    state.pulsedItemIds.has(item.id),
  );

  // Auto-focus the description input of a freshly added row (Phase 4 Task 4).
  const descriptionRef = useCallback(
    (el: HTMLInputElement | null) => {
      if (el && focusOnMount) el.focus();
    },
    [focusOnMount],
  );

  return (
    <div
      className={`flex items-stretch border-b border-border ${flashing ? 'flash-influx' : ''}`}
    >
      {COLUMNS.map((col) => {
        const value = item[col.key];
        const fieldProv = prov[col.key];
        const isTotal = col.key === 'totalAmount';
        const isDerived = isTotal && fieldProv === 'derived';
        const isMissing = fieldProv === 'missing';

        return (
          <div
            key={col.key}
            className={`${col.width} border-r border-border px-2 py-1.5`}
          >
            <input
              ref={col.key === 'description' ? descriptionRef : undefined}
              type={col.numeric ? 'number' : 'text'}
              value={value}
              onChange={(e) =>
                dispatch({
                  type: 'SET_ITEM_FIELD',
                  id: item.id,
                  key: col.key,
                  value: e.target.value,
                })
              }
              step={col.numeric ? 'any' : undefined}
              placeholder={col.key === 'description' ? '—' : undefined}
              className={`w-full bg-transparent font-mono text-[12px] tabular-nums text-chalk outline-none placeholder:text-chalk-muted transition-colors duration-150 ease-out ${
                isDerived ? 'underline decoration-lime decoration-1 underline-offset-2' : ''
              } ${isMissing ? 'text-signal' : ''}`}
            />
          </div>
        );
      })}
      <div className="w-8 border-r border-border px-1 py-1.5">
        <button
          type="button"
          onClick={() => dispatch({ type: 'REMOVE_ITEM', id: item.id })}
          aria-label="Remove line item"
          className="font-mono text-[12px] text-chalk-muted transition-colors duration-150 ease-out hover:text-signal"
        >
          ×
        </button>
      </div>
    </div>
  );
}

export function LineItemsGrid() {
  const { state, dispatch } = useInvoiceStore();
  const items = state.data.items;

  // Track the most recently added item id so its row can auto-focus on mount
  // (Phase 4 Task 4). Cleared after consumption so re-renders don't re-focus.
  const lastAddedIdRef = useRef<string | null>(null);
  useEffect(() => {
    // Clear on the next tick after a render consumed the focus signal.
    if (lastAddedIdRef.current) {
      const id = window.setTimeout(() => {
        lastAddedIdRef.current = null;
      }, 0);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [items]);

  const handleAdd = useCallback(() => {
    // Pre-generate the id so we can flag the matching row for auto-focus.
    const id = crypto.randomUUID();
    lastAddedIdRef.current = id;
    dispatch({ type: 'ADD_ITEM', id });
  }, [dispatch]);

  return (
    <Section title="L·I·N·E   I·T·E·M·S" columns={1}>
      <div className="border border-border-strong">
        {/* Header row */}
        <div className="flex items-stretch border-b border-border-strong bg-surface">
          {COLUMNS.map((col) => (
            <div
              key={col.key}
              className={`${col.width} border-r border-border-strong px-2 py-1.5 font-mono text-[9px] uppercase tracking-[0.2em] text-chalk-muted`}
            >
              {col.label}
            </div>
          ))}
          <div className="w-8 border-r border-border-strong" />
        </div>

        {/* Body */}
        {items.length === 0 ? (
          <div className="px-3 py-6 text-center font-mono text-[11px] uppercase tracking-[0.2em] text-chalk-muted">
            No line items
          </div>
        ) : (
          items.map((item) => {
            // Focus the row whose id matches the one we just added.
            const isLastAdded = lastAddedIdRef.current === item.id;
            return (
              <LineItemRow
                key={item.id}
                item={item}
                focusOnMount={isLastAdded}
              />
            );
          })
        )}

        {/* Add row */}
        <button
          type="button"
          onClick={handleAdd}
          className="w-full border-t border-border px-3 py-2 text-left font-mono text-[10px] uppercase tracking-[0.2em] text-chalk-dim transition-colors duration-150 ease-out hover:bg-raised hover:text-lime"
        >
          + Add line item
        </button>
      </div>
    </Section>
  );
}
