import { useEffect, useRef } from 'react';
import { anyLayerOpen } from '../components/Modal.js';

// → docs/spec/needs-you.md#keys

const STEP: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1, k: -1, j: 1 };

/** The key a press means on Needs you, or null where it means something else there. */
export function needsKey(
  e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'target'>,
): number | 'fold' | 'close' | null {
  if (e.metaKey || e.ctrlKey || e.altKey) return null;
  const el = typeof Element !== 'undefined' && e.target instanceof Element ? e.target : null;
  if (el?.closest('input, textarea, select, [contenteditable], dialog, [role="dialog"]') != null) return null;
  if (e.key === 'o') return 'fold';
  if (e.key === 'Escape') return 'close';
  return STEP[e.key] ?? null;
}

/** Arrow keys and J/K step, Esc closes, and O folds where the page has a fold to give it. */
export function useNeedsKeys(step: (by: number) => void, fold: (() => void) | null, close: () => void): void {
  const latest = useRef({ step, fold, close });
  latest.current = { step, fold, close };
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const meant = needsKey(e);
      if (meant === null || anyLayerOpen()) return;
      const { fold: folds } = latest.current;
      if (meant === 'fold' && folds === null) return;
      e.preventDefault();
      if (meant === 'fold') folds?.();
      else if (meant === 'close') latest.current.close();
      else latest.current.step(meant);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
