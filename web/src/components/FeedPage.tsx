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

function Empty({ section, goal }: { section: SupervisorSection; goal: number | null }): JSX.Element {
  if (goal !== null) return <p className="empty">This goal’s supervisor has written nothing yet.</p>;
  return (
    <p className="empty">
      Supervisors write here as they wake: why each one woke, what it read, what it chose and when it will look again.
      {section.decider === 'rules' &&
        ' Nothing will appear while decider is rules — the rule pipeline decides and no supervisor is woken.'}
    </p>
  );
}

export function FeedPage({
  section,
  goal,
  now,
  onFilter,
}: {
  section: SupervisorSection;
  goal: number | null;
  now: number;
  onFilter: (goal: number | null) => void;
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
      <div className="bp-head">
        <h2>Feed</h2>
        <p className="bp-blurb">Every supervisor decision as it is written, newest first.</p>
      </div>
      <Strip section={section} now={now} onFilter={onFilter} />
      {goal !== null && (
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
      {rows.length === 0 ? <Empty section={section} goal={goal} /> : <FeedList rows={rows} now={now} hold />}
      {rows.length > 0 && exhausted !== key && (
        <AsyncButton usage="feed.expand" size="small" ghost className="sf-older" onClick={loadOlder}>
          Load older
        </AsyncButton>
      )}
    </div>
  );
}
