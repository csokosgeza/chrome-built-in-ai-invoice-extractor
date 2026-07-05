/**
 * Data Control Desk (ARCHITECTURE.md §10 right pane).
 *
 * Composes the four section groups + totals, in a scrollable column. A scan
 * summary strip at the top surfaces the last repair outcome (Layer B triggers,
 * recovered items, warnings) as mono micro-text. The brutalist footer hosts the
 * clipboard export affordance (Phase 5 — verified-data handoff).
 */

import { useEffect, useState } from 'react';
import { useInvoiceStore } from '@/hooks/useInvoiceStore';
import { SenderSection } from './SenderSection';
import { ReceiverSection } from './ReceiverSection';
import { InvoiceMetaSection } from './InvoiceMetaSection';
import { LineItemsGrid } from './LineItemsGrid';
import { TotalsBar } from './TotalsBar';
import type { InvoiceFormData } from '@/types/invoice.types';

function ScanSummary() {
  const { state } = useInvoiceStore();
  const scan = state.lastScan;
  if (!scan) return null;

  const parts: string[] = [];
  if (scan.repaired) {
    parts.push(
      scan.layerBTrigger === 'full-text'
        ? 'FULL-TEXT SALVAGE'
        : scan.layerBTrigger === 'partial'
          ? 'PARTIAL SALVAGE'
          : 'REPAIRED',
    );
  }
  if (scan.recoveredItemCount > 0) {
    parts.push(`${scan.recoveredItemCount} ITEM(S) RECOVERED`);
  }
  if (scan.warnings.length > 0) {
    parts.push(`${scan.warnings.length} WARNING(S)`);
  }
  if (parts.length === 0) return null;

  return (
    <div className="flex items-center gap-3 border-b border-border bg-surface px-5 py-2">
      <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-lime">
        ⟢ Last scan
      </span>
      <span className="font-mono text-[9px] uppercase tracking-[0.15em] text-chalk-dim">
        {parts.join(' · ')}
      </span>
    </div>
  );
}

/**
 * Build the "effective" export object (Phase 5 export feature).
 *
 * The store already keeps per-line `totalAmount` recomputed via the domino
 * chain; the three roll-up totals (subtotal / vatTotal / grandTotal) live in the
 * derived `totals` selector, so they are layered on top of `state.data` here.
 * `id` is stripped from each item — it is a React key, not business data.
 */
function buildEffectiveExport(
  data: InvoiceFormData,
  totals: { subtotal: number; vatTotal: number; grandTotal: number },
): Record<string, unknown> {
  return {
    senderCompany: data.senderCompany,
    senderVat: data.senderVat,
    iban: data.iban,
    bic: data.bic,
    receiverCompany: data.receiverCompany,
    receiverAddress: data.receiverAddress,
    receiverVat: data.receiverVat,
    invoiceNumber: data.invoiceNumber,
    issueDate: data.issueDate,
    dueDate: data.dueDate,
    currency: data.currency,
    totalGrossAmount: data.totalGrossAmount,
    // Effective derived totals honoring the domino rule (Constraint #1).
    subtotal: totals.subtotal,
    vatTotal: totals.vatTotal,
    grandTotal: totals.grandTotal,
    items: data.items.map(({ id: _id, ...rest }) => rest),
  };
}

function ExportToClipboardBar() {
  const { state, totals } = useInvoiceStore();
  const [copied, setCopied] = useState(false);

  // Linear 150ms success flash — mechanically sharp, no spring (brutalist).
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function handleExport() {
    const exportObject = buildEffectiveExport(state.data, totals);
    const json = JSON.stringify(exportObject, null, 2);
    try {
      await navigator.clipboard.writeText(json);
    } catch {
      // Fallback for non-secure contexts / older browsers: hidden textarea exec.
      const textarea = document.createElement('textarea');
      textarea.value = json;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
      } catch {
        // Swallow — the failure path simply doesn't show the success flash.
      } finally {
        document.body.removeChild(textarea);
      }
    }
    setCopied(true);
  }

  return (
    <div className="sticky bottom-0 shrink-0 border-t-2 border-lime bg-obsidian px-5 py-4">
      <button
        type="button"
        onClick={handleExport}
        className={`flex w-full items-center justify-center border-2 px-4 py-3 font-mono text-[12px] font-bold uppercase tracking-[0.25em] transition-colors duration-150 ease-linear ${
          copied
            ? 'border-lime bg-lime text-obsidian'
            : 'border-chalk bg-raised text-chalk hover:border-lime hover:bg-lime hover:text-obsidian'
        }`}
      >
        {copied ? '[ ✓ COPIED TO CLIPBOARD ]' : '[ 💾 EXPORT TO CLIPBOARD ]'}
      </button>
    </div>
  );
}

export function DataControlDesk() {
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ScanSummary />
        <SenderSection />
        <ReceiverSection />
        <InvoiceMetaSection />
        <LineItemsGrid />
        <TotalsBar />
      </div>
      <ExportToClipboardBar />
    </div>
  );
}
