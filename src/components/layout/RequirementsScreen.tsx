/**
 * Requirements screen (ARCHITECTURE.md §12.3).
 *
 * Shown when the Prompt API is unavailable or the context is insecure. Styled
 * in the same editorial system — not a generic 404.
 */

import type { ReactNode } from 'react';

interface RequirementsScreenProps {
  reason: 'unavailable' | 'insecure' | 'error';
  message?: string;
}

const REQUIREMENTS: ReadonlyArray<{ label: string; detail: string }> = [
  { label: 'Chrome 148+', detail: 'Prompt API (web) requires Chrome 148 or newer.' },
  {
    label: 'chrome://flags',
    detail: 'Enable #optimization-guide-on-device-model and #prompt-api-for-gemini-nano-multimodal-input.',
  },
  {
    label: 'Secure context',
    detail: 'Run on localhost or https://. The Prompt API refuses insecure origins.',
  },
  {
    label: 'Hardware',
    detail: '≥22 GB free storage; GPU with >4 GB VRAM, or CPU with ≥16 GB RAM and ≥4 cores.',
  },
];

export function RequirementsScreen({ reason, message }: RequirementsScreenProps) {
  const headline =
    reason === 'insecure'
      ? 'Insecure context'
      : reason === 'error'
        ? 'AI runtime error'
        : 'Prompt API unavailable';

  const lead: ReactNode =
    reason === 'insecure' ? (
      <>This application must run on <code className="font-mono text-lime">localhost</code> or <code className="font-mono text-lime">https://</code>.</>
    ) : reason === 'error' ? (
      <>{message ?? 'An unexpected error occurred while reaching the on-device model.'}</>
    ) : (
      <>The Chrome Prompt API (Gemini Nano) was not detected. Obsidian Ledger runs entirely on-device — no cloud fallback is permitted.</>
    );

  return (
    <div className="flex h-screen w-full flex-col items-center justify-center bg-obsidian px-6 text-chalk">
      <div className="w-full max-w-2xl border border-border-strong">
        <div className="border-b border-border-strong bg-surface px-6 py-3">
          <span className="font-mono text-[10px] uppercase tracking-[0.3em] text-signal">
            ✕ {headline}
          </span>
        </div>
        <div className="px-6 py-8">
          <h1 className="font-display text-4xl font-light tracking-tight text-chalk">
            Chrome AI Environment
            <br />
            <span className="text-lime">Requirements</span>
          </h1>
          <p className="mt-4 font-sans text-[13px] leading-relaxed text-chalk-dim">
            {lead}
          </p>

          {reason !== 'insecure' && (
            <ul className="mt-8 divide-y divide-border border border-border-strong">
              {REQUIREMENTS.map((req) => (
                <li key={req.label} className="grid grid-cols-[160px_1fr] gap-4 px-4 py-3">
                  <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-lime">
                    {req.label}
                  </span>
                  <span className="font-sans text-[12px] leading-relaxed text-chalk-dim">
                    {req.detail}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
