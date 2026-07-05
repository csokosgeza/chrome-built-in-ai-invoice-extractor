/**
 * Invoice Meta section group (ARCHITECTURE.md §8.1 — Invoice Meta fields).
 *
 * Number, dates, currency, and the gross-total field (which is a derived
 * candidate: by default it mirrors `grandTotal`, but the user may override it
 * to match a printed total — see TotalsBar for the derived display).
 */

import { useInvoiceStore } from '@/hooks/useInvoiceStore';
import { InvoiceField } from './InvoiceField';
import { Section } from './Section';

export function InvoiceMetaSection() {
  const { state, dispatch } = useInvoiceStore();
  const { data, scalarProvenance, pulseGeneration } = state;

  return (
    <Section title="I·N·V·O·I·C·E   M·E·T·A">
      <InvoiceField
        label="Number"
        value={data.invoiceNumber}
        onChange={(v) => dispatch({ type: 'SET_SCALAR', key: 'invoiceNumber', value: v })}
        provenance={scalarProvenance.invoiceNumber ?? (data.invoiceNumber ? 'user' : 'missing')}
        required
        pulseGeneration={pulseGeneration}
      />
      <InvoiceField
        label="Currency"
        value={data.currency}
        onChange={(v) => dispatch({ type: 'SET_SCALAR', key: 'currency', value: v })}
        provenance={scalarProvenance.currency}
        pulseGeneration={pulseGeneration}
      />
      <InvoiceField
        label="Issue Date"
        value={data.issueDate}
        onChange={(v) => dispatch({ type: 'SET_SCALAR', key: 'issueDate', value: v })}
        provenance={scalarProvenance.issueDate ?? (data.issueDate ? 'user' : 'missing')}
        required
        pulseGeneration={pulseGeneration}
      />
      <InvoiceField
        label="Due Date"
        value={data.dueDate}
        onChange={(v) => dispatch({ type: 'SET_SCALAR', key: 'dueDate', value: v })}
        provenance={scalarProvenance.dueDate}
        pulseGeneration={pulseGeneration}
      />
    </Section>
  );
}
