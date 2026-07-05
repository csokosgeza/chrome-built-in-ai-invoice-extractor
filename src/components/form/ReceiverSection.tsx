/**
 * Receiver section group (ARCHITECTURE.md §8.1 — Receiver fields).
 */

import { useInvoiceStore } from '@/hooks/useInvoiceStore';
import { InvoiceField } from './InvoiceField';
import { Section } from './Section';

export function ReceiverSection() {
  const { state, dispatch } = useInvoiceStore();
  const { data, scalarProvenance, pulseGeneration } = state;

  return (
    <Section title="R·E·C·E·I·V·E·R">
      <InvoiceField
        label="Company"
        value={data.receiverCompany}
        onChange={(v) => dispatch({ type: 'SET_SCALAR', key: 'receiverCompany', value: v })}
        provenance={scalarProvenance.receiverCompany ?? (data.receiverCompany ? 'user' : 'missing')}
        required
        span="full"
        pulseGeneration={pulseGeneration}
      />
      <InvoiceField
        label="Address"
        value={data.receiverAddress}
        onChange={(v) => dispatch({ type: 'SET_SCALAR', key: 'receiverAddress', value: v })}
        provenance={scalarProvenance.receiverAddress ?? (data.receiverAddress ? 'user' : 'missing')}
        required
        span="full"
        pulseGeneration={pulseGeneration}
      />
      <InvoiceField
        label="VAT ID"
        value={data.receiverVat}
        onChange={(v) => dispatch({ type: 'SET_SCALAR', key: 'receiverVat', value: v })}
        provenance={scalarProvenance.receiverVat}
        span="full"
        pulseGeneration={pulseGeneration}
      />
    </Section>
  );
}
