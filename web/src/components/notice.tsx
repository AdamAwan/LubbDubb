import type { JSX, ReactNode } from 'react';
import { Alert } from '@mantine/core';
import { Kit } from './kit.js';

// → docs/spec/cockpit.md#settings

/** A line that stands on its own between the cards: what was saved, what was refused, what moved. */
export function Notice({
  tone,
  actions,
  children,
}: {
  tone: 'red' | 'amber' | 'green';
  actions?: ReactNode;
  children: ReactNode;
}): JSX.Element {
  return (
    <Kit>
      <Alert
        variant="light"
        color={tone}
        py="sm"
        px="var(--cn-inset)"
        radius="lg"
        role={tone === 'red' ? 'alert' : 'status'}
      >
        <div className="pn-notice">
          <span>{children}</span>
          {actions !== undefined && <span className="pn-acts">{actions}</span>}
        </div>
      </Alert>
    </Kit>
  );
}
