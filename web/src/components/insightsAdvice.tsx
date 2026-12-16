import type { JSX } from 'react';
import type { InsightsPagePayload } from '../types.js';
import { share } from './insightsText.js';
import { HowToRead } from './insightsGroup.js';

// → docs/spec/insights.md#is-the-advice-any-good

type Advice = InsightsPagePayload['page']['advice'];
type Tally = Advice['byLevel'][number];

const KIND_NAMES = {
  story_change: 'Story changes',
  doc_change: 'Document changes',
  proof_plan: 'Proof plans',
  recommendation: 'Recommended answers',
} as const;

const LEVEL_NAMES = { goal: 'Goal', feature: 'Feature', module: 'Module', fleet: 'Fleet' } as const;

function total(t: Pick<Tally, 'accepted' | 'declined' | 'stale'>): number {
  return t.accepted + t.declined + t.stale;
}

function SplitBar({ t }: { t: Pick<Tally, 'accepted' | 'declined' | 'stale'> }): JSX.Element {
  const n = Math.max(1, total(t));
  return (
    <div
      className="cn-ins-track cn-ins-split"
      title={`${t.accepted} accepted · ${t.declined} declined · ${t.stale} left unanswered`}
    >
      <div className="cn-ins-fill cn-ins-s0" style={{ width: `${(t.accepted / n) * 100}%` }} />
      <div className="cn-ins-fill cn-ins-s2" style={{ width: `${(t.declined / n) * 100}%` }} />
      <div className="cn-ins-fill cn-ins-s3" style={{ width: `${(t.stale / n) * 100}%` }} />
    </div>
  );
}

function accepted(t: Pick<Tally, 'accepted' | 'declined' | 'stale'>): string {
  return total(t) === 0 ? '—' : share(t.accepted / total(t));
}

export function AdviceSection({ advice }: { advice: Advice }): JSX.Element | null {
  const kinds = advice.byKind.filter((k) => total(k) > 0 || total(k.before) > 0);
  if (kinds.length === 0) return null;
  return (
    <section>
      <h3 className="cn-ins-h">
        Is the advice any good?{' '}
        <small>
          what became of the supervisors’ suggestions ·{' '}
          <span className="cn-ins-legend">
            <span className="cn-ins-key cn-ins-k0">accepted</span>
            <span className="cn-ins-key cn-ins-k2">declined</span>
            <span className="cn-ins-key cn-ins-k3">left a week unanswered</span>
          </span>
        </small>
      </h3>
      <HowToRead>
        What became of each level&apos;s suggestions. A low accepted share means a level suggests things you don&apos;t
        want; many left unanswered means its asks weren&apos;t worth your time.
      </HowToRead>
      <div className="cn-ins-grid2">
        <div className="cn-ins-card cn-ins-bars cn-ins-sup">
          <h4>By kind</h4>
          {kinds.map((k) => (
            <div key={k.kind} className="cn-ins-sup-level">
              <div className="cn-ins-row">
                <span className="cn-ins-nm">{KIND_NAMES[k.kind]}</span>
                <SplitBar t={k} />
                <span className="cn-ins-n">
                  {accepted(k)}
                  <small>of {total(k)}</small>
                </span>
              </div>
              <div className="cn-ins-quiet cn-ins-sup-detail">
                week before {accepted(k.before)} of {total(k.before)} accepted
              </div>
            </div>
          ))}
        </div>
        <div className="cn-ins-card cn-ins-bars cn-ins-sup">
          <h4>By level</h4>
          {advice.byLevel.length === 0 && <p className="cn-ins-quiet">Nothing settled this week.</p>}
          {advice.byLevel.map((l) => (
            <div key={l.level} className="cn-ins-row">
              <span className="cn-ins-nm">{LEVEL_NAMES[l.level]}</span>
              <SplitBar t={l} />
              <span className="cn-ins-n">
                {accepted(l)}
                <small>of {total(l)}</small>
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
