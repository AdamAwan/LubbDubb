import type { JSX } from 'react';
import type { AskFrame } from '../types.js';

// → docs/spec/11-needs-you.md#one-card

/** The two lines every card carries, in the same place and the same words whatever its kind. */
export function AskFrameLines({ frame }: { frame: AskFrame }): JSX.Element | null {
  if (frame.why === '' && frame.waiting === null) return null;
  return (
    <dl className="cn-ask-frame">
      {frame.why !== '' && (
        <div>
          <dt>Why you</dt>
          <dd>{frame.why}</dd>
        </div>
      )}
      <div>
        <dt>Waiting</dt>
        <dd>{frame.waiting ?? 'Nothing — answer when it suits you'}</dd>
      </div>
    </dl>
  );
}
