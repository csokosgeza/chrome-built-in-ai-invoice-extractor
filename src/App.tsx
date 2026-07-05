/**
 * Obsidian Ledger — application root (Phase 3).
 *
 * Wires the two orchestrator hooks to the bespoke UI workspace:
 *   - useChromeAI drives the OCR pipeline + model state.
 *   - useInvoiceStore holds the form data + provenance + derived totals.
 *
 * A successful scan flows: image drop → preprocess → inference → parse →
 * APPLY_SCAN (which seeds the form, sets provenance, and recomputes derived
 * totals via the domino chain).
 *
 * When the Prompt API is unavailable or the context insecure, the bespoke
 * RequirementsScreen replaces the workspace.
 */

import { useCallback } from 'react';
import { AppShell } from '@/components/layout/AppShell';
import { RequirementsScreen } from '@/components/layout/RequirementsScreen';
import { DocumentViewer } from '@/components/document/DocumentViewer';
import { DataControlDesk } from '@/components/form/DataControlDesk';
import { useChromeAI } from '@/hooks/useChromeAI';
import {
  InvoiceStoreProvider,
  useInvoiceStore,
} from '@/hooks/useInvoiceStore';

function Workspace() {
  const { dispatch } = useInvoiceStore();

  const onResult = useCallback(
    (parsed: import('@/types/invoice.types').ParsedAIResponse) => {
      dispatch({ type: 'APPLY_SCAN', parsed });
    },
    [dispatch],
  );

  const ai = useChromeAI({ onResult });

  // Requirements gate — show the bespoke screen when the API is missing or
  // the context is insecure.
  if (ai.aiStatus === 'unavailable' || ai.error?.code === 'NOT_SECURE_CONTEXT') {
    const reason =
      ai.error?.code === 'NOT_SECURE_CONTEXT'
        ? 'insecure'
        : ai.error
          ? 'error'
          : 'unavailable';
    return (
      <RequirementsScreen
        reason={reason}
        message={ai.error?.message}
      />
    );
  }

  // Derive the preprocessed image (if any) from the queued or in-flight payload.
  const preprocessed = ai.queued?.preprocessed ?? null;
  const fileName = ai.queued?.fileName ?? null;

  return (
    <AppShell
      aiStatus={ai.aiStatus}
      ocrStatus={ai.ocrStatus}
      downloadProgress={ai.downloadProgress}
      leftPane={
        <DocumentViewer
          imageUrl={ai.currentImageUrl}
          fileName={fileName}
          preprocessed={preprocessed}
          aiStatus={ai.aiStatus}
          ocrStatus={ai.ocrStatus}
          onFile={ai.scanFile}
          onCancel={ai.cancel}
        />
      }
      rightPane={<DataControlDesk />}
    />
  );
}

export default function App() {
  return (
    <InvoiceStoreProvider>
      <Workspace />
    </InvoiceStoreProvider>
  );
}
