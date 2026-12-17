import type { JSX, ReactNode } from 'react';
import type { InsightsPagePayload } from '../types.js';
import { agentTime, money, ordinal } from './insightsText.js';
import { HowToRead } from './insightsGroup.js';
import { Ref } from './refs.js';
import { parts } from './insightsVitals.js';

// → docs/spec/insights.md#where-the-effort-went

type Effort = InsightsPagePayload['page']['effort'];

interface Bar {
  key: string;
  name: ReactNode;
  agentMs: number;
  costUsd: number | null;
  tone: number;
}

function Bars({ title, bars }: { title: string; bars: readonly Bar[] }): JSX.Element {
  const max = Math.max(1, ...bars.map((b) => b.agentMs));
  return (
    <div className="cn-ins-card cn-ins-bars">
      <h4>{title}</h4>
      {bars.length === 0 && <p className="cn-ins-quiet">No agent time this week.</p>}
      {bars.map((bar) => (
        <div key={bar.key} className="cn-ins-row">
          <span className="cn-ins-nm">{bar.name}</span>
          <div className="cn-ins-track">
            <div className={`cn-ins-fill cn-ins-s${bar.tone}`} style={{ width: `${(bar.agentMs / max) * 100}%` }} />
          </div>
          <span className="cn-ins-n">
            {agentTime(bar.agentMs)}
            <small>{money(bar.costUsd)}</small>
          </span>
        </div>
      ))}
    </div>
  );
}

function goalBars(effort: Effort): Bar[] {
  const bars: Bar[] = effort.byGoal.map((g) => ({
    key: g.goal === null ? 'none' : String(g.goal),
    name:
      g.goal === null ? (
        'No goal'
      ) : (
        <>
          <Ref to={`issue:${g.goal}`} /> {g.title}
          {g.rank !== null && (
            <span className="cn-ins-rk" title={g.flagged ? 'You put it first' : 'Its place in the ranking'}>
              {ordinal(g.rank)}
              {g.flagged && ' ★'}
            </span>
          )}
        </>
      ),
    agentMs: g.agentMs,
    costUsd: g.costUsd,
    tone: 0,
  }));
  if (effort.rest !== null)
    bars.push({
      key: 'rest',
      name: `${effort.rest.goals} more`,
      agentMs: effort.rest.agentMs,
      costUsd: effort.rest.costUsd,
      tone: 3,
    });
  return bars;
}

const KIND_NAMES = { feature: 'New features', bug: 'Bug fixes', tech_debt: 'Tech debt', rework: 'Rework' } as const;
const KIND_TONES = { feature: 0, bug: 1, tech_debt: 2, rework: 3 } as const;

export function EffortSection({ effort }: { effort: Effort }): JSX.Element {
  return (
    <section>
      <h3 className="cn-ins-h">
        Where the effort went{' '}
        <small>
          {parts(`${agentTime(effort.total.agentMs)} agent time`, money(effort.total.costUsd))}
          {effort.fallbackMs > 0 &&
            ` · ${agentTime(effort.fallbackMs)} of it counted from start to end, before running time was recorded`}
        </small>
      </h3>
      <HowToRead>
        Agent time by goal, by module and by kind of work. Check the top goals match what you ranked first. A large
        share of rework or bug fixes means work is being done twice.
      </HowToRead>
      <div className={effort.byModule === null ? 'cn-ins-grid2' : 'cn-ins-grid3'}>
        <Bars title="By goal" bars={goalBars(effort)} />
        {effort.byModule !== null && (
          <Bars
            title="By module"
            bars={effort.byModule.map((m) => ({
              key: m.module ?? 'none',
              name: m.module ?? 'no module',
              agentMs: m.agentMs,
              costUsd: m.costUsd,
              tone: 1,
            }))}
          />
        )}
        <Bars
          title="By kind of work"
          bars={effort.byKind.map((k) => ({
            key: k.kind,
            name: KIND_NAMES[k.kind],
            agentMs: k.agentMs,
            costUsd: k.costUsd,
            tone: KIND_TONES[k.kind],
          }))}
        />
      </div>
    </section>
  );
}
