import type { JSX } from 'react';
import { BareButton } from '../components/button.js';
import { Ref } from '../components/refs.js';
import type { LineTrain } from '../view/goalLine.js';

/** A part's name, linked to its pull request once it has one. */
export function PartName({ part }: { part: LineTrain }): JSX.Element {
  if (part.pr === null) return <code>{part.label}</code>;
  return (
    <code className="cn-refs">
      <Ref to={part.pr} label={part.label} />
    </code>
  );
}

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
