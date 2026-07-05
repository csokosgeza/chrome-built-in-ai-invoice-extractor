/**
 * AI-influx flash hook (Phase 4, Task 1).
 *
 * On every `pulseGeneration` bump (triggered by APPLY_SCAN), fields that
 * transitioned into the `ai` provenance flash Toxic Lime for ~300ms, then fade
 * back to neutral via a sharp `ease-out`. The brutalist motion rules
 * (Phase 4, Task 5) forbid spring/bounce physics — this is a single linear
 * decay implemented with a CSS class swap + a cleanup timer.
 *
 * Returns `true` while the flash is active, so the caller can apply the
 * `flash-influx` class (defined in index.css).
 */

import { useEffect, useState } from 'react';

const FLASH_DURATION_MS = 300;

/**
 * @param pulseGeneration  the store's pulse counter; increments on each scan.
 * @param active           whether THIS field is a candidate for the flash
 *                         (i.e. its provenance is `ai` and it was pulsed).
 */
export function useInfluxFlash(pulseGeneration: number, active: boolean): boolean {
  const [flashing, setFlashing] = useState(false);

  useEffect(() => {
    if (!active || pulseGeneration === 0) return;
    setFlashing(true);
    const timer = window.setTimeout(() => setFlashing(false), FLASH_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [pulseGeneration, active]);

  return flashing;
}
