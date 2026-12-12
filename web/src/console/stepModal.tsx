import type { JSX, ReactNode } from 'react';
import { Button } from '../components/button.js';
import { Icon } from '../components/icons.js';

// → docs/spec/needs-you.md#the-modal

/** The stop a step lands on, wrapping; with none open, forward opens the first and back the last. */
export function stepIndex(index: number, by: number, count: number): number | null {
  if (count === 0) return null;
  return index < 0 ? (by > 0 ? 0 : count - 1) : (index + by + count) % count;
}

function Stepper({
  count,
  step,
  noun,
}: {
  count: number;
  step: (by: number) => void;
  noun: string;
}): JSX.Element | null {
  if (count < 2) return null;
  return (
    <span className="cn-ny-step">
      <Button size="small" usage="escalation.expand" onClick={() => step(-1)} title={`Previous ${noun} (← or K)`}>
        <Icon name="prev" />
        <kbd className="cn-kbd">←</kbd>
      </Button>
      <Button size="small" usage="escalation.expand" onClick={() => step(1)} title={`Next ${noun} (→ or J)`}>
        <Icon name="next" />
        <kbd className="cn-kbd">→</kbd>
      </Button>
    </span>
  );
}

/**
 * A numbered stop opened in a dialog fixed over a dimmed page, the same place wherever it was
 * picked from, so stepping never moves it. Needs you opens an ask in it, PRs a pull request.
 */
export function StepModal({
  number,
  total,
  noun,
  step,
  onClose,
  head,
  children,
}: {
  number: number;
  total: number;
  /** What one stop is, for the controls' names: `ask`, `pull request`. */
  noun: string;
  step: (by: number) => void;
  onClose: () => void;
  /** Drawn in the header after the count. */
  head?: ReactNode;
  children: ReactNode;
}): JSX.Element {
  return (
    <div
      className="cn-gl-callout-shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="cn-gl-callout cn-gl-callout-big"
        role="dialog"
        aria-label={`${noun.charAt(0).toUpperCase()}${noun.slice(1)} ${String(number)} of ${String(total)}`}
      >
        <h3 className="cn-gl-callout-head">
          <i className="cn-gl-num">{number}</i>
          <span className="cn-ny-modal-count">of {total}</span>
          {head}
          <Stepper count={total} step={step} noun={noun} />
          <span className="cn-ny-step cn-gl-callout-frame">
            <Button size="small" usage="escalation.expand" onClick={onClose} title="Close (Esc)" aria-label="Close">
              <Icon name="close" />
            </Button>
          </span>
        </h3>
        {children}
      </div>
    </div>
  );
}
