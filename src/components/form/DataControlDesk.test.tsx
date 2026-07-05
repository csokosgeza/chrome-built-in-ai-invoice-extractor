/**
 * Component tests for the EXPORT TO CLIPBOARD affordance (Phase 5 feature).
 *
 * Verifies:
 *   - The brutalist full-width button renders at the bottom of the desk.
 *   - Clicking it stringifies the EFFECTIVE form data (scalars + items minus
 *     React-key ids + the three domino totals) to the clipboard.
 *   - The button shows the "[ ✓ COPIED TO CLIPBOARD ]" success state.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, fireEvent, screen, act } from '@testing-library/react';
import { InvoiceStoreProvider, useInvoiceStore } from '@/hooks/useInvoiceStore';
import { DataControlDesk } from './DataControlDesk';
import { parseAIResponse } from '@/utils/parseAIResponse';
import { FIXTURES } from '@/test/chromeAIMock';
import type { UseInvoiceStore } from '@/hooks/useInvoiceStore';

function desk() {
  return screen.getByText(/\[ 💾 EXPORT TO CLIPBOARD \]/).closest('button')!;
}

/**
 * Imperative handle so the test can dispatch a scan AFTER initial render inside
 * an explicit act() block — avoids the "state update not wrapped in act" warning
 * that an in-render dispatch would trigger.
 */
let storeHandle: UseInvoiceStore | null = null;
function ScanProbe() {
  storeHandle = useInvoiceStore();
  return null;
}

function renderDesk() {
  const utils = render(
    <InvoiceStoreProvider>
      <ScanProbe />
      <DataControlDesk />
    </InvoiceStoreProvider>,
  );
  return utils;
}

/** Apply a scan synchronously inside act(), so the desk has data to export. */
function applyScan() {
  const parsed = parseAIResponse(FIXTURES.cleanInvoice);
  act(() => {
    storeHandle!.dispatch({ type: 'APPLY_SCAN', parsed });
  });
}

describe('DataControlDesk — EXPORT TO CLIPBOARD (Phase 5 feature)', () => {
  beforeEach(() => {
    storeHandle = null;
    // Reset the in-memory clipboard store between tests.
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText('');
    }
  });

  it('renders the brutalist export button', () => {
    renderDesk();
    const btn = desk();
    expect(btn).toBeInTheDocument();
    // full-width: the button is the only flex child taking w-full
    expect(btn.className).toContain('w-full');
    expect(btn.className).toContain('border-2');
  });

  it('stringifies the effective form data to the clipboard', async () => {
    renderDesk();
    applyScan();

    const btn = desk();
    await act(async () => {
      fireEvent.click(btn);
    });

    const text = await navigator.clipboard.readText();
    const parsed = JSON.parse(text);

    // Scalars round-trip from the scan.
    expect(parsed.senderCompany).toBe('Acme GmbH');
    expect(parsed.invoiceNumber).toBe('INV-1');
    expect(parsed.currency).toBe('EUR');
    // Items are exported WITHOUT the React-key `id`.
    expect(parsed.items).toHaveLength(2);
    for (const item of parsed.items) {
      expect(item).not.toHaveProperty('id');
      expect(item).toHaveProperty('description');
      expect(item).toHaveProperty('totalAmount');
    }
    // Effective domino totals are layered in.
    expect(parsed).toHaveProperty('subtotal');
    expect(parsed).toHaveProperty('vatTotal');
    expect(parsed).toHaveProperty('grandTotal');
    expect(parsed.grandTotal).toBeCloseTo(parsed.subtotal + parsed.vatTotal, 5);
  });

  it('flips to the COPIED success state and reverts after the timer', async () => {
    vi.useFakeTimers();
    try {
      renderDesk();
      applyScan();

      const btn = desk();
      await act(async () => {
        fireEvent.click(btn);
      });
      expect(btn.textContent).toContain('COPIED TO CLIPBOARD');

      await act(async () => {
        vi.advanceTimersByTime(1500);
      });
      expect(btn.textContent).toContain('EXPORT TO CLIPBOARD');
    } finally {
      vi.useRealTimers();
    }
  });
});
