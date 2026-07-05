/**
 * Application shell (ARCHITECTURE.md §10).
 *
 * Rigid, fixed-height, full-screen structure. Status rail on top; below it a
 * two-pane grid: left = document viewer, right = data control desk. Sharp
 * borders, no soft shadows, no rounded corners.
 */

import type { ReactNode } from 'react';
import type { AIStatus, OCRStatus } from '@/types/invoice.types';
import { StatusRail } from './StatusRail';

interface AppShellProps {
  aiStatus: AIStatus;
  ocrStatus: OCRStatus;
  downloadProgress: number;
  leftPane: ReactNode;
  rightPane: ReactNode;
}

export function AppShell({
  aiStatus,
  ocrStatus,
  downloadProgress,
  leftPane,
  rightPane,
}: AppShellProps) {
  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-obsidian text-chalk">
      <StatusRail
        aiStatus={aiStatus}
        ocrStatus={ocrStatus}
        downloadProgress={downloadProgress}
      />
      <main className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(320px,40%)_1fr]">
        <section className="min-h-0 overflow-hidden border-r border-border-strong">
          {leftPane}
        </section>
        <section className="min-h-0 overflow-hidden">{rightPane}</section>
      </main>
    </div>
  );
}
