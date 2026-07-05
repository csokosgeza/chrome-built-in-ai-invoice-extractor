/**
 * Totals bar (ARCHITECTURE.md §8.2.1 — derived totals + domino semantics).
 *
 * Subtotal, VAT total, Grand total — all `derived` by default. Each is editable;
 * an override severs its recalc link and feeds the domino chain (downstream
 * formulas read the effective value). The "↺" affordance reverts an override.
 */

import { useState } from 'react';
import { useInvoiceStore } from '@/hooks/useInvoiceStore';
import type { DerivedFieldKey } from '@/types/invoice.types';
import { Section } from './Section';
import { ProvenanceBadge } from './ProvenanceBadge';

function formatCurrency(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency || 'EUR',
    }).format(value);
  } catch {
    return value.toFixed(2);
  }
}

interface TotalRow {
  key: DerivedFieldKey;
  label: string;
  emphasized?: boolean;
}

const TOTALS: TotalRow[] = [
  { key: 'subtotal', label: 'Subtotal' },
  { key: 'vatTotal', label: 'VAT Total' },
  { key: 'grandTotal', label: 'Grand Total', emphasized: true },
];

export function TotalsBar() {
  const { state, totals, derivedProvenance, dispatch } = useInvoiceStore();
  const currency = state.data.currency || 'EUR';
  const [editingKey, setEditingKey] = useState<DerivedFieldKey | null>(null);
  const [draftValue, setDraftValue] = useState('');

  const overridden = (key: DerivedFieldKey) => !!state.derivedOverrides[key]?.overridden;

  function commitOverride(key: DerivedFieldKey) {
    const parsed = Number(draftValue);
    if (Number.isFinite(parsed)) {
      dispatch({ type: 'SET_DERIVED_OVERRIDE', key, value: parsed });
    }
    setEditingKey(null);
    setDraftValue('');
  }

  return (
    <Section title="T·O·T·A·L·S" columns={1}>
      <div className="border border-border-strong">
        {TOTALS.map((row) => {
          const value = totals[row.key];
          const isOverridden = overridden(row.key);
          const prov = derivedProvenance[row.key] ?? 'derived';
          const isEditing = editingKey === row.key;

          return (
            <div
              key={row.key}
              className={`flex items-center justify-between px-3 py-2 ${
                row.emphasized
                  ? 'border-t-2 border-lime bg-raised'
                  : 'border-b border-border'
              }`}
            >
              <div className="flex items-center gap-3">
                <span
                  className={`font-mono text-[10px] uppercase tracking-[0.2em] ${
                    row.emphasized ? 'text-chalk' : 'text-chalk-dim'
                  }`}
                >
                  {row.label}
                </span>
                <ProvenanceBadge state={prov} />
                {isOverridden && (
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'REVERT_DERIVED_OVERRIDE', key: row.key })}
                    // Crisp opacity reveal (Phase 4 Task 3) — linear 120ms, not soft.
                    className="reveal-quick font-mono text-[9px] uppercase tracking-[0.15em] text-chalk-muted transition-colors duration-150 ease-out hover:text-lime"
                  >
                    ↺ revert
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {isEditing ? (
                  <>
                    <input
                      type="number"
                      step="any"
                      autoFocus
                      value={draftValue}
                      onChange={(e) => setDraftValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitOverride(row.key);
                        if (e.key === 'Escape') {
                          setEditingKey(null);
                          setDraftValue('');
                        }
                      }}
                      className="w-32 border border-border bg-obsidian px-2 py-1 text-right font-mono text-[13px] text-chalk outline-none focus:border-lime"
                    />
                    <button
                      type="button"
                      onClick={() => commitOverride(row.key)}
                      className="font-mono text-[9px] uppercase tracking-[0.15em] text-lime hover:underline"
                    >
                      set
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingKey(row.key);
                      setDraftValue(String(value));
                    }}
                    className={`font-mono tabular-nums ${
                      row.emphasized ? 'text-base text-chalk' : 'text-[13px] text-chalk-dim'
                    } underline-offset-2 hover:underline ${isOverridden ? 'decoration-lime' : ''}`}
                  >
                    {formatCurrency(value, currency)}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </Section>
  );
}
