import type { JSX } from 'react';
import type { InsightsPagePayload } from '../types.js';
import { dayMonth } from './insightsText.js';
import { InsightsSection } from './insightsGroup.js';

type Page = InsightsPagePayload['page'];

export function FineSection({
  fine,
  beforeAfter,
}: {
  fine: Page['fine'];
  beforeAfter: Page['beforeAfter'];
}): JSX.Element {
  return (
    <InsightsSection title="Checked and fine" flush>
      <div className="cn-ins-fine">
        {fine.length === 0 && beforeAfter.length === 0 && <div>Nothing was checked this week.</div>}
        {fine.map((check) => (
          <div key={check.key}>
            <b aria-hidden="true">✓</b>
            {check.line}
          </div>
        ))}
        {beforeAfter.map((check) => (
          <div key={`check:${check.id}`}>
            <b aria-hidden="true">{check.status === 'held' ? '✓' : '◷'}</b>
            {check.line}
            {check.note !== null && <span className="cn-ins-note"> {check.note}</span>}
            <span className="cn-ins-by">
              before and after · {check.status === 'held' ? 'held' : `until ${dayMonth(check.endsAt)}`} · {check.owner}
            </span>
          </div>
        ))}
      </div>
    </InsightsSection>
  );
}
