import { useEffect, useState, type JSX } from 'react';
import { api } from '../api.js';
import type { LaterMatch, WorldSnapshot } from '../types.js';
import { AsyncButton } from './AsyncButton.js';
import { ButtonRow } from './button.js';
import { INBOX_KIND } from './inboxLater.js';
import { Tag } from './tag.js';

// → docs/spec/16-inbox.md#coming-back

export function LaterMatches({ number, world }: { number: number; world: WorldSnapshot }): JSX.Element | null {
  const [matches, setMatches] = useState<LaterMatch[]>([]);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let live = true;
    void api
      .getLaterMatches(number)
      .then((answer) => {
        if (live) setMatches(answer.matches);
      })
      .catch(() => {
        if (live) setMatches([]);
      });
    return () => {
      live = false;
    };
  }, [number, world, turn]);
  if (matches.length === 0) return null;
  const again = (): void => setTurn((t) => t + 1);
  return (
    <div className="cn-disc-related ib-back">
      <h4>
        From Later — {matches.length} parked {matches.length === 1 ? 'item looks' : 'items look'} related
      </h4>
      <ol className="cn-disc-list">
        {matches.map(({ item, shared, why }) => (
          <li key={item.id} className="cn-disc-entry">
            <div className="cn-disc-meta">
              <Tag tone={INBOX_KIND[item.kind].tone}>{INBOX_KIND[item.kind].label}</Tag>
              <b>{item.title}</b>
              {item.from !== null && <span>{item.from}</span>}
              {item.date !== null && <span>{item.date}</span>}
            </div>
            {item.body !== '' && <div className="cn-disc-body">{item.body}</div>}
            <div className="muted ib-why">
              {why !== null
                ? `Judged related: ${why}`
                : shared.length > 0
                  ? `Shares: ${shared.join(', ')}`
                  : 'Parked for this goal or its feature'}
            </div>
            <ButtonRow>
              <AsyncButton
                size="small"
                tone="primary"
                usage="inbox.accept"
                onClick={() => api.settleLaterItem(item.id, 'move', number).then(again)}
              >
                Pull in
              </AsyncButton>
              <AsyncButton
                size="small"
                ghost
                usage="inbox.reject"
                onClick={() => api.settleLaterItem(item.id, 'not-related', number).then(again)}
              >
                Not related
              </AsyncButton>
            </ButtonRow>
          </li>
        ))}
      </ol>
    </div>
  );
}
