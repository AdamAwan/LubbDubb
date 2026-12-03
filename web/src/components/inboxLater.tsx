import { useState, type JSX } from 'react';
import { api } from '../api.js';
import { inboxTicketPrompt } from '../cockpit/desktopLink.js';
import type { InboxItemKind, LaterItem } from '../types.js';
import { AsyncButton } from './AsyncButton.js';
import { ButtonRow } from './button.js';
import { DesktopLink } from './DesktopLink.js';
import { Ref } from './refs.js';
import { Tag, type TagTone } from './tag.js';

// → docs/spec/16-inbox.md#later

export const INBOX_KIND: Record<InboxItemKind, { label: string; tone: TagTone }> = {
  work: { label: 'Work', tone: 'blue' },
  feedback: { label: 'Feedback', tone: 'amber' },
  decision: { label: 'Decision', tone: 'green' },
  preference: { label: 'Preference', tone: 'violet' },
};

export function wholeNumber(text: string): number | undefined {
  const n = Number(text.replace(/^#/, '').trim());
  return text.trim() !== '' && Number.isInteger(n) && n > 0 ? n : undefined;
}

export function Later({ item, folder, reload }: { item: LaterItem; folder: string; reload: () => void }): JSX.Element {
  const [to, setTo] = useState(item.about === null ? '' : String(item.about));
  const [problem, setProblem] = useState<string | null>(null);
  const number = wholeNumber(to);
  return (
    <li className="ib-item">
      <div className="ib-item-head">
        <Tag tone={INBOX_KIND[item.kind].tone}>{INBOX_KIND[item.kind].label}</Tag>
        <b>{item.title}</b>
        <span className="muted">{[item.from, item.date].filter((s) => s !== null).join(' · ')}</span>
        {item.about !== null && (
          <span className="cn-refs ib-refs" title="What it was parked for">
            <Ref to={`issue:${item.about}`} />
          </span>
        )}
      </div>
      {item.body !== '' && <div className="ib-quote">{item.body}</div>}
      {problem !== null && (
        <p className="ib-problem" role="alert">
          {problem}
        </p>
      )}
      <ButtonRow>
        <span className="ib-home">
          <input
            aria-label="Story or feature number"
            value={to}
            placeholder="#"
            onChange={(e) => setTo(e.target.value)}
          />
          <AsyncButton
            size="small"
            usage="inbox.accept"
            disabled={number === undefined}
            onClick={() => api.settleLaterItem(item.id, 'move', number).then(reload)}
            onRefused={setProblem}
          >
            Move to its discussion
          </AsyncButton>
        </span>
        <DesktopLink
          usage="inbox.open"
          folder={folder}
          prompt={inboxTicketPrompt(item.title, item.body)}
          label="Make a ticket"
          ready="ready to file"
          explain="which files it the normal way, with the watch label, once you confirm. Drop it from Later once filed."
        />
        <AsyncButton
          size="small"
          ghost
          usage="inbox.reject"
          onClick={() => api.settleLaterItem(item.id, 'drop').then(reload)}
          onRefused={setProblem}
        >
          Drop
        </AsyncButton>
      </ButtonRow>
    </li>
  );
}
