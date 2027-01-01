import type { JSX } from 'react';
import type { InsightsPagePayload } from '../types.js';
import { Figure, InsightsSection } from './insightsGroup.js';
import { agentTime, dayMonth, money, ordinal, share } from './insightsText.js';
import { Ref } from './refs.js';

// → docs/spec/insights.md#right-work

type RightWork = InsightsPagePayload['page']['rightWork'];

/** The tree's share, or why there is none: off and unread are said, never drawn as a zero. */
function tracedLine(work: RightWork): { value: string; line: string } {
  if (work.trace === 'off')
    return { value: 'Off', line: 'The Outcomes page is off, so nothing says which goals trace to an opportunity.' };
  if (work.trace === 'no_reading')
    return {
      value: 'No reading',
      line: 'No reading of the Outcomes page is kept yet: open it and this fills in. A personal script’s reading is never kept.',
    };
  if (work.traced === null) return { value: 'No goal time', line: 'Nothing ran on a goal this week.' };
  return {
    value: share(work.traced),
    line: `of agent time on goals reached from an opportunity${work.readAt === null ? '' : `, as the tree read on ${dayMonth(work.readAt)}`}.`,
  };
}

export function RightWorkSection({ work }: { work: RightWork }): JSX.Element {
  const traced = tracedLine(work);
  return (
    <InsightsSection
      title="Is the time on the right work?"
      note={<>{agentTime(work.goalMs)} agent time on goals this week</>}
      read="A goal traces when a node at or under an opportunity on the Outcomes page links it, or a tracker item above it. Time on goals with no why is time nobody can say is worth it; time off the top five ranked goals is time the ranking did not ask for."
    >
      <div className="cn-ins-cols">
        <Figure label="Traces to an opportunity" value={traced.value}>
          {traced.line}
        </Figure>
        <Figure label="On the top five ranked goals" value={work.top === null ? 'No goal time' : share(work.top)}>
          of agent time, as the current ranking stands.
        </Figure>
      </div>
      {work.trace === 'read' && (
        <div>
          <h4>No why: the goals with the most agent time that no opportunity reaches</h4>
          {work.untraced.length === 0 && <p className="cn-ins-quiet">Every goal with agent time traces.</p>}
          {work.untraced.map((g) => (
            <div key={g.goal} className="cn-ins-row">
              <span className="cn-ins-nm">
                <Ref to={`issue:${g.goal}`} /> {g.title}
                {g.rank !== null && <span className="cn-ins-rk">{ordinal(g.rank)}</span>}
              </span>
              <span />
              <span className="cn-ins-n">
                {agentTime(g.agentMs)}
                <small>{money(g.costUsd)}</small>
              </span>
            </div>
          ))}
        </div>
      )}
    </InsightsSection>
  );
}
