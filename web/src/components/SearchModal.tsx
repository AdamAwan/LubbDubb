import { useEffect, useRef, useState } from 'react';
import type { JSX, KeyboardEvent, ReactNode } from 'react';
import type { CockpitActions } from '../cockpit/actions.js';
import type { AppState, SearchGroup, SearchHit, SearchPayload } from '../types.js';
import type { CockpitView } from '../view/viewModel.js';
import { searchEverything } from '../apiSearch.js';
import { logControl } from '../cockpit/usage.js';
import { KIND_LABEL, markTerms, searchDoor, type SearchDoor } from '../view/search.js';
import { BareButton, BareLink } from './button.js';
import { Icon } from './icons.js';
import { Modal } from './Modal.js';
import { Ref, RefLinksExtended } from './refs.js';
import { relTime } from './util.js';

// → docs/spec/search.md#the-box

const TYPING_MS = 250;

/** The search box where it is open, and the key that opens it. */
export function Search({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element | null {
  const open = view.search !== null;
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      if (open) return;
      logControl('search.expand');
      actions.openSearch('');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, actions]);
  return view.search === null || !view.connected ? null : (
    <SearchModal q={view.search} state={view.state} now={view.now} actions={actions} />
  );
}

type Reading = { found: SearchPayload | null; error: string | null; failed: string | null };

function useSearch(q: string): Reading {
  const [reading, setReading] = useState<Reading>({ found: null, error: null, failed: null });
  useEffect(() => {
    if (q === '') return setReading({ found: null, error: null, failed: null });
    let live = true;
    searchEverything(q).then(
      (found) => live && setReading({ found, error: null, failed: null }),
      (err: unknown) =>
        live && setReading({ found: null, error: err instanceof Error ? err.message : String(err), failed: q }),
    );
    return () => {
      live = false;
    };
  }, [q]);
  return reading;
}

/** The field's text: the place's own, sent back to it once typing stops. */
function useTyped(q: string, actions: CockpitActions) {
  const [typed, setTyped] = useState(q);
  const sent = useRef(q);
  useEffect(() => {
    if (q === sent.current) return;
    sent.current = q;
    setTyped(q);
  }, [q]);

  const wanted = typed.trim();
  useEffect(() => {
    if (wanted === sent.current) return;
    const timer = setTimeout(() => {
      sent.current = wanted;
      actions.openSearch(wanted);
    }, TYPING_MS);
    return () => clearTimeout(timer);
  }, [wanted, actions]);

  return { typed, setTyped, wanted };
}

function SearchModal({
  q,
  state,
  now,
  actions,
}: {
  q: string;
  state: AppState;
  now: number;
  actions: CockpitActions;
}): JSX.Element {
  const { typed, setTyped, wanted } = useTyped(q, actions);
  const body = useRef<HTMLDivElement>(null);
  const { found, error, failed } = useSearch(q);

  const settled = found !== null && found.q === wanted;
  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    const rows = [...(body.current?.querySelectorAll<HTMLElement>('.sr-go') ?? [])];
    const inField = e.target instanceof HTMLInputElement;
    if (e.key === 'Enter' && inField && settled) rows[0]?.click();
    if (step === 0) return;
    e.preventDefault();
    const next = rows.indexOf(document.activeElement as HTMLElement) + step;
    if (next < 0) body.current?.querySelector('input')?.focus();
    else rows[next]?.focus();
  };

  return (
    <Modal face="search" label="Search" closeUsage="search.close" onClose={() => actions.openSearch(null)}>
      <div ref={body} onKeyDown={onKey} role="presentation">
        <div className="sr-box">
          <Icon name="search" size={15} />
          <input
            type="search"
            autoFocus
            maxLength={200}
            placeholder="A pull request number, a ticket number or any words"
            aria-label="Search tickets, pull requests and everything recorded about them"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </div>
        <div role="status" className="sr-status">
          {statusLine(wanted, failed === wanted ? error : null, settled ? found : null)}
        </div>
        {found !== null && wanted !== '' && (
          <RefLinksExtended refUrls={found.refUrls}>
            <div className={settled ? 'sr-groups' : 'sr-groups sr-stale'}>
              {found.groups.map((group) => (
                <Group
                  key={group.ref ?? 'none'}
                  group={group}
                  found={found}
                  state={state}
                  now={now}
                  actions={actions}
                />
              ))}
            </div>
          </RefLinksExtended>
        )}
      </div>
    </Modal>
  );
}

function statusLine(wanted: string, error: string | null, found: SearchPayload | null): string {
  if (wanted === '')
    return 'Tickets, pull requests, plans, asks and answers, decisions, evidence, notes and agent runs.';
  if (error !== null) return `The search failed: ${error}`;
  if (found === null) return 'Searching…';
  if (found.groups.length === 0) return 'Nothing recorded matches.';
  const places = found.groups.length + found.more;
  const matches = found.groups.reduce((sum, group) => sum + group.hits.length + group.more, 0);
  if (found.more > 0)
    return `${places} places match. The first ${found.groups.length} are shown; add a word to narrow it.`;
  return `${matches} ${matches === 1 ? 'match' : 'matches'} in ${places} ${places === 1 ? 'place' : 'places'}.`;
}

function Group({
  group,
  found,
  state,
  now,
  actions,
}: {
  group: SearchGroup;
  found: SearchPayload;
  state: AppState;
  now: number;
  actions: CockpitActions;
}): JSX.Element {
  return (
    <section className="sr-group">
      <div className="sr-head">
        {group.ref !== null && (
          <span className="cn-refs">
            <Ref to={group.ref} />
          </span>
        )}
        <h3>{group.ref === null ? 'Not tied to a ticket or pull request' : (group.title ?? 'Title not recorded')}</h3>
      </div>
      <ul>
        {group.hits.map((hit) => (
          <li key={`${hit.kind}:${hit.id}`} className="sr-hit">
            <Door door={searchDoor(hit, group.ref, state, found.refUrls)} actions={actions}>
              <HitBody hit={hit} terms={found.terms} now={now} />
            </Door>
            {hit.ref !== null && hit.ref !== group.ref && (
              <span className="cn-refs">
                <Ref to={hit.ref} />
              </span>
            )}
          </li>
        ))}
      </ul>
      {group.more > 0 && <p className="sr-more">{group.more} more here — add a word to narrow it</p>}
    </section>
  );
}

function HitBody({ hit, terms, now }: { hit: SearchHit; terms: string[]; now: number }): JSX.Element {
  return (
    <>
      <span className="sr-kind">{KIND_LABEL[hit.kind]}</span>
      <span className="sr-what">
        <span className="sr-title">
          <Marked text={hit.title} terms={terms} />
        </span>
        {hit.snippet !== null && (
          <span className="sr-snippet">
            <Marked text={hit.snippet} terms={terms} />
          </span>
        )}
      </span>
      <span className="sr-when">
        {hit.state !== null && <span>{hit.state.replaceAll('_', ' ')}</span>}
        {hit.at !== null && <span>{relTime(hit.at, now)}</span>}
      </span>
    </>
  );
}

function Marked({ text, terms }: { text: string; terms: string[] }): JSX.Element {
  return <>{markTerms(text, terms).map((run, i) => (run.hit ? <mark key={i}>{run.text}</mark> : run.text))}</>;
}

function go(door: Exclude<SearchDoor, { to: 'tracker' }>, actions: CockpitActions): void {
  switch (door.to) {
    case 'ask':
      return actions.openAsk(door.id);
    case 'agent':
      return actions.select(door.id);
    case 'retro':
      return actions.viewRetro(door.ref);
    case 'notes':
      return actions.viewScratchpad(door.ref);
    case 'pr':
      return actions.selectPr(door.number);
    case 'goal':
      return door.pane === null ? actions.selectGoal(door.ref) : actions.openGoalPane(door.ref, door.pane);
  }
}

function Door({
  door,
  actions,
  children,
}: {
  door: SearchDoor | null;
  actions: CockpitActions;
  children: ReactNode;
}): JSX.Element {
  if (door === null) return <div className="sr-row">{children}</div>;
  if (door.to === 'tracker')
    return (
      <BareLink usage="search.open" className="sr-row sr-go" href={door.href} target="_blank" rel="noopener noreferrer">
        {children}
      </BareLink>
    );
  return (
    <BareButton usage="search.open" className="sr-row sr-go" onClick={() => go(door, actions)}>
      {children}
    </BareButton>
  );
}
