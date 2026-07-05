/**
 * Provenance badges (ARCHITECTURE.md §9.6).
 *
 * Tiny mono micro-tags next to fields, encoding the 5-state taxonomy:
 *   ai      → "● AI·INFERRED"   (lime dot + lime text)
 *   derived → "≡ CALC"          (lime text, paired with a lime underline on the field)
 *   missing → "○ UNVERIFIED"    (signal-red text)
 *   user    → no badge           (clean chalk)
 *   none    → no badge
 */

import type { FieldProvenance } from '@/types/invoice.types';

interface ProvenanceBadgeProps {
  state: FieldProvenance;
}

export function ProvenanceBadge({ state }: ProvenanceBadgeProps) {
  if (state === 'user' || state === 'none') return null;

  const map = {
    ai: { text: '● AI·INFERRED', className: 'text-lime' },
    derived: { text: '≡ CALC', className: 'text-lime' },
    missing: { text: '○ UNVERIFIED', className: 'text-signal' },
  } as const;

  const entry = map[state];
  return (
    <span
      className={`font-mono text-[9px] uppercase tracking-[0.18em] ${entry.className}`}
    >
      {entry.text}
    </span>
  );
}
