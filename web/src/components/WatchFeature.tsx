import type { JSX } from 'react';
import type { WatchFeature, WatchFeatureRead } from '../types.js';
import { Card, CardHead } from './kit.js';
import { Ref } from './refs.js';
import { relTime } from './util.js';

// → docs/spec/post-merge.md#the-watch-tab

const DAY = 86_400_000;

export type Mark = 'pass' | 'fail' | 'unseen' | 'none';

/** A feature's heading, and the checks it keeps after its goals' watches end. */
export function FeatureHead({
  feature,
  title,
  window,
  now,
}: {
  feature: WatchFeature;
  title: string;
  window: number;
  now: number;
}): JSX.Element {
  return (
    <>
      <div className="wt-fname">
        <h2>{title}</h2>
        <span className="wt-fnote">
          Feature <Ref to={`issue:${feature.feature}`} />
          {feature.reads.length === 0 && ' · no ongoing checks'}
        </span>
      </div>
      {feature.reads.length > 0 && (
        <Card>
          <CardHead
            title="Ongoing checks"
            count={feature.reads.length}
            note={`last ${Math.round(window / DAY)} days`}
          />
          {feature.reads.map((read) => (
            <FeatureReadRow key={read.id} read={read} window={window} now={now} />
          ))}
        </Card>
      )}
    </>
  );
}

function FeatureReadRow({ read, window, now }: { read: WatchFeatureRead; window: number; now: number }): JSX.Element {
  const newest = read.readings[read.readings.length - 1];
  const mark: Mark =
    newest === undefined ? 'none' : newest.verdict === 'fail' ? 'fail' : newest.verdict === 'pass' ? 'pass' : 'unseen';
  const from = now - window;
  return (
    <div className="wt-fread">
      <div className="wt-fread-name">
        <i className={`wt-dot m-${mark}`} />
        <code>{read.label}</code>
        <span className="wt-fread-from">
          {read.handedFrom === null ? (
            'the feature’s own'
          ) : (
            <>
              handed up from <Ref to={`issue:${read.handedFrom}`} />
            </>
          )}
        </span>
      </div>
      <div className="wt-lane" aria-label={`${read.label} readings, last ${Math.round(window / DAY)} days`}>
        <div className="wt-lane-line" />
        {read.readings.map((r) => (
          <i
            key={r.id}
            title={`${relTime(r.at, now)}: ${r.summary}`}
            className={`wt-dot wt-lane-dot m-${r.verdict === 'fail' ? 'fail' : r.verdict === 'pass' ? 'pass' : 'unseen'}`}
            style={{ left: `${(Math.min(1, Math.max(0, (Date.parse(r.at) - from) / window)) * 100).toFixed(1)}%` }}
          />
        ))}
      </div>
      <div className="wt-fread-last">{newest === undefined ? 'No reading yet' : newest.summary}</div>
    </div>
  );
}
