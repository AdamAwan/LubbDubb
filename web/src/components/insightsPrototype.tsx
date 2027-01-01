import type { JSX } from 'react';
import type { InsightsPagePayload } from '../types.js';
import { agentTime } from './insightsText.js';
import { InsightsSection } from './insightsGroup.js';

// → docs/spec/planning.md#whether-it-pays

type Pays = InsightsPagePayload['page']['prototype'];
type Group = Pays['with'];

const ROWS: { label: string; read: (g: Group) => string | null }[] = [
  { label: 'Plan time (median)', read: (g) => (g.planMs === null ? null : agentTime(g.planMs)) },
  { label: 'Part build time (median)', read: (g) => (g.buildMs === null ? null : agentTime(g.buildMs)) },
  { label: 'Review rounds per part', read: (g) => (g.reviewRounds === null ? null : g.reviewRounds.toFixed(1)) },
  { label: 'Failed CI checks per part', read: (g) => (g.failedCi === null ? null : g.failedCi.toFixed(1)) },
  {
    label: 'Interface changes per plan',
    read: (g) => (g.interfaceChanges === null ? null : g.interfaceChanges.toFixed(1)),
  },
];

export function PrototypeSection({ prototype }: { prototype: Pays }): JSX.Element | null {
  if (prototype.with.plans === 0 && prototype.without.plans === 0) return null;
  return (
    <InsightsSection
      title="Does the prototype pay?"
      note="plans of more than one part, with a prototype and without"
      read={
        <>
          Plans of more than one part, with a prototype built first and without. If the prototype side isn&apos;t
          quicker or cleaner, the prototype isn&apos;t paying for itself.
        </>
      }
    >
      <div className="cn-ins-cols">
        <Side title="With a prototype" group={prototype.with} />
        <Side title="Without one" group={prototype.without} />
      </div>
    </InsightsSection>
  );
}

function Side({ title, group }: { title: string; group: Group }): JSX.Element {
  return (
    <div className="cn-ins-plain">
      <h4>
        {title}{' '}
        <small>
          {group.plans} plans, {group.parts} parts
        </small>
      </h4>
      {ROWS.map((row) => (
        <div key={row.label} className="cn-ins-row">
          <span className="cn-ins-nm">{row.label}</span>
          <span className="cn-ins-n">{row.read(group) ?? '–'}</span>
        </div>
      ))}
    </div>
  );
}
