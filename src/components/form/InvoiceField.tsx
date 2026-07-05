/**
 * Invoice field primitive (ARCHITECTURE.md §9.5, §9.6 + Phase 4 Task 1).
 *
 * Label + input + optional provenance badge. Provenance drives the visual:
 *   - `derived` → chalk text + lime underline (the field is editable; an
 *     override severs its recalc link).
 *   - `missing` → signal-red left border to flag an unverified required value.
 *   - `ai`/`user`/`none` → neutral.
 *
 * Numeric inputs render in IBM Plex Mono with tabular figures.
 *
 * AI-influx flash (Phase 4 Task 1): pass `pulseGeneration > 0` together with
 * `provenance === 'ai'` to trigger a 300ms lime flash when a scan populates
 * the field.
 */

import { useInfluxFlash } from '@/hooks/useInfluxFlash';
import type { FieldProvenance } from '@/types/invoice.types';
import { ProvenanceBadge } from './ProvenanceBadge';

interface InvoiceFieldProps {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  provenance?: FieldProvenance;
  required?: boolean;
  numeric?: boolean;
  placeholder?: string;
  /** Optional trailing affordance (e.g. a "↺ revert" button for overridden totals). */
  trailing?: React.ReactNode;
  span?: 'full' | 'half';
  /**
   * Store pulse counter; increments on every APPLY_SCAN. When > 0 and
   * provenance is `ai`, the field flashes.
   */
  pulseGeneration?: number;
}

export function InvoiceField({
  label,
  value,
  onChange,
  provenance = 'none',
  required = false,
  numeric = false,
  placeholder,
  trailing,
  span = 'half',
  pulseGeneration = 0,
}: InvoiceFieldProps) {
  const isDerived = provenance === 'derived';
  const isMissing = provenance === 'missing';
  const isAi = provenance === 'ai';

  // Flash only fires for fields that just received AI data.
  const flashing = useInfluxFlash(pulseGeneration, isAi);

  const baseInput =
    'w-full border bg-raised px-3 py-2 text-[13px] text-chalk placeholder:text-chalk-muted outline-none transition-[border-color,background-color] duration-150 ease-out';
  const borderClass = isMissing
    ? 'border-signal border-l-2'
    : 'border-border focus:border-lime';
  const underlineClass = isDerived ? 'underline decoration-lime decoration-1 underline-offset-2' : '';
  const numericClass = numeric ? 'font-mono tabular-nums tracking-tight' : 'font-sans';
  const spanClass = span === 'full' ? 'col-span-2' : '';
  const flashClass = flashing ? 'flash-influx' : '';

  return (
    <div className={`flex flex-col gap-1 ${spanClass}`}>
      <div className="flex items-center justify-between">
        <label className="font-mono text-[10px] uppercase tracking-[0.18em] text-chalk-muted">
          {label}
          {required && <span className="text-signal">*</span>}
        </label>
        <div className="flex items-center gap-2">
          {trailing}
          <ProvenanceBadge state={provenance} />
        </div>
      </div>
      <input
        type={numeric ? 'number' : 'text'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`${baseInput} ${borderClass} ${underlineClass} ${numericClass} ${flashClass}`}
        step={numeric ? 'any' : undefined}
      />
    </div>
  );
}
