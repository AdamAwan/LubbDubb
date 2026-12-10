import type { JSX } from 'react';
import type { AskFrame } from '../types.js';

// → docs/spec/11-needs-you.md#one-card

/** The lines every card carries, in the same place and the same words whatever its kind. */
export function AskFrameLines({ frame }: { frame: AskFrame }): JSX.Element | null {
  if (frame.why === '' && frame.waiting === null && frame.issue === undefined && frame.expected === undefined)
    return null;
  return (
    <dl className="cn-ask-frame">
      {frame.issue !== undefined && (
        <div>
          <dt>The issue</dt>
          <dd>{frame.issue}</dd>
        </div>
      )}
      {frame.expected !== undefined && (
        <div>
          <dt>From you</dt>
          <dd>{frame.expected}</dd>
        </div>
      )}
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
