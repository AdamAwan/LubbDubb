import { useState } from 'react';
import type { JSX, RefObject } from 'react';
import { nextPulseIn, type CockpitView } from '../view/viewModel.js';
import type { CockpitActions, ConsoleTab } from '../cockpit/actions.js';
import { BareButton } from '../components/button.js';
import { FleetControl } from '../components/FleetControl.js';
import { Icon } from '../components/icons.js';
import { Tip, useTip } from '../components/tip.js';
import { PulseTipBody } from './PulseTip.js';
import { Logo } from '../components/Logo.js';
import { prsOnYou } from '../view/prsOnYou.js';
import { tabUsage } from '../cockpit/usage.js';
import { useNow, useThemeUnsaved } from '../hooks.js';
import { ListenMark } from './listenControls.js';
import { menuEntries, usageReading, type MenuEntry } from './topBarReadings.js';

// → docs/spec/cockpit.md

export const NAV_TABS: readonly ConsoleTab[] = [
  'home',
  'needs',
  'prs',
  'watch',
  'errors',
  'inbox',
  'local',
  'insights',
  'outcomes',
];

/** Errors is drawn only where some environment declares an `errors` block; Outcomes only where `outcomesPage` is on. */
function navTabs(view: CockpitView): readonly ConsoleTab[] {
  const { appErrors, outcomes } = view.state.config;
  return NAV_TABS.filter((tab) => (tab !== 'errors' || appErrors) && (tab !== 'outcomes' || outcomes));
}

export const TAB_LABEL: Record<ConsoleTab, string> = {
  home: 'Home',
  needs: 'Needs you',
  prs: 'PRs',
  tickets: 'Tickets',
  features: 'Features',
  bots: 'Bot PRs',
  handled: 'Handled for you',
  inbox: 'Sources',
  errors: 'Errors',
  insights: 'Insights',
  outcomes: 'Outcomes',
  watch: 'Watch',
  local: 'Local',
  pets: 'Pets',
  town: 'Robot Town',
  config: 'Config',
  feed: 'Orchestrator',
};

function Nav({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const goal = view.goalPage;
  const go = (tab: ConsoleTab) => () => {
    actions.selectGoal(null);
    actions.openTab(tab);
  };

  return (
    <nav className="cn-nav">
      {navTabs(view).map((tab) => {
        const badge = navBadge(tab, view);
        return (
          <BareButton
            key={tab}
            usage={tabUsage(tab)}
            className={goal === null && view.tab === tab ? 'cn-on' : ''}
            onClick={go(tab)}
            {...(badge === null ? {} : { title: badge.title })}
          >
            {TAB_LABEL[tab]}
            {badge !== null && (
              <i className={badge.urgent === true ? 'cn-badge cn-badge-urgent' : 'cn-badge'}>
                {badge.urgent === true ? `${String(badge.count)} urgent` : badge.count}
              </i>
            )}
          </BareButton>
        );
      })}
    </nav>
  );
}

function navBadge(tab: ConsoleTab, view: CockpitView): { count: number; title: string; urgent?: boolean } | null {
  if (tab === 'needs') {
    const count = view.needsYou.filter((r) => r.priority !== undefined).length;
    return count === 0 ? null : { count, title: `${count} urgent — handle these first`, urgent: true };
  }
  if (tab === 'prs') {
    const count = prsOnYou(view.state.world.pullRequests).length;
    return count === 0 ? null : { count, title: `${count} waiting on you` };
  }
  return null;
}

function Ident({ view }: { view: CockpitView }): JSX.Element {
  return (
    <div
      className={view.connected ? `cn-ident cn-ident-${view.state.listener.state}` : 'cn-ident'}
      title={view.connected ? 'LubbDubb — connected' : 'LubbDubb — the link is down'}
    >
      <Logo alive={view.connected} />
      <span className="cn-ident-text">
        <span className="cn-wordmark">
          Lubb<b>Dubb</b>
        </span>
        {view.connected && <ListenMark view={view} />}
      </span>
    </div>
  );
}

function Scan({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const now = useNow(1000);
  const tip = useTip();
  const next = nextPulseIn(view.state.config.heartbeatIntervalMs, view.lastPulseAt, now);
  const stopped = view.pulseHeld || view.state.control.paused;
  const reading = view.pulseHeld ? 'held' : view.state.control.paused ? 'paused' : `${next}s`;
  const title = view.pulseHeld
    ? 'Scan held: agents from the previous run need a recovery decision — press to try one anyway'
    : view.state.control.paused
      ? 'Scan paused — press to run one now'
      : `Next scan in about ${next} seconds — press to run one now`;
  return (
    <BareButton
      usage="scan.create"
      className={`cn-countdown ${stopped ? 'cn-quiet' : ''}`}
      onClick={() => void actions.pulse()}
      buttonRef={tip.anchor as RefObject<HTMLButtonElement | null>}
      onMouseEnter={tip.open}
      onFocus={tip.open}
      onMouseLeave={tip.close}
      onBlur={tip.close}
      aria-label={title}
    >
      {reading}
      {tip.at !== null && (
        <Tip at={tip.at}>
          <PulseTipBody pulse={view.state.pulse} heading={title} now={now} />
        </Tip>
      )}
    </BareButton>
  );
}

function Usage({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const reading = usageReading(view.state.usage, view.now);
  const tone = reading.tone === 'quiet' ? 'cn-quiet' : reading.tone === 'plain' ? '' : `cn-usage-${reading.tone}`;
  const stale = reading.age === null ? '' : 'cn-usage-old';
  const title = `${reading.title} Open for what spent it.`;
  return (
    <BareButton
      usage={{ counted: 'insights.view' }}
      className={`cn-sub cn-act ${tone} ${stale}`}
      onClick={() => actions.openInsights()}
      title={title}
      aria-label={title}
    >
      {/* The chip's own name is gone — `62%` on this bar is the account, and nothing
          else here is a percentage — but each window keeps a two-character tag.
          Position alone was tried and is not enough: the pair is always five-hour
          then weekly, but an operator glancing at one number cannot tell which they
          landed on, and "which window is that" is the whole question the chip
          answers. The tag is the smallest thing that settles it — 9px, faint, and
          set as a superscript so it costs the strip no width. */}
      {reading.cost === null ? (
        <i className="cn-usage-pair">
          {reading.slots.map((slot, i) => (
            <i key={slot.label} className={`cn-usage-win ${slot.binds ? 'cn-binds' : ''}`}>
              {i > 0 && (
                <i className="cn-usage-sep" aria-hidden="true">
                  /
                </i>
              )}
              <b>{slot.value}</b>
              <em>{slot.label}</em>
            </i>
          ))}
        </i>
      ) : (
        <b>{reading.cost}</b>
      )}
      {/* A stale reading is said in the *weight*, not in a second figure beside the
          first. `11m ago` beside `62% / 30%` is three numbers where the chip has two
          measurements, and the one an operator does not want is the one that changes
          every minute. The sentence is still in the `title`. */}
    </BareButton>
  );
}

function BarMenu({ entries, flagged }: { entries: MenuEntry[]; flagged: boolean }): JSX.Element {
  const [open, setOpen] = useState(false);
  const title = flagged
    ? 'More — something in here wants a look'
    : 'More — orchestrator, faults, build, environments and config';
  return (
    <div
      className="cn-menu-wrap"
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <BareButton
        usage={open ? 'menu.close' : 'menu.expand'}
        className={`cn-read cn-act cn-icon ${flagged ? 'cn-menu-flag' : ''} ${open ? 'cn-on' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
        title={title}
        aria-label={title}
      >
        <Icon name="menu" size={15} />
      </BareButton>
      {open && (
        <div className="cn-menu" role="menu">
          {entries.map((entry) => (
            <BareButton
              key={entry.key}
              usage={entry.usage}
              role="menuitem"
              className={`cn-menu-row ${entry.quiet ? 'cn-quiet' : ''} ${entry.pending === true ? 'cn-pending' : ''} ${
                entry.tone === null ? '' : `cn-tone-${entry.tone}`
              }`}
              title={entry.title}
              onClick={() => {
                setOpen(false);
                entry.onPick();
              }}
            >
              <Icon name={entry.icon} size={14} />
              <span>{entry.label}</span>
              {entry.value !== null && <b>{entry.value}</b>}
              <i className="cn-chev">›</i>
            </BareButton>
          ))}
        </div>
      )}
    </div>
  );
}

function TownButton({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element | null {
  if (view.state.town === null) return null;
  const on = view.goalPage === null && view.tab === 'town';
  return (
    <BareButton
      usage={tabUsage('town')}
      className={`cn-read cn-act cn-icon ${on ? 'cn-on' : ''}`}
      onClick={() => {
        actions.selectGoal(null);
        actions.openTab('town');
      }}
      title="Robot Town"
      aria-label="Robot Town"
    >
      <Icon name="town" size={15} />
    </BareButton>
  );
}

function PetsButton({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element | null {
  if (view.state.pets === null) return null;
  const on = view.goalPage === null && view.tab === 'pets';
  return (
    <BareButton
      usage={tabUsage('pets')}
      className={`cn-read cn-act cn-icon ${on ? 'cn-on' : ''}`}
      onClick={() => {
        actions.selectGoal(null);
        actions.openTab('pets');
      }}
      title="Pets — the vivarium"
      aria-label="Pets — the vivarium"
    >
      <Icon name="paw" size={15} />
    </BareButton>
  );
}

export function TopBar({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const { state } = view;
  const [more, setMore] = useState(false);
  const entries = menuEntries(view, actions, useThemeUnsaved());
  const flagged = entries.some((entry) => entry.tone !== null || entry.pending === true);

  if (!view.connected) {
    return (
      <div className="cn-bar">
        <Ident view={view} />
        <div className="cn-read">
          <span>Link</span>
          <b>offline</b>
        </div>
      </div>
    );
  }

  return (
    <div className={`cn-bar ${more ? 'cn-bar-open' : ''}`}>
      <Ident view={view} />
      <BareButton
        usage={more ? 'menu.close' : 'menu.expand'}
        className={`cn-read cn-act cn-bar-more ${more ? 'cn-on' : ''} ${flagged && !more ? 'cn-menu-flag' : ''}`}
        aria-expanded={more}
        onClick={() => setMore((was) => !was)}
        title={more ? 'Hide the fleet controls and readings' : 'Show the fleet controls and readings'}
      >
        <span>Fleet</span>
        <b>{state.control.paused ? 'paused' : `${view.live.length}/${state.control.cap}`}</b>
        <i className="cn-chev">{more ? '⌃' : '⌄'}</i>
      </BareButton>
      <div className="cn-sep" />

      <Nav view={view} actions={actions} />

      <div className="cn-sep" />

      {/* One gauge read left to right: what the fleet is allowed to do, and when it
          next gets to decide. The countdown is inside this reading rather than a chip
          of its own because Pause is the control that stops the thing it is counting
          down to — see {@link Scan}. */}
      <div className="cn-read cn-cap">
        <span>Fleet</span>
        <FleetControl live={view.live.length} cap={state.control.cap} paused={state.control.paused} />
        <Scan view={view} actions={actions} />
      </div>

      <div className="cn-reads">
        <BareButton
          usage="search.expand"
          className="cn-read cn-act cn-find"
          onClick={() => actions.openSearch('')}
          title="Search tickets, pull requests and everything recorded about them (Ctrl+K)"
          aria-label="Search"
        >
          <Icon name="search" size={13} />
          <kbd>Ctrl K</kbd>
        </BareButton>
        <div className="cn-read cn-pill">
          <Usage view={view} actions={actions} />
        </div>
        <TownButton view={view} actions={actions} />
        <PetsButton view={view} actions={actions} />
        <BarMenu entries={entries} flagged={flagged} />
      </div>
    </div>
  );
}
