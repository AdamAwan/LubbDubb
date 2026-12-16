import type { JSX } from 'react';
import type { InsightsPagePayload } from '../types.js';
import { money, share } from './insightsText.js';
import { HowToRead } from './insightsGroup.js';

// → docs/spec/insights.md#what-the-supervisors-cost

type Level = InsightsPagePayload['page']['supervisors'][number];

const LEVEL_NAMES = { goal: 'Goal', feature: 'Feature', module: 'Module', fleet: 'Fleet' } as const;

function detail(l: Level): string {
  return [
    `×${l.supervisors}`,
    `${l.wakes} wakes${l.failed > 0 ? ` (${l.failed} failed)` : ''}`,
    l.wakes === 0 ? null : `${share(l.acted / l.wakes)} acted`,
    l.costPerActUsd === null ? 'none acted' : `${money(l.costPerActUsd)} per wake that acted`,
    l.level === 'goal' ? null : `${l.filed} finding${l.filed === 1 ? '' : 's'} filed`,
    `week before ${money(l.costBeforeUsd)}`,
  ]
    .filter((p): p is string => p !== null)
    .join(' · ');
}

export function SupervisorsSection({ levels }: { levels: readonly Level[] }): JSX.Element | null {
  if (levels.length === 0) return null;
  const total = levels.reduce((sum, l) => sum + l.costUsd, 0);
  const max = Math.max(0.01, ...levels.map((l) => l.costUsd));
  return (
    <section>
      <h3 className="cn-ins-h">
        What the supervisors cost{' '}
        <small>
          {money(total)} this week ·{' '}
          <span className="cn-ins-legend">
            <span className="cn-ins-key cn-ins-k0">wakes that acted</span>
            <span className="cn-ins-key cn-ins-k3">wakes that did nothing</span>
          </span>
        </small>
      </h3>
      <HowToRead>
        What each level&apos;s turns cost. The grey part is wakes that did nothing; a level that is mostly grey is
        checking in without acting.
      </HowToRead>
      <div className="cn-ins-card cn-ins-bars cn-ins-sup">
        {levels.map((l) => (
          <div key={l.level} className="cn-ins-sup-level">
            <div className="cn-ins-row">
              <span className="cn-ins-nm">{LEVEL_NAMES[l.level]}</span>
              <div
                className="cn-ins-track cn-ins-split"
                title={`${money(l.costUsd - l.idleCostUsd)} acted · ${money(l.idleCostUsd)} idle`}
              >
                <div
                  className="cn-ins-fill cn-ins-s0"
                  style={{ width: `${((l.costUsd - l.idleCostUsd) / max) * 100}%` }}
                />
                <div className="cn-ins-fill cn-ins-s3" style={{ width: `${(l.idleCostUsd / max) * 100}%` }} />
              </div>
              <span className="cn-ins-n">
                {money(l.costUsd)}
                <small>{l.costUsd === 0 ? '' : `${share(l.idleCostUsd / l.costUsd)} idle`}</small>
              </span>
            </div>
            <div className="cn-ins-quiet cn-ins-sup-detail">{detail(l)}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
