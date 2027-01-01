import { useEffect, useState } from 'react';
import { api } from '../api.js';
import type { UnrecordedWorkView } from '../types.js';
import { refLink, relTime } from './util.js';
import { AsyncButton } from './AsyncButton.js';
import { Button } from './button.js';
import { Card, CardHead } from './kit.js';
import { Tag } from './tag.js';

// → docs/spec/cockpit.md

export function UnrecordedWork({ now, canFileTickets }: { now: number; canFileTickets: boolean }) {
  const [items, setItems] = useState<UnrecordedWorkView[]>([]);
  const [refUrls, setRefUrls] = useState<Record<string, string>>({});
  const [showIgnored, setShowIgnored] = useState(false);

  const load = () =>
    api.getWorkRoots().then((r) => {
      setItems(r.unrecorded);
      setRefUrls(r.refUrls);
    });

  useEffect(() => {
    void load();
  }, []);

  const live = items.filter((u) => !u.ignored);
  const ignored = items.filter((u) => u.ignored);
  if (items.length === 0) return null;

  const row = (item: UnrecordedWorkView) => (
    <div className="work-unrecorded-row" key={item.ref}>
      <span className="work-title">{item.title}</span>
      <span className="work-ref">{refLink(item.ref, refUrls)}</span>
      <span className="work-seen">
        {item.prCount === 1 ? '1 pull request' : `${item.prCount} pull requests`} · started{' '}
        {relTime(item.firstSeenAt, now)}
      </span>
      <RowActions item={item} canFileTickets={canFileTickets} load={load} />
    </div>
  );

  return (
    <Card>
      <CardHead title="Unrecorded work" count={live.length} />
      <p className="work-note">
        The harness did this, and nothing in the tracker accounts for it — so nobody outside can ever mark it done.
      </p>
      {live.map(row)}
      {live.length === 0 && <p className="work-note">Nothing outstanding — every item here has been dealt with.</p>}
      {ignored.length > 0 && (
        <div className="work-ignored">
          <Button
            ghost
            size="small"
            usage={showIgnored ? 'ticket.close' : 'ticket.expand'}
            className="work-ignored-head"
            onClick={() => setShowIgnored(!showIgnored)}
          >
            {ignored.length} ignored {showIgnored ? '▾' : '▸'}
          </Button>
          {showIgnored && ignored.map(row)}
        </div>
      )}
    </Card>
  );
}

function RowActions({
  item,
  canFileTickets,
  load,
}: {
  item: UnrecordedWorkView;
  canFileTickets: boolean;
  load: () => Promise<void>;
}) {
  return (
    <span className="work-unrecorded-actions">
      {item.ignored ? (
        <AsyncButton
          ghost
          size="small"
          usage="ticket.undo"
          onClick={() => api.setWorkItemIgnored(item.ref, false).then(() => load())}
          title="Put this back in the list"
        >
          Un-ignore
        </AsyncButton>
      ) : (
        <>
          {item.filing !== null ? (
            <Tag>Filing…</Tag>
          ) : (
            canFileTickets && (
              <AsyncButton
                ghost
                size="small"
                usage={{ counted: 'ticket.create' }}
                onClick={() => api.fileWorkItem(item.ref).then(() => load())}
                title="Ask an agent to create a tracker item recording this work"
              >
                File a work item
              </AsyncButton>
            )
          )}
          <AsyncButton
            ghost
            size="small"
            usage="ticket.waive"
            onClick={() => api.setWorkItemIgnored(item.ref, true).then(() => load())}
            title="No tracker item is wanted for this — clear it from the list"
          >
            Ignore
          </AsyncButton>
        </>
      )}
    </span>
  );
}
