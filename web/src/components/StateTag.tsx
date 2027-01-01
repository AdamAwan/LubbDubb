import type { CSSProperties, JSX } from 'react';
import { stateColour } from '../stateColour.js';
import { Tag } from './tag.js';

// → docs/spec/cockpit.md#the-state-is-coloured-by-the-operator-never-by-the-harness

/** A tracker state, in the colour the operator gave that word, or grey where they gave none. */
export function StateTag({
  state,
  colours,
  dashed,
  title,
}: {
  state: string;
  colours: Readonly<Record<string, string>>;
  dashed?: boolean;
  title?: string;
}): JSX.Element {
  const colour = stateColour(colours, state);
  return (
    <span className="state-tag" style={colour === null ? undefined : ({ '--tone': colour } as CSSProperties)}>
      <Tag dashed={dashed} title={title}>
        {state}
      </Tag>
    </span>
  );
}
