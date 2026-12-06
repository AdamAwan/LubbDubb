import { useState, type JSX } from 'react';
import type { SupervisorSection } from '../types.js';
import { api } from '../api.js';
import { feedFor, supervisorFeed, useSupervisorFeed } from '../cockpit/supervisorFeed.js';
import { AsyncButton } from './AsyncButton.js';
import { BareButton } from './button.js';
import { FeedList, SupervisorLineView } from './FeedRows.js';
import { Ref } from './refs.js';

// → docs/spec/06-feed.md#in-the-cockpit

function Strip({
  section,
  now,
  onFilter,
}: {
  section: SupervisorSection;
  now: number;
  onFilter: (goal: number) => void;
}): JSX.Element | null {
  if (section.supervisors.length === 0) return null;
  return (
    <ul className="sf-strip">
      {section.supervisors.map((line) => (
        <li key={line.goal} className={line.failedWakes > 0 ? 'sf-failing' : undefined}>
          <SupervisorLineView line={line} now={now} />
          <BareButton usage="feed.filter" className="sf-only" onClick={() => onFilter(line.goal)}>
            only this goal
          </BareButton>
        </li>
      ))}
    </ul>
  );
}

function Empty({ goal }: { goal: number | null }): JSX.Element {
  if (goal !== null) return <p className="empty">This goal’s supervisor has written nothing yet.</p>;
  return (
    <p className="empty">
      Supervisors write here as they wake: why each one woke, what it read, what it chose and when it will look again.
    </p>
  );
}

export function FeedPage({
  section,
  goal,
  now,
  onFilter,
  embedded = false,
}: {
  section: SupervisorSection;
  goal: number | null;
  now: number;
  onFilter: (goal: number | null) => void;
  /** Drawn under one supervisor's card on the Orchestrator tab, which already names the supervisor. */
  embedded?: boolean;
}): JSX.Element {
  const rows = feedFor(useSupervisorFeed(), goal);
  const [exhausted, setExhausted] = useState<string | null>(null);
  const key = String(goal);
  const loadOlder = async (): Promise<void> => {
    const oldest = rows[rows.length - 1];
    if (oldest === undefined) return;
    const page = await api.getSupervisorFeed({ goal, before: oldest.id });
    supervisorFeed.absorb(page.rows);
    if (!page.more) setExhausted(key);
  };
  return (
    <div className="bp sf">
      {!embedded && <p className="bp-blurb">Every supervisor decision as it is written, newest first.</p>}
      {!embedded && <Strip section={section} now={now} onFilter={onFilter} />}
      {!embedded && goal !== null && (
        <div className="bp-strip sf-filter">
          <span>
            Showing one goal:{' '}
            <span className="cn-refs">
              <Ref to={`issue:${goal}`} />
            </span>
          </span>
          <BareButton usage="feed.filter" className="sf-only" onClick={() => onFilter(null)}>
            show every goal
          </BareButton>
        </div>
      )}
      {rows.length === 0 ? <Empty goal={goal} /> : <FeedList rows={rows} now={now} hold />}
      {rows.length > 0 && exhausted !== key && (goal === null || goal > 0) && (
        <AsyncButton usage="feed.expand" size="small" ghost className="sf-older" onClick={loadOlder}>
          Load older
        </AsyncButton>
      )}
    </div>
  );
}
