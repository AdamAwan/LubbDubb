import type { JSX } from 'react';
import type { InsightsPagePayload } from '../types.js';
import { money, share } from './insightsText.js';
import { Ref } from './refs.js';
import { HowToRead } from './insightsGroup.js';

// → docs/spec/insights.md#spend-by-layer

type Layers = InsightsPagePayload['page']['layers'];
type Layer = Layers['layers'][number]['layer'];

const LAYER_COPY: Record<Layer, { name: string; tone: number }> = {
  workers: { name: 'Workers', tone: 0 },
  goal: { name: 'Goal supervisors', tone: 1 },
  feature: { name: 'Feature supervisors', tone: 2 },
  module: { name: 'Module supervisors', tone: 4 },
  fleet: { name: 'Fleet supervisor', tone: 5 },
  other: { name: 'Ranking, standup, signals', tone: 3 },
};

const OVER = 1;

function ratio(r: number | null): string {
  return r === null ? 'no worker spend' : `${r.toFixed(1)}×`;
}

export function LayersSection({ layers }: { layers: Layers }): JSX.Element | null {
  const total = layers.layers.reduce((n, l) => n + l.costUsd, 0);
  if (total === 0) return null;
  const workers = layers.layers.find((l) => l.layer === 'workers')?.costUsd ?? 0;
  return (
    <section>
      <h3 className="cn-ins-h">
        Spend by layer{' '}
        <small>
          {money(total)} this week · {share((total - workers) / total)} coordination · overhead{' '}
          <span className={layers.overhead !== null && layers.overhead > OVER ? 'cn-ins-attn' : undefined}>
            {ratio(layers.overhead)}
          </span>{' '}
          (week before {ratio(layers.overheadBefore)})
        </small>
      </h3>
      <HowToRead>
        Every dollar this week, by who spent it. Workers do the work; everything else is coordination. Overhead above 1×
        means supervising cost more than the work itself.
      </HowToRead>
      <div className="cn-ins-card cn-ins-bars cn-ins-layers">
        <div className="cn-ins-track cn-ins-split cn-ins-layer-bar">
          {layers.layers
            .filter((l) => l.costUsd > 0)
            .map((l) => (
              <div
                key={l.layer}
                className={`cn-ins-fill cn-ins-s${LAYER_COPY[l.layer].tone}`}
                style={{ width: `${(l.costUsd / total) * 100}%` }}
                title={`${LAYER_COPY[l.layer].name} ${money(l.costUsd)}`}
              />
            ))}
        </div>
        <div className="cn-ins-legend cn-ins-layer-legend">
          {layers.layers.map((l) => (
            <span key={l.layer} className={`cn-ins-key cn-ins-k${LAYER_COPY[l.layer].tone}`}>
              {LAYER_COPY[l.layer].name} {money(l.costUsd)}
              <small> (week before {money(l.costBeforeUsd)})</small>
            </span>
          ))}
        </div>
        {layers.goals.length > 0 && (
          <div className="cn-ins-layer-goals">
            <div className="cn-ins-quiet">Each goal&apos;s own supervisor against its workers, most overhead first</div>
            {layers.goals.map((g) => (
              <div key={g.goal} className="cn-ins-row">
                <span className="cn-ins-nm">
                  <Ref to={`issue:${g.goal}`} />
                </span>
                <span className="cn-ins-quiet">
                  supervisor {money(g.supervisorUsd)} · workers {money(g.workerUsd)}
                </span>
                <span className={`cn-ins-n${g.ratio === null || g.ratio > OVER ? ' cn-ins-attn' : ''}`}>
                  {ratio(g.ratio)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
