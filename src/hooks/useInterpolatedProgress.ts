/**
 * Smoothed progress interpolation (Phase 4, Task 2).
 *
 * Chrome's `downloadprogress` events arrive in coarse, sometimes uneven
 * increments. This hook eases the displayed value toward the target using
 * `requestAnimationFrame` with a LINEAR curve — deliberately not spring-based,
 * per the brutalist motion rules (Phase 4, Task 5). The result feels organic
 * and crisp, never jumpy.
 *
 * The percentage text is rendered in tracked monospace figures by the caller.
 */

import { useEffect, useRef, useState } from 'react';

const DURATION_MS = 220; // per increment — short, mechanical

/**
 * @param target  raw progress fraction 0..1 from the API.
 * @returns smoothed fraction 0..1 suitable for display.
 */
export function useInterpolatedProgress(target: number): number {
  const [displayed, setDisplayed] = useState(target);
  const fromRef = useRef(target);
  const startRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    // Clamp target.
    const t = Math.max(0, Math.min(1, target));

    // Reset interpolation window whenever the target moves.
    fromRef.current = displayed;
    startRef.current = null;

    const from = fromRef.current;
    const delta = t - from;
    if (Math.abs(delta) < 0.0005) {
      // Snap — no animation needed for sub-pixel deltas.
      setDisplayed(t);
      return;
    }

    const tick = (now: number) => {
      if (startRef.current === null) startRef.current = now;
      const elapsed = now - startRef.current;
      const linear = Math.min(1, elapsed / DURATION_MS);
      const next = from + delta * linear;
      setDisplayed(next);
      if (linear < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        setDisplayed(t);
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  return displayed;
}
