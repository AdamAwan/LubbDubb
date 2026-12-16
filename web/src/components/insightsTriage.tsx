import type { JSX } from 'react';
import type { InsightsPagePayload } from '../types.js';
import { share } from './insightsText.js';
import { HowToRead } from './insightsGroup.js';

// → docs/spec/insights.md#did-review-triage-point-the-right-way

type Triage = InsightsPagePayload['page']['triage'];

export function TriageSection({ triage }: { triage: Triage }): JSX.Element | null {
  const aimed = triage.inside + triage.outside;
  const before = triage.before.inside + triage.before.outside;
  if (aimed === 0 && before === 0 && triage.unaimed === 0) return null;
  const max = Math.max(1, ...triage.outsideByArea.map((a) => a.count));
  return (
    <section>
      <h3 className="cn-ins-h">
        Did review triage point the right way?{' '}
        <small>
          bug and security review threads against where the answers said to read closely · last 14 days ·{' '}
          <span className="cn-ins-legend">
            <span className="cn-ins-key cn-ins-k0">inside</span>
            <span className="cn-ins-key cn-ins-k2">outside</span>
          </span>
        </small>
      </h3>
      <HowToRead>
        Each bug or security comment, against where the pull request said to read closely. Inside means triage sent the
        reviewer to the right place.
      </HowToRead>
      <div className="cn-ins-grid2">
        <div className="cn-ins-card cn-ins-rs-card">
          {aimed === 0 ? (
            <p className="cn-ins-quiet">No bug or security thread on a pull request whose answers named paths.</p>
          ) : (
            <>
              <div className="cn-ins-rs-big">
                {triage.inside} of {aimed}
              </div>
              <div className="cn-ins-rs-delta">were where the answers said to look</div>
              <div className="cn-ins-track cn-ins-split cn-ins-aim">
                <div className="cn-ins-fill cn-ins-s0" style={{ width: `${(triage.inside / aimed) * 100}%` }} />
                <div className="cn-ins-fill cn-ins-s2" style={{ width: `${(triage.outside / aimed) * 100}%` }} />
              </div>
            </>
          )}
          <p className="cn-ins-quiet">
            {before === 0
              ? 'Nothing to compare with the 14 days before.'
              : `14 days before: ${triage.before.inside} of ${before} (${share(triage.before.inside / before)}).`}
            {triage.unaimed > 0 && ` ${triage.unaimed} more on pull requests whose answers named nowhere to look.`}
          </p>
        </div>
        <div className="cn-ins-card cn-ins-bars">
          <h4>Where the missed ones were</h4>
          {triage.outsideByArea.length === 0 && <p className="cn-ins-quiet">None missed.</p>}
          {triage.outsideByArea.map((a) => (
            <div key={a.label} className="cn-ins-row">
              <span className="cn-ins-nm">{a.label}</span>
              <div className="cn-ins-track">
                <div className="cn-ins-fill cn-ins-s2" style={{ width: `${(a.count / max) * 100}%` }} />
              </div>
              <span className="cn-ins-n">{a.count}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
