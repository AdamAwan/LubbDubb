import { useState } from 'react';
import type { JSX, ReactNode } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { ListenItem, ListenerView } from '../types.js';
import type { NeedRow } from '../view/needsYou.js';
import { heldByChat, sameItem } from '../view/needsYouPage.js';
import { listenPrompt } from '../cockpit/desktopLink.js';
import { AsyncButton } from '../components/AsyncButton.js';
import { BareButton, Button } from '../components/button.js';
import { DesktopLink, HeldMark } from '../components/DesktopLink.js';
import { Icon } from '../components/icons.js';
import { Ref } from '../components/refs.js';
import { relTime } from '../components/util.js';
import { askRef } from './askCard.js';
import { prsOnYou } from '../view/prsOnYou.js';

// → docs/spec/needs-you.md#the-claude-button

export function SentLine({
  item,
  view,
  showHeld = false,
}: {
  item: ListenItem;
  view: CockpitView;
  /** Set where the row's Claude slot is too small for words, so the line says the chat has it. */
  showHeld?: boolean;
}): JSX.Element | null {
  const { listener, config } = view.state;
  const at = listener.sent.find((entry) => sameItem(entry.item, item))?.sentAt;
  const held = showHeld ? heldByChat(listener, item) : null;
  if (held === null && at === undefined) return null;
  return (
    <div className="cn-ny-sent">
      {held === null ? (
        <>
          <Icon name="chat" /> In your Claude chat
        </>
      ) : (
        <HeldMark held={held} item={item} folder={config.desktopFolder} />
      )}
      {at !== undefined && ` · sent ${relTime(at, view.now)}`}
    </div>
  );
}

export function ClaudeButton({
  item,
  view,
  actions,
  compact = false,
  label = 'Talk it through',
  fullSize = false,
}: {
  item: ListenItem;
  view: CockpitView;
  actions: CockpitActions;
  compact?: boolean;
  label?: string;
  fullSize?: boolean;
}): JSX.Element | null {
  const { listener, config } = view.state;
  const folder = config.desktopFolder;
  const held = heldByChat(listener, item);
  if (held !== null && compact)
    return (
      <span className="cn-ny-held-icon" aria-hidden="true">
        <Icon name="chat" />
      </span>
    );
  if (held !== null) return <HeldMark held={held} item={item} folder={folder} />;
  if (listener.state === 'off') {
    if (!folder) return null;
    return (
      <DesktopLink
        usage="listen.open"
        control={false}
        className="cn-ny-claude"
        folder={folder}
        prompt={listenPrompt()}
        direct
        label={label}
        fullSize={fullSize}
        ready="in a new chat"
        explain="which picks this one up first."
        onOpen={() => actions.listenSend(item)}
      />
    );
  }
  return (
    <AsyncButton
      {...(fullSize ? {} : { size: 'small' as const })}
      className="cn-ny-claude"
      usage="listen.send"
      title={
        listener.state === 'busy'
          ? `${label} — hand this to your listening Claude chat; it queues behind the one the chat is on`
          : `${label} — hand this to your listening Claude chat`
      }
      aria-label={compact ? label : undefined}
      onClick={() => actions.listenSend(item)}
    >
      <Icon name="chat" />
      {compact ? null : label}
    </AsyncButton>
  );
}

function OnItem({ item, asks }: { item: ListenItem | null; asks: readonly NeedRow[] }): ReactNode {
  if (item === null) return 'an item';
  if (item.kind === 'pr') return <Ref to={`pr:${item.number}`} />;
  if (item.kind === 'goal') return <Ref to={`issue:${item.goal}`} />;
  if (item.kind === 'prompt') return item.title;
  const row = asks.find((r) => r.id === item.id);
  const ref = row === undefined ? null : askRef(row);
  return ref === null ? 'an ask' : <Ref to={ref} />;
}

export function ListenerStatus({
  asks,
  listener,
  folder,
}: {
  asks: readonly NeedRow[];
  listener: ListenerView;
  folder: string;
}): JSX.Element {
  if (listener.state !== 'off') {
    return (
      <span className="cn-ny-status">
        <span className="cn-ny-listen cn-ny-on">
          {listener.state === 'listening' ? (
            'Claude is listening'
          ) : (
            <>
              Claude is on <OnItem item={listener.on} asks={asks} />
              {listener.queue.length > 0 && <> · {listener.queue.length} queued</>}
            </>
          )}
        </span>
      </span>
    );
  }
  return (
    <span className="cn-ny-status">
      <span className="cn-ny-listen cn-ny-off">No Claude chat listening</span>
      <ListenStart folder={folder} />
    </span>
  );
}

function ListenStart({ folder }: { folder: string }): JSX.Element {
  return (
    <>
      {folder && (
        <DesktopLink
          usage="listen.open"
          control={false}
          className="cn-ny-claude"
          folder={folder}
          prompt={listenPrompt()}
          direct
          label="Start listen loop"
          ready="in a new chat"
          explain="so the asks and pull requests you send from the cockpit land in it."
        />
      )}
      <Button
        size="small"
        ghost
        usage="listen.copy"
        title={`Copy "${listenPrompt()}" to paste into a Claude chat already open`}
        onClick={() => void navigator.clipboard?.writeText(listenPrompt()).catch(() => undefined)}
      >
        Copy
      </Button>
    </>
  );
}

/** What is waiting that a listening chat could take, in words; null when nothing is. */
function listenWaiting(view: CockpitView): string | null {
  const asks = view.needsYou.length;
  const prs = prsOnYou(view.state.world.pullRequests).length;
  const parts = [
    ...(asks > 0 ? [`${String(asks)} ${asks === 1 ? 'ask' : 'asks'}`] : []),
    ...(prs > 0 ? [`${String(prs)} pull ${prs === 1 ? 'request' : 'requests'}`] : []),
  ];
  return parts.length === 0 ? null : parts.join(' and ');
}

/** A line under the wordmark: whether a Claude chat listens, and a way to start one while none does. → docs/spec/needs-you.md#the-listen-mark */
export function ListenMark({ view }: { view: CockpitView }): JSX.Element {
  const [open, setOpen] = useState(false);
  const { listener, config } = view.state;
  if (listener.state !== 'off') {
    const title =
      listener.state === 'busy'
        ? 'Your listening Claude chat is working an item'
        : 'A Claude chat is listening: Talk it through hands items to it';
    return (
      <span className={`cn-listen-mark cn-listen-mark-${listener.state}`} title={title}>
        <i className="cn-listen-dot" aria-hidden="true" />
        {listener.state === 'busy' ? 'Claude working' : 'Claude listening'}
      </span>
    );
  }
  const waiting = listenWaiting(view);
  return (
    <span
      className="cn-listen-mark-wrap"
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <BareButton
        usage={open ? 'listen.close' : 'listen.expand'}
        className="cn-listen-mark cn-listen-mark-off"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
        title="No Claude chat is listening — open to start one"
      >
        <i className="cn-listen-dot" aria-hidden="true" />
        Claude off
      </BareButton>
      {open && (
        <div className="cn-listen-pop" role="dialog" aria-label="Start the listen loop">
          <b>No Claude chat is listening</b>
          <p>
            Talk it through and supervisors’ questions cannot reach you live
            {waiting === null ? '.' : ` — ${waiting} waiting as cards until a chat listens.`}
          </p>
          <div className="hdr cn-listen-acts">
            <ListenStart folder={config.desktopFolder} />
          </div>
        </div>
      )}
    </span>
  );
}

const SNOOZE_KEY = 'lubbdubb.listenBand.snoozed';

function today(): string {
  const d = new Date();
  return `${String(d.getFullYear())}-${String(d.getMonth() + 1)}-${String(d.getDate())}`;
}

function readSnoozed(): boolean {
  try {
    return localStorage.getItem(SNOOZE_KEY) === today();
  } catch {
    return false;
  }
}

function writeSnoozed(): void {
  try {
    localStorage.setItem(SNOOZE_KEY, today());
  } catch {
    // TECHDEBT: a browser refusing storage costs the snooze its durability, not the page.
  }
}

/** Under the top bar while nobody listens and something is waiting. → docs/spec/needs-you.md#the-listen-band */
export function ListenBand({ view }: { view: CockpitView }): JSX.Element | null {
  const [snoozed, setSnoozed] = useState(readSnoozed);
  const waiting = listenWaiting(view);
  if (snoozed || view.state.listener.state !== 'off' || waiting === null) return null;
  return (
    <div className="park-notice listen-band" role="status">
      <Icon name="chat" />
      <span>
        <b>{waiting} waiting, and no Claude chat is listening.</b> Start the listen loop to talk each one through, and
        so supervisors can ask you directly instead of raising cards.
      </span>
      <span className="hdr cn-listen-acts">
        <ListenStart folder={view.state.config.desktopFolder} />
        <Button
          size="small"
          ghost
          usage="listen.close"
          title="Hide this until tomorrow"
          onClick={() => {
            writeSnoozed();
            setSnoozed(true);
          }}
        >
          Snooze today
        </Button>
      </span>
    </div>
  );
}
