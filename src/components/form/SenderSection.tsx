/**
 * Sender section group (ARCHITECTURE.md §8.1 — Sender fields).
 * Reads provenance + data from the store; dispatches SET_SCALAR on edit.
 */

import { useInvoiceStore } from '@/hooks/useInvoiceStore';
import { InvoiceField } from './InvoiceField';
import { Section } from './Section';

export function SenderSection() {
  const { state, dispatch } = useInvoiceStore();
  const { data, scalarProvenance, pulseGeneration } = state;

  return (
    <Section title="S·E·N·D·E·R">
      <InvoiceField
        label="Company"
        value={data.senderCompany}
        onChange={(v) => dispatch({ type: 'SET_SCALAR', key: 'senderCompany', value: v })}
        provenance={scalarProvenance.senderCompany ?? (data.senderCompany ? 'user' : 'missing')}
        required
        span="full"
        pulseGeneration={pulseGeneration}
      />
      <InvoiceField
        label="VAT ID"
        value={data.senderVat}
        onChange={(v) => dispatch({ type: 'SET_SCALAR', key: 'senderVat', value: v })}
        provenance={scalarProvenance.senderVat}
        pulseGeneration={pulseGeneration}
      />
      <InvoiceField
        label="BIC / SWIFT"
        value={data.bic}
        onChange={(v) => dispatch({ type: 'SET_SCALAR', key: 'bic', value: v })}
        provenance={scalarProvenance.bic}
        pulseGeneration={pulseGeneration}
      />
      <InvoiceField
        label="IBAN"
        value={data.iban}
        onChange={(v) => dispatch({ type: 'SET_SCALAR', key: 'iban', value: v })}
        provenance={scalarProvenance.iban}
        span="full"
        pulseGeneration={pulseGeneration}
      />
    </Section>
  );
}
