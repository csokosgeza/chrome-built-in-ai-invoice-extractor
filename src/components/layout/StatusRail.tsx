/**
 * Top status rail (ARCHITECTURE.md §10 + Phase 4 Task 2).
 *
 * Fraunces wordmark on the left; uppercase tracked-mono model/OCR status on the
 * right. Lime dots indicate live/active states; everything else is chalk.
 *
 * Model hydration: when downloading/queued, a thin lime progress bar renders
 * beneath the rail with the percentage in tracked monospace figures. The
 * percentage is interpolated (useInterpolatedProgress) so coarse API
 * increments feel organic and crisp.
 */

import { useInterpolatedProgress } from '@/hooks/useInterpolatedProgress';
import type { AIStatus, OCRStatus } from '@/types/invoice.types';

interface StatusRailProps {
  aiStatus: AIStatus;
  ocrStatus: OCRStatus;
  downloadProgress: number; // 0..1
}

const AI_LABELS: Record<AIStatus, { text: string; tone: 'live' | 'idle' | 'warn' | 'error' }> = {
  checking: { text: 'CHECKING ENVIRONMENT', tone: 'idle' },
  unavailable: { text: 'AI UNAVAILABLE', tone: 'error' },
  available: { text: 'MODEL READY · CHROME 148+', tone: 'live' },
  downloading: { text: 'DOWNLOADING MODEL', tone: 'warn' },
  queued_inference: { text: 'QUEUED · AWAITING MODEL', tone: 'warn' },
  inferring: { text: 'INFERRING', tone: 'live' },
  error: { text: 'AI ERROR', tone: 'error' },
};

const OCR_LABELS: Record<OCRStatus, string> = {
  idle: 'IDLE',
  preprocessing: 'PREPROCESSING',
  ocr: 'EXTRACTING',
  ai: 'PARSING',
  success: 'COMPLETE',
  error: 'FAILED',
};

function Dot({ tone }: { tone: 'live' | 'idle' | 'warn' | 'error' }) {
  const color =
    tone === 'live'
      ? 'bg-lime'
      : tone === 'warn'
        ? 'bg-lime animate-pulse'
        : tone === 'error'
          ? 'bg-signal'
          : 'bg-chalk-muted';
  return <span className={`inline-block h-1.5 w-1.5 ${color}`} aria-hidden />;
}

export function StatusRail({ aiStatus, ocrStatus, downloadProgress }: StatusRailProps) {
  const ai = AI_LABELS[aiStatus];
  const interpolated = useInterpolatedProgress(downloadProgress);
  const pct = Math.round(interpolated * 100);

  const showProgress =
    aiStatus === 'downloading' || aiStatus === 'queued_inference';
  const statusText = showProgress ? `${ai.text} ${String(pct).padStart(3, '0')}%` : ai.text;

  return (
    <header className="relative flex h-12 shrink-0 items-center justify-between border-b border-border-strong bg-obsidian px-6">
      <h1 className="font-display text-xl font-light tracking-tight text-chalk">
        Obsidian<span className="text-lime">.</span>Ledger
      </h1>

      <div className="flex items-center gap-6 font-mono text-[10px] uppercase tracking-[0.2em]">
        <span
          className={`flex items-center gap-2 tabular-nums ${
            ai.tone === 'idle'
              ? 'text-chalk-muted'
              : ai.tone === 'error'
                ? 'text-signal'
                : 'text-chalk-dim'
          }`}
        >
          <Dot tone={ai.tone} />
          {statusText}
        </span>
        {ocrStatus !== 'idle' && (
          <span className="flex items-center gap-2 text-chalk-dim">
            <Dot
              tone={
                ocrStatus === 'error' ? 'error' : ocrStatus === 'success' ? 'live' : 'warn'
              }
            />
            OCR · {OCR_LABELS[ocrStatus]}
          </span>
        )}
      </div>

      {/* Hydration progress bar — thin lime, sits flush at the rail's bottom edge. */}
      {showProgress && (
        <div
          className="absolute bottom-0 left-0 h-px bg-lime transition-[width] duration-150 ease-out"
          style={{ width: `${interpolated * 100}%` }}
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        />
      )}
    </header>
  );
}
