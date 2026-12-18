import type { JSX } from 'react';
import type { AskFrame } from '../types.js';
import { CopyButton } from '../components/CopyButton.js';

// → docs/spec/needs-you.md#one-card

type FrameLine = { label: string; value: string; mine?: true };

function frameLines(frame: AskFrame): FrameLine[] {
  const lines: FrameLine[] = [];
  if (frame.issue !== undefined) lines.push({ label: 'The issue', value: frame.issue });
  if (frame.expected !== undefined) lines.push({ label: 'From you', value: frame.expected, mine: true });
  if (frame.why !== '') lines.push({ label: 'Why you', value: frame.why });
  lines.push({ label: 'Waiting', value: frame.waiting ?? 'Nothing — answer when it suits you' });
  return lines;
}

/** The card as plain text, to paste to a teammate: what is asked of the operator is left out. → docs/spec/needs-you.md#copying-a-card */
export function askFrameText(subject: string, frame: AskFrame): string {
  const lines = frameLines(frame).filter((l) => l.mine === undefined);
  return [subject, '', ...lines.map((l) => `${l.label}: ${l.value}`)].join('\n');
}

/** The lines every card carries, in the same place and the same words whatever its kind. */
export function AskFrameLines({ frame, subject }: { frame: AskFrame; subject: string }): JSX.Element | null {
  if (frame.why === '' && frame.waiting === null && frame.issue === undefined && frame.expected === undefined)
    return null;
  return (
    <>
      <dl className="cn-ask-frame">
        {frameLines(frame).map((l) => (
          <div key={l.label}>
            <dt>{l.label}</dt>
            <dd>{l.value}</dd>
          </div>
        ))}
      </dl>
      {frame.issue !== undefined && (
        <CopyButton
          usage="escalation.copy"
          className="cn-ask-copy"
          title="Copy this ask as plain text, to send to someone"
          label="Copy details"
          text={() => askFrameText(subject, frame)}
        />
      )}
    </>
  );
}
