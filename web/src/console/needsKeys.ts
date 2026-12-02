import { useEffect, useRef } from 'react';

// → docs/spec/11-needs-you.md#keys

const STEP: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1, k: -1, j: 1 };

/** The key a press means on Needs you, or null where it means something else there. */
export function needsKey(
  e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'target'>,
): number | 'fold' | null {
  if (e.metaKey || e.ctrlKey || e.altKey) return null;
  const el = typeof Element !== 'undefined' && e.target instanceof Element ? e.target : null;
  if (el?.closest('input, textarea, select, [contenteditable], dialog, [role="dialog"]') != null) return null;
  if (e.key === 'o') return 'fold';
  return STEP[e.key] ?? null;
}

export function useNeedsKeys(step: (by: number) => void, fold: () => void): void {
  const latest = useRef({ step, fold });
  latest.current = { step, fold };
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const meant = needsKey(e);
      if (meant === null) return;
      e.preventDefault();
      if (meant === 'fold') latest.current.fold();
      else latest.current.step(meant);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
