import { useEffect, useState, type JSX } from 'react';
import { Textarea, TextInput } from '@mantine/core';
import { api } from '../api.js';
import { inboxTicketPrompt } from '../cockpit/desktopLink.js';
import { usePolled } from '../hooks.js';
import type { CockpitView } from '../view/viewModel.js';
import type { InboxDrop, InboxItem, InboxPayload } from '../types.js';
import { AsyncButton } from './AsyncButton.js';
import { BareButton, Button, ButtonRow } from './button.js';
import { DesktopLink } from './DesktopLink.js';
import { Card, CardHead } from './kit.js';
import { Ref } from './refs.js';
import { Tag } from './tag.js';
import { relTime } from './util.js';
import { plural } from '../view/plural.js';
import { INBOX_KIND, Later, NumberField, wholeNumber } from './inboxLater.js';

// → docs/spec/inbox.md#in-the-cockpit

const REFRESH_MS = 10_000;

interface Attached {
  id: string;
  name: string;
  mime: string;
  data: string;
}

async function readImage(file: File): Promise<Attached | null> {
  if (!file.type.startsWith('image/')) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return {
    id: `${file.name}:${file.size}:${Math.random().toString(36).slice(2, 8)}`,
    name: file.name || 'pasted screenshot',
    mime: file.type,
    data: btoa(binary),
  };
}

async function readImages(files: FileList): Promise<Attached[]> {
  const read = await Promise.all(Array.from(files).map(readImage));
  return read.filter((image): image is Attached => image !== null);
}

export function InboxPage({ view }: { view: CockpitView }): JSX.Element {
  const { reading: data, failed, reload } = usePolled(api.getInbox, REFRESH_MS);
  if (data === null) return <p className="muted">{failed ? 'The inbox could not be read.' : 'Reading the inbox…'}</p>;
  if (!data.enabled) {
    return (
      <Card>
        <CardHead title="Inbox" />
        <p className="ib-pad">
          The inbox keeps its drops beside the discussion files, so it is off while <code>discussionsDir</code> is unset
          in <code>lubbdubb.config.json</code>.
        </p>
      </Card>
    );
  }
  const folder = view.state.config.desktopFolder;
  const toCheck = data.drops.filter((d) => d.items.some((i) => i.state === 'open')).length;
  const first = data.drops.flatMap((d) => d.items).find((i) => i.state === 'open')?.id;
  return (
    <>
      <p className="src-lede">
        Drop in anything that needs to be known or done later — notes, a chat, a transcript, screenshots. It is stored
        and sorted. Nothing starts until you say so.
      </p>
      <Capture onSaved={reload} />
      <Card className="src-list">
        <CardHead title="Drops" count={data.drops.length} note={toCheck > 0 ? `${toCheck} to check` : undefined} />
        {data.teams !== null && <TeamsLine teams={data.teams} now={view.now} reload={reload} />}
        {!data.sorter && (
          <p className="ib-pad">
            No sorting turn can run here, so drops wait unsorted. They are kept, and sorted once one can.
          </p>
        )}
        {data.drops.length === 0 ? (
          <p className="empty">Nothing dropped in yet.</p>
        ) : (
          <ol className="ib-list">
            {data.drops.map((drop) => (
              <Drop key={drop.id} drop={drop} first={first} folder={folder} now={view.now} reload={reload} />
            ))}
          </ol>
        )}
      </Card>
      <Card className="src-list">
        <CardHead
          title="Later"
          count={data.later.length}
          note={data.later.length === 0 ? 'nothing parked' : 'parked'}
        />
        <p className="ib-pad">
          Parked items with no story yet. Each is offered back on the Discussion tab of a goal it looks related to.
        </p>
        {data.later.length > 0 && (
          <ol className="ib-list">
            {data.later.map((item) => (
              <Later key={item.id} item={item} folder={folder} reload={reload} />
            ))}
          </ol>
        )}
      </Card>
    </>
  );
}

function TeamsLine({
  teams,
  now,
  reload,
}: {
  teams: NonNullable<InboxPayload['teams']>;
  now: number;
  reload: () => void;
}): JSX.Element {
  if ('off' in teams) return <p className="ib-pad">Teams is set up but cannot be read: {teams.off}.</p>;
  const last = teams.lastScanAt === null ? 'not read yet' : `last read ${relTime(teams.lastScanAt, now)}`;
  return (
    <div className="ib-pad ib-teams">
      <span>
        Teams: {teams.chats.join(', ')} — {teams.scanning ? 'reading now…' : last}, every {teams.everyMinutes} min. Read
        only; nothing is posted to Teams.
        {teams.failure !== null && ` The last read failed: ${teams.failure}.`}
      </span>
      <AsyncButton
        size="small"
        usage="inbox.refresh"
        disabled={teams.scanning}
        onClick={() => api.scanTeams().then(reload)}
      >
        Read Teams now
      </AsyncButton>
    </div>
  );
}

function Capture({ onSaved }: { onSaved: () => void }): JSX.Element {
  const [text, setText] = useState('');
  const [from, setFrom] = useState('');
  const [about, setAbout] = useState('');
  const [attached, setAttached] = useState<Attached[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const addFiles = async (files: FileList | null): Promise<void> => {
    if (!files?.length) return;
    const images = await readImages(files);
    if (images.length > 0) setAttached((current) => [...current, ...images]);
  };
  const save = async (): Promise<void> => {
    const aboutNumber = wholeNumber(about);
    await api.dropInInbox({
      text,
      ...(from.trim() === '' ? {} : { from: from.trim() }),
      ...(aboutNumber === undefined ? {} : { about: aboutNumber }),
      ...(attached.length > 0 ? { attachments: attached.map((a) => ({ name: a.name, data: a.data })) } : {}),
    });
    setText('');
    setFrom('');
    setAbout('');
    setAttached([]);
    setProblem(null);
    onSaved();
  };
  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void addFiles(e.dataTransfer.files);
      }}
    >
      <Card>
        <CardHead title="Drop something in" />
        <div className="ib-form">
          <Textarea
            size="xs"
            label="Notes, a chat, a transcript — paste a screenshot straight in"
            rows={7}
            value={text}
            onChange={(e) => setText(e.currentTarget.value)}
            onPaste={(e) => {
              if (e.clipboardData.files.length > 0) void addFiles(e.clipboardData.files);
            }}
          />
          <Pending
            attached={attached}
            onRemove={(id) => setAttached((current) => current.filter((a) => a.id !== id))}
          />
          <CaptureFields from={from} about={about} onFrom={setFrom} onAbout={setAbout} />
          {problem !== null && (
            <p className="ib-problem" role="alert">
              {problem}
            </p>
          )}
          <ButtonRow>
            <AsyncButton
              tone="primary"
              usage="inbox.create"
              disabled={text.trim() === '' && attached.length === 0}
              onClick={save}
              onRefused={setProblem}
            >
              Save to inbox
            </AsyncButton>
          </ButtonRow>
        </div>
      </Card>
    </div>
  );
}

function CaptureFields({
  from,
  about,
  onFrom,
  onAbout,
}: {
  from: string;
  about: string;
  onFrom: (value: string) => void;
  onAbout: (value: string) => void;
}): JSX.Element {
  return (
    <div className="ib-fields">
      <TextInput
        size="xs"
        label="Who it came from (optional)"
        value={from}
        onChange={(e) => onFrom(e.currentTarget.value)}
        placeholder="e.g. Priya (product)"
      />
      <TextInput
        size="xs"
        label="About (optional)"
        value={about}
        onChange={(e) => onAbout(e.currentTarget.value)}
        placeholder="A story or feature, e.g. 412"
      />
    </div>
  );
}

function Pending({ attached, onRemove }: { attached: Attached[]; onRemove: (id: string) => void }): JSX.Element | null {
  if (attached.length === 0) return null;
  return (
    <ul className="ib-thumbs">
      {attached.map((image) => (
        <li key={image.id}>
          <img src={`data:${image.mime};base64,${image.data}`} alt={image.name} />
          <Button
            ghost
            size="small"
            usage="inbox.reject"
            aria-label={`Remove ${image.name}`}
            onClick={() => onRemove(image.id)}
          >
            ×
          </Button>
        </li>
      ))}
    </ul>
  );
}

function statusTag(drop: InboxDrop): JSX.Element {
  if (drop.status === 'new') return <Tag tone="grey">Waiting to be sorted</Tag>;
  if (drop.status === 'sorting') return <Tag tone="blue">Sorting…</Tag>;
  if (drop.status === 'failed') return <Tag tone="red">Could not sort</Tag>;
  const open = drop.items.filter((i) => i.state === 'open').length;
  if (drop.items.length === 0) return <Tag tone="grey">Nothing found</Tag>;
  return open > 0 ? <Tag tone="amber">Check {open}</Tag> : <Tag tone="green">Sorted</Tag>;
}

function headline(drop: InboxDrop): string {
  const first = drop.text.split('\n').find((line) => line.trim() !== '');
  if (first !== undefined) return first.trim().slice(0, 120);
  return drop.images.length === 1 ? 'A screenshot' : `${drop.images.length} screenshots`;
}

function Drop({
  drop,
  first,
  folder,
  now,
  reload,
}: {
  drop: InboxDrop;
  /** The page's first item still to check, whose press is the filled one. */
  first: string | undefined;
  folder: string;
  now: number;
  reload: () => void;
}): JSX.Element {
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? drop.items.some((i) => i.state === 'open');
  return (
    <li className="ib-drop">
      <div className="ib-drop-head">
        <i className={open ? 'fold-caret open' : 'fold-caret'} aria-hidden="true">
          ›
        </i>
        <span className="ib-drop-what">
          <BareButton
            className="ib-drop-title"
            usage={{ counted: 'inbox.view' }}
            logs={false}
            aria-expanded={open}
            onClick={() => setToggled(!open)}
          >
            {headline(drop)}
          </BareButton>
          <span className="src-facts">
            {[
              drop.from ? drop.from : null,
              relTime(drop.createdAt, now),
              drop.teams ? `Teams · ${drop.teams.chat}` : null,
              drop.images.length > 0 ? plural(drop.images.length, 'screenshot') : null,
            ]
              .filter((fact) => fact !== null)
              .join(' · ')}
          </span>
        </span>
        {drop.about !== null && (
          <span className="cn-refs">
            <Ref to={`issue:${drop.about}`} />
          </span>
        )}
        {statusTag(drop)}
      </div>
      {open && (
        <div className="ib-drop-body">
          {drop.text.trim() !== '' && <div className="ib-text">{drop.text}</div>}
          {drop.images.length > 0 && <Shots drop={drop} />}
          {drop.status === 'failed' && <p className="ib-problem">{drop.failure}</p>}
          {drop.items.length > 0 && (
            <ol className="ib-items">
              {drop.items.map((item) => (
                <Item key={item.id} drop={drop} item={item} first={item.id === first} folder={folder} reload={reload} />
              ))}
            </ol>
          )}
          <DropActions drop={drop} reload={reload} />
        </div>
      )}
    </li>
  );
}

function DropActions({ drop, reload }: { drop: InboxDrop; reload: () => void }): JSX.Element {
  const settled = drop.items.every((i) => i.state !== 'open');
  return (
    <ButtonRow>
      {(drop.status === 'failed' || (drop.status === 'sorted' && drop.items.length === 0)) && (
        <AsyncButton size="small" usage="inbox.undo" onClick={() => api.sortInboxAgain(drop.id).then(reload)}>
          Sort again
        </AsyncButton>
      )}
      {(settled || drop.status === 'failed') && (
        <AsyncButton size="small" ghost usage="inbox.reject" onClick={() => api.removeInboxDrop(drop.id).then(reload)}>
          Remove drop
        </AsyncButton>
      )}
    </ButtonRow>
  );
}

function Shots({ drop }: { drop: InboxDrop }): JSX.Element {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const id = drop.id;
  const files = drop.images.map((image) => image.file).join('\n');
  useEffect(() => {
    let live = true;
    const made: string[] = [];
    for (const file of files.split('\n')) {
      void api
        .getInboxImage(id, file)
        .then((url) => {
          made.push(url);
          if (live) setUrls((current) => ({ ...current, [file]: url }));
        })
        .catch(() => undefined);
    }
    return () => {
      live = false;
      for (const url of made) URL.revokeObjectURL(url);
    };
  }, [id, files]);
  return (
    <ul className="ib-thumbs">
      {drop.images.map((image) => (
        <li key={image.file}>
          {urls[image.file] ? (
            <a href={urls[image.file]} target="_blank" rel="noreferrer noopener" title={image.name}>
              <img src={urls[image.file]} alt={image.name} />
            </a>
          ) : (
            <span className="src-facts">{image.name}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

type ItemAction = 'accept' | 'park' | 'drop' | 'ticketed' | 'reopen';

function Item({
  drop,
  item,
  first,
  folder,
  reload,
}: {
  drop: InboxDrop;
  item: InboxItem;
  first: boolean;
  folder: string;
  reload: () => void;
}): JSX.Element {
  const [problem, setProblem] = useState<string | null>(null);
  const act = (action: ItemAction, to?: number) => () => api.settleInboxItem(drop.id, item.id, action, to).then(reload);
  return (
    <li className="ib-item">
      <div className="ib-item-head">
        <b>{item.title}</b>
        <span className="src-facts">{INBOX_KIND[item.kind]}</span>
        {item.home !== null && (
          <span className="cn-refs" title="Where it was suggested, or added">
            <Ref to={`issue:${item.home}`} />
          </span>
        )}
      </div>
      {item.quote !== '' && <blockquote className="ib-quote">{item.quote}</blockquote>}
      <div className="src-facts">
        {item.home === null ? 'Suggested: park it' : 'Suggested: add it to the one linked'}
        {item.why !== '' && ` · ${item.why}`}
      </div>
      {problem !== null && (
        <p className="ib-problem" role="alert">
          {problem}
        </p>
      )}
      {item.state === 'open' ? (
        <OpenItemActions item={item} first={first} folder={folder} act={act} onRefused={setProblem} />
      ) : (
        <ButtonRow>
          <span className="ib-outcome">{item.outcome}</span>
          {item.state !== 'accepted' && (
            <AsyncButton size="small" ghost usage="inbox.undo" onClick={act('reopen')} onRefused={setProblem}>
              Undo
            </AsyncButton>
          )}
        </ButtonRow>
      )}
    </li>
  );
}

function OpenItemActions({
  item,
  first,
  folder,
  act,
  onRefused,
}: {
  item: InboxItem;
  first: boolean;
  folder: string;
  act: (action: ItemAction, to?: number) => () => Promise<void>;
  onRefused: (message: string) => void;
}): JSX.Element {
  const [home, setHome] = useState(item.home === null ? '' : String(item.home));
  const homeNumber = wholeNumber(home);
  return (
    <ButtonRow>
      <span className="ib-home">
        <NumberField value={home} onChange={setHome} />
        <AsyncButton
          size="small"
          tone={first ? 'primary' : undefined}
          usage="inbox.accept"
          disabled={homeNumber === undefined}
          onClick={act('accept', homeNumber)}
          onRefused={onRefused}
        >
          Add to its discussion
        </AsyncButton>
      </span>
      <AsyncButton size="small" usage="inbox.defer" onClick={act('park')} onRefused={onRefused}>
        Park for later
      </AsyncButton>
      <DesktopLink
        usage="inbox.open"
        folder={folder}
        prompt={inboxTicketPrompt(item.title, item.quote)}
        label="Make a ticket"
        ready="ready to file"
        explain="which files it the normal way, with the watch label, once you confirm."
        onOpen={act('ticketed')}
      />
      <AsyncButton size="small" ghost usage="inbox.reject" onClick={act('drop')} onRefused={onRefused}>
        Drop
      </AsyncButton>
    </ButtonRow>
  );
}
