import { useState, type JSX } from 'react';
import { TextInput } from '@mantine/core';
import { api } from '../api.js';
import { inboxTicketPrompt } from '../cockpit/desktopLink.js';
import type { InboxItemKind, LaterItem } from '../types.js';
import { AsyncButton } from './AsyncButton.js';
import { ButtonRow } from './button.js';
import { DesktopLink } from './DesktopLink.js';
import { Ref } from './refs.js';

// → docs/spec/inbox.md#later

export const INBOX_KIND: Record<InboxItemKind, string> = {
  work: 'Work',
  feedback: 'Feedback',
  decision: 'Decision',
  preference: 'Preference',
};

/** The story or feature an item goes to, by number. */
export function NumberField({ value, onChange }: { value: string; onChange: (value: string) => void }): JSX.Element {
  return (
    <TextInput
      size="xs"
      w={72}
      aria-label="Story or feature number"
      value={value}
      placeholder="#"
      onChange={(e) => onChange(e.currentTarget.value)}
    />
  );
}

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
        <b>{item.title}</b>
        <span className="src-facts">
          {[INBOX_KIND[item.kind], item.from, item.date].filter((s) => s !== null).join(' · ')}
        </span>
        {item.about !== null && (
          <span className="cn-refs" title="What it was parked for">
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
          <NumberField value={to} onChange={setTo} />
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
