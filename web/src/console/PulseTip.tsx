import type { JSX } from 'react';
import type { AppState } from '../types.js';
import { shortDuration, summarisePulse } from '../view/pulseView.js';

// → docs/spec/23-pulse.md#in-the-cockpit

export function PulseTipBody({
  pulse,
  heading,
  now,
}: {
  pulse: AppState['pulse'];
  heading: string;
  now: number;
}): JSX.Element {
  const s = summarisePulse(pulse, now);
  const skipped = [
    s.skipped.notDue > 0 ? `${s.skipped.notDue} not due` : null,
    s.skipped.noRead > 0 ? `${s.skipped.noRead} waiting for a read` : null,
    s.skipped.off > 0 ? `${s.skipped.off} off` : null,
  ].filter((x) => x !== null);
  const skippedTotal = s.skipped.notDue + s.skipped.noRead + s.skipped.off;
  return (
    <>
      <b>{heading}</b>
      {s.tookMs === null ? (
        <span>No scan has run yet.</span>
      ) : (
        <span>
          {`Last scan took ${shortDuration(s.tookMs)} · `}
          {s.readWorld ? 'read the tracker' : 'used the last read'}
        </span>
      )}
      {s.ran.length > 0 && (
        <span>
          <b>{`Ran ${s.ran.length}`}</b>
          {` · ${s.ran
            .slice(0, 3)
            .map((p) => `${p.id} ${shortDuration(p.lastMs ?? 0)}`)
            .join(' · ')}`}
        </span>
      )}
      {s.ownClock.length > 0 && (
        <span>
          <b>{`Own clock ${s.ownClock.length}`}</b>
          {` · ${s.ownClock.join(' · ')}`}
        </span>
      )}
      {skippedTotal > 0 && (
        <span>
          <b>{`Skipped ${skippedTotal}`}</b>
          {` · ${skipped.join(' · ')}`}
        </span>
      )}
      {s.nextDue.length > 0 && (
        <span>
          <b>Next due</b>
          {` · ${s.nextDue.map((d) => `${d.id} in ${shortDuration(d.inMs)}`).join(' · ')}`}
        </span>
      )}
      {s.slowestStep !== null && (
        <span>
          <b>Slowest step</b>
          {` · ${s.slowestStep.name} ${shortDuration(s.slowestStep.ms)}`}
        </span>
      )}
    </>
  );
}
