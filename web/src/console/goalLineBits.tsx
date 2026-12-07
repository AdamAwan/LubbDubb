import type { JSX } from 'react';
import { BareButton } from '../components/button.js';

export function MoreParts({ hidden, onOpen }: { hidden: number; onOpen: () => void }): JSX.Element | null {
  if (hidden === 0) return null;
  return (
    <BareButton usage="escalation.expand" className="cn-gl-more" onClick={onOpen}>
      +{hidden} more
    </BareButton>
  );
}

/** What holds the goal besides its asks: the first reason, the rest on hover. */
export function Held({ held }: { held: readonly string[] }): JSX.Element | null {
  const [first] = held;
  if (first === undefined) return null;
  return (
    <em className="cn-gl-held" title={held.join('\n')}>
      held: {first}
      {held.length > 1 && ` (+${String(held.length - 1)})`}
    </em>
  );
}
